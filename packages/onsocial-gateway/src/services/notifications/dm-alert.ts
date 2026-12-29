/**
 * First-party DM alert. The mailbox write stays the source of truth.
 * This only inserts a thin `dm` notification so Web Push can fan out.
 * Context carries the thread and the sender. It never carries message text
 * or ciphertext.
 */

import { Pool } from 'pg';
import { logger } from '../../logger.js';
import { checkBlockEitherWay } from '../blocks/index.js';
import { checkMute } from '../mutes/index.js';

const DM_ALERT_APP_ID = 'default';
const DM_ALERT_SOURCE = 'dm_v1';
/** Bound each alert step so a hung Hasura or Postgres call cannot linger. */
export const DM_ALERT_TIMEOUT_MS = 2_000;
/** One sender can wake a recipient at most once in this window. */
export const DM_ALERT_SENDER_WINDOW_MS = 60_000;
/** A recipient gets at most this many DM alerts in the same window. */
export const DM_ALERT_RECIPIENT_MAX = 6;
/** Detached alert tasks running at once. Extra sends skip the alert. */
export const DM_ALERT_MAX_IN_FLIGHT = 8;
/** Drop `dm` rows after this age so a burst cannot grow the table forever. */
export const DM_ALERT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const DM_ALERT_PURGE_BATCH = 200;
const DM_ALERT_PURGE_EVERY_MS = 60_000;
const DM_ALERT_POOL_MAX = 4;

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      max: DM_ALERT_POOL_MAX,
      connectionTimeoutMillis: DM_ALERT_TIMEOUT_MS,
      idleTimeoutMillis: 10_000,
      statement_timeout: DM_ALERT_TIMEOUT_MS,
      query_timeout: DM_ALERT_TIMEOUT_MS,
    })
  : null;

if (pool) {
  pool.on('error', (error) => {
    logger.error({ error }, 'DM alert pool idle client error');
  });
}

export interface DmAlertInput {
  messageId: string;
  senderAccountId: string;
  recipientAccountId: string;
  conversationId: string;
  createdAt: string;
}

export interface DmAlertDeps {
  checkBlock: typeof checkBlockEitherWay;
  checkMute: typeof checkMute;
  allowAlert: (recipient: string, sender: string) => Promise<boolean>;
  insert: (row: DmAlertRow) => Promise<void>;
}

export interface DmAlertRow {
  ownerAccountId: string;
  appId: string;
  recipient: string;
  actor: string;
  notificationType: 'dm';
  sourceContract: string;
  dedupeKey: string;
  context: {
    threadId: string;
    peerAccountId: string;
  };
  createdAt: string;
}

let inFlight = 0;
let lastPurgeAt = 0;

function normalizeAccountId(value: string): string {
  return value.trim().toLowerCase();
}

