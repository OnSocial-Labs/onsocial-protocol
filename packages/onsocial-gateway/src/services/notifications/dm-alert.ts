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

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      statement_timeout: DM_ALERT_TIMEOUT_MS,
      query_timeout: DM_ALERT_TIMEOUT_MS,
    })
  : null;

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

async function insertDmAlertRow(row: DmAlertRow): Promise<void> {
  if (!pool) return;
  await pool.query(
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

const defaultDeps: DmAlertDeps = {
  checkBlock: checkBlockEitherWay,
  checkMute,
  insert: insertDmAlertRow,
};

/**
 * Insert one unread `dm` row for the recipient. Safe to call after a create
 * or a replay: the dedupe key keeps a second insert from notifying again.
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
  } catch (error) {
    logger.warn(
      { error, recipient, messageId },
      'DM notification insert failed'
    );
  }
}