async function withAlertTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('DM alert timed out'));
    }, DM_ALERT_TIMEOUT_MS);
  });
  try {
    void work.catch(() => undefined);
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function dmAlertDedupeKey(
  messageId: string,
  recipientAccountId: string
): string {
  return `dm:${messageId}:${recipientAccountId}`;
}

export function dmAlertAllowed(counts: {
  senderRecent: number;
  recipientRecent: number;
}): boolean {
  return (
    counts.senderRecent < 1 && counts.recipientRecent < DM_ALERT_RECIPIENT_MAX
  );
}

async function readDmAlertCounts(
  query: Pool['query'],
  recipient: string,
  sender: string
): Promise<{ senderRecent: number; recipientRecent: number }> {
  const result = await query<{
    sender_recent: number;
    recipient_recent: number;
  }>(
    `
      SELECT
        COUNT(*) FILTER (WHERE actor = $2)::int AS sender_recent,
        COUNT(*)::int AS recipient_recent
      FROM notifications
      WHERE owner_account_id = $1
        AND app_id = $3
        AND recipient = $1
        AND notification_type = 'dm'
        AND created_at > NOW() - ($4::int * INTERVAL '1 millisecond')
    `,
    [recipient, sender, DM_ALERT_APP_ID, DM_ALERT_SENDER_WINDOW_MS]
  );
  const row = result.rows[0];
  return {
    senderRecent: row?.sender_recent ?? 0,
    recipientRecent: row?.recipient_recent ?? 0,
  };
}

async function allowDmAlert(
  recipient: string,
  sender: string
): Promise<boolean> {
  if (!pool) return true;
  return dmAlertAllowed(
    await readDmAlertCounts(pool.query.bind(pool), recipient, sender)
  );
}

async function insertDmAlertRow(row: DmAlertRow): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `dm-alert:${row.recipient}`,
    ]);
    const allowed = dmAlertAllowed(
      await readDmAlertCounts(
        client.query.bind(client),
        row.recipient,
        row.actor
      )
    );
    if (allowed) {
      await client.query(
        `
          INSERT INTO notifications (
            owner_account_id,
            app_id,
            recipient,
            actor,
            notification_type,
            source_contract,
            source_receipt_id,
            source_block_height,
            dedupe_key,
            context,
            created_at
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, NULL, NULL,
            $7, $8::jsonb, $9
          )
          ON CONFLICT (owner_account_id, app_id, dedupe_key) DO NOTHING
        `,
        [
          row.ownerAccountId,
          row.appId,
          row.recipient,
          row.actor,
          row.notificationType,
          row.sourceContract,
          row.dedupeKey,
          JSON.stringify(row.context),
          row.createdAt,
        ]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const defaultDeps: DmAlertDeps = {
  checkBlock: checkBlockEitherWay,
  checkMute,
  allowAlert: allowDmAlert,
  insert: insertDmAlertRow,
};

/**
 * Delete a batch of expired `dm` rows. The count trigger drops unread totals
 * for any unread rows this removes. Safe to call when DATABASE_URL is unset.
 */
export async function purgeExpiredDmNotifications(
  limit = DM_ALERT_PURGE_BATCH
): Promise<number> {
  if (!pool) return 0;
  const result = await pool.query(
    `
      DELETE FROM notifications
      WHERE id IN (
        SELECT id
        FROM notifications
        WHERE notification_type = 'dm'
          AND created_at < NOW() - ($1::int * INTERVAL '1 millisecond')
        ORDER BY created_at
        LIMIT $2
      )
    `,
    [DM_ALERT_RETENTION_MS, limit]
  );
  return result.rowCount ?? 0;
}

async function maybePurgeExpiredDmNotifications(): Promise<void> {
  const now = Date.now();
  if (now - lastPurgeAt < DM_ALERT_PURGE_EVERY_MS) return;
  lastPurgeAt = now;
  try {
    await withAlertTimeout(purgeExpiredDmNotifications());
  } catch (error) {
    logger.warn({ error }, 'DM notification retention purge failed');
  }
}

/**
 * Insert one unread `dm` row for the recipient. Safe to call after a create
 * or a replay: the dedupe key keeps a second insert from notifying again.
 * A sender can alert the same recipient once per window, and a recipient
 * receives at most DM_ALERT_RECIPIENT_MAX alerts in that window.
 * Lookup and insert each stop at DM_ALERT_TIMEOUT_MS. Never throws.
 */
export async function emitDmNotification(
  input: DmAlertInput,
  deps: DmAlertDeps = defaultDeps
): Promise<void> {
  const sender = normalizeAccountId(input.senderAccountId);
  const recipient = normalizeAccountId(input.recipientAccountId);
  const messageId = input.messageId.trim();
  const conversationId = input.conversationId.trim();
  if (!sender || !recipient || sender === recipient) return;
  if (!messageId || !conversationId) return;

  try {
    const allowed = await withAlertTimeout(deps.allowAlert(recipient, sender));
    if (!allowed) return;

    const block = await withAlertTimeout(deps.checkBlock(recipient, sender));
    if (!block.ok || block.blocked) return;
    const mute = await withAlertTimeout(deps.checkMute(recipient, sender));
    if (!mute.ok || mute.muted) return;

    await withAlertTimeout(
      deps.insert({
        ownerAccountId: recipient,
        appId: DM_ALERT_APP_ID,
        recipient,
        actor: sender,
        notificationType: 'dm',
        sourceContract: DM_ALERT_SOURCE,
        dedupeKey: dmAlertDedupeKey(messageId, recipient),
        context: {
          threadId: conversationId,
          peerAccountId: sender,
        },
        createdAt: input.createdAt,
      })
    );
    if (deps === defaultDeps) {
      void maybePurgeExpiredDmNotifications();
    }
  } catch (error) {
    logger.warn(
      { error, recipient, messageId },
      'DM notification insert failed'
    );
  }
}

/**
 * Start alert work after the mailbox commit. Caps in-flight tasks so a burst
 * cannot queue unbounded Hasura or Postgres work. Never throws.
 */
export function scheduleDmNotification(input: DmAlertInput): void {
  if (inFlight >= DM_ALERT_MAX_IN_FLIGHT) {
    logger.warn(
      {
        recipient: input.recipientAccountId,
        messageId: input.messageId,
        inFlight,
      },
      'DM notification skipped: alert queue full'
    );
    return;
  }
  inFlight += 1;
  void emitDmNotification(input)
    .catch(() => undefined)
    .finally(() => {
      inFlight = Math.max(0, inFlight - 1);
    });
}

/** Test-only. */
export function __resetDmAlertStateForTests(): void {
  inFlight = 0;
  lastPurgeAt = 0;
}

/** Test-only. */
export function __setDmAlertInFlightForTests(count: number): void {
  inFlight = count;
}

/** Test-only. */
export function __dmAlertInFlightForTests(): number {
  return inFlight;
}
