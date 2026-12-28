import { Client } from 'pg';
import { logger } from '../../logger.js';
import { checkBlockEitherWay, type BlockCheckResult } from '../blocks/index.js';
import { getDeveloperAppById } from '../developer-apps/index.js';
import {
  isMarketplaceSettlementMemo,
  isSettlementOperation,
  SETTLEMENT_OPERATIONS,
} from './scarce-settlement.js';
import {
  resolveScarceTokenRecords,
  ScarceDirectoryError,
  SCARCE_ARRAY_OPERATIONS,
  SCARCE_TOKEN_ARRAY_SQL,
  SCARCE_TOKEN_EVENT_SQL,
  sourcePostPathFromScarceExtra,
  type ScarceTokenEvent,
} from './scarce-token-records.js';
import {
  type NotificationRuleRecord,
  listAllNotificationRules,
} from './rules.js';
import {
  listNotificationWebhooksForApp,
  sendNotificationWebhookDelivery,
} from './webhooks.js';
import type { NotificationType } from './index.js';

const SOURCE_TABLES = [
  'data_updates',
  'group_updates',
  'rewards_events',
  'boost_events',
  'scarces_events',
  'social_spend_events',
  'app_notification_events',
] as const;

const ACTIVE_GROUP_MEMBER_OPERATIONS = new Set([
  'add_member',
  'join_request_approved',
]);

export const NOTIFICATION_WORKER_LOCK_ID = 3489132402;
const APP_NOTIFICATION_CURSOR_FLOOR_UUID =
  '00000000-0000-0000-0000-000000000000';

type SourceTable = (typeof SOURCE_TABLES)[number];
type DbScalar = string | number | boolean | null;
type DbJson = Record<string, unknown>;

interface CursorRow {
  source_table: string;
  last_block_height: string | number;
  last_event_id: string | null;
}

interface DataUpdateRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  operation: string | null;
  author: string | null;
  path: string | null;
  value: string | null;
  account_id: string | null;
  data_type: string | null;
  data_id: string | null;
  group_id: string | null;
  target_account: string | null;
  parent_path: string | null;
  parent_author: string | null;
  ref_path: string | null;
  ref_author: string | null;
  ref_type: string | null;
  extra_data: string | null;
}

interface GroupUpdateRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  operation: string | null;
  author: string | null;
  group_id: string | null;
  member_id: string | null;
  role: string | null;
  proposal_id: string | null;
  proposal_type: string | null;
  status: string | null;
  title: string | null;
  description: string | null;
  sequence_number: string | number | null;
}

interface RewardsEventRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  account_id: string | null;
  event_type: string | null;
  success: boolean | null;
  amount: string | null;
  source: string | null;
  credited_by: string | null;
  app_id: string | null;
}

interface BoostEventRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  account_id: string | null;
  event_type: string | null;
  success: boolean | null;
  amount: string | null;
  effective_boost: string | null;
  months: string | number | null;
  new_months: string | number | null;
  new_effective_boost: string | null;
  infra_share: string | null;
  rewards_share: string | null;
  deposit: string | null;
}

interface ScarcesEventRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  event_type: string | null;
  operation: string | null;
  author: string | null;
  token_id: string | null;
  collection_id: string | null;
  listing_id: string | null;
  owner_id: string | null;
  creator_id: string | null;
  buyer_id: string | null;
  seller_id: string | null;
  bidder: string | null;
  winner_id: string | null;
  sender_id: string | null;
  receiver_id: string | null;
  account_id: string | null;
  amount: string | null;
  price: string | null;
  bid_amount: string | null;
  app_id: string | null;
  scarce_contract_id: string | null;
  memo: string | null;
  token_ids: string | null;
  receivers: string | null;
  quantity: string | number | null;
}

/** Current token owner and the collection it was minted under. */
export interface ScarcesTokenRecord {
  ownerId: string | null;
  collectionId: string | null;
}

/**
 * Live scarces reads the worker uses when an event omits the owner or
 * collection. Tests pass a stub. A missing view returns null.
 */
export interface ScarcesDirectory {
  ownerByToken(tokenId: string): Promise<ScarcesTokenRecord | null>;
  creatorByCollection(collectionId: string): Promise<string | null>;
  /** True when this receipt also emitted a sale or settlement. */
  receiptHasSettlement?(receiptId: string): Promise<boolean>;
  /**
   * Source post for a post scarce (`s:{id}`). Absent on edition tokens.
   * Tests stub it; the worker fills it from listings and `list_native`.
   */
  sourcePostByToken?(tokenId: string): Promise<string | null>;
  /**
   * Item kind from `scarces_tokens_current.medium_kind`. `scarces_events`
   * does not carry this field.
   */
  mediumKindByToken?(tokenId: string): Promise<string | null>;
  /** Item kind from `scarces_collections_current.medium_kind`. */
  mediumKindByCollection?(collectionId: string): Promise<string | null>;
}

const NO_SCARCES_DIRECTORY: ScarcesDirectory = {
  async ownerByToken() {
    return null;
  },
  async creatorByCollection() {
    return null;
  },
};

export interface InboundSafetyDeps {
  checkBlock: (recipient: string, actor: string) => Promise<BlockCheckResult>;
  recipientMutesActor: (recipient: string, actor: string) => Promise<boolean>;
}

/**
 * Drop an inbound row when either account blocks the other, or the
 * recipient has muted the actor. An unavailable block check throws so the
 * worker retries the batch instead of inserting past a safety gap.
 * A missing actor (system rows) is kept.
 */
export async function inboundNotificationSuppressed(
  recipient: string,
  actor: string,
  deps: InboundSafetyDeps
): Promise<boolean> {
  const to = normalizeAccountId(recipient);
  const from = normalizeAccountId(actor);
  if (!to || !from || to === from) return false;

  const block = await deps.checkBlock(to, from);
  if (!block.ok) {
    throw new Error('Inbound block check unavailable');
  }
  if (block.blocked) return true;
  return deps.recipientMutesActor(to, from);
}

export function isInboundBlockCheckUnavailable(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message === 'Inbound block check unavailable'
  );
}

/** 1s, 2s, 4s… capped at 60s. The scarces cursor stays where it was. */
export function sourceRetryDelayMs(attempt: number): number {
  const shift = Math.min(Math.max(attempt, 0), 16);
  return Math.min(1000 * 2 ** shift, 60_000);
}

function emptySourceResult(sourceTable: SourceTable): SourceProcessingResult {
  return {
    sourceTable,
    processedRows: 0,
    insertedNotifications: 0,
    lastBlockHeight: '0',
    lastEventId: '',
  };
}

interface ScarceTokenDbRow {
  id: string;
  block_height: string | number | null;
  event_type: string | null;
  operation: string | null;
  token_id: string | null;
  collection_id: string | null;
  owner_id: string | null;
  buyer_id: string | null;
  receiver_id: string | null;
  winner_id: string | null;
  token_ids: string | null;
  receivers: string | null;
}

function scarceTokenEventFromDb(row: ScarceTokenDbRow): ScarceTokenEvent {
  return {
    id: String(row.id),
    blockHeight: row.block_height ?? 0,
    eventType: row.event_type ?? '',
    operation: row.operation ?? '',
    tokenId: row.token_id,
    collectionId: row.collection_id,
    ownerId: row.owner_id,
    buyerId: row.buyer_id,
    receiverId: row.receiver_id,
    winnerId: row.winner_id,
    tokenIds: row.token_ids,
    receivers: row.receivers,
  };
}

interface SocialSpendEventRow {
  id: string;
  block_height: string | number | null;
  block_timestamp: string | number | null;
  receipt_id: string | null;
  account_id: string | null;
  event_type: string | null;
  success: boolean | null;
  spender_id: string | null;
  amount: string | null;
  /** SOCIAL credited to the recipient (`handle_spend` target split). */
  target_amount: string | null;
  app_id: string | null;
  action: string | null;
  target_type: string | null;
  target_id: string | null;
  recipient_id: string | null;
  metadata: string | null;
}

interface AppNotificationEventRow {
  id: string;
  block_height: string | number | null;
  created_at: string | null;
  owner_account_id: string | null;
  app_id: string | null;
  recipient: string | null;
  actor: string | null;
  event_type: string | null;
  dedupe_key: string | null;
  object_id: string | null;
  group_id: string | null;
  source_contract: string | null;
  source_receipt_id: string | null;
  source_block_height: string | number | null;
  context: Record<string, unknown> | null;
}

export interface NotificationInsert {
  ownerAccountId: string;
  appId: string;
  recipient: string;
  actor: string;
  notificationType: NotificationType;
  sourceContract: string;
  sourceReceiptId: string | null;
  sourceBlockHeight: string | number | null;
  dedupeKey: string;
  context: DbJson;
  createdAt: string;
}

export interface NotificationWorkerOptions {
  batchSize?: number;
}

export interface SourceProcessingResult {
  sourceTable: SourceTable;
  processedRows: number;
  insertedNotifications: number;
  lastBlockHeight: string;
  lastEventId: string;
}

function normalizeText(value: DbScalar): string | null {
  if (typeof value === 'string') {
    const normalized = value.trim();
    return normalized.length > 0 ? normalized : null;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return null;
}

function isUndefinedTableError(error: unknown): boolean {
  return pgErrorCode(error) === '42P01';
}

function isOptionalLookupError(error: unknown): boolean {
  const code = pgErrorCode(error);
  return code === '42P01' || code === '42703';
}

function pgErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

function normalizeAccountId(value: DbScalar): string | null {
  const normalized = normalizeText(value);
  return normalized ? normalized.toLowerCase() : null;
}

function normalizeAppId(value: DbScalar): string {
  return normalizeAccountId(value) ?? 'default';
}

function compactContext(context: Record<string, unknown>): DbJson {
  return Object.fromEntries(
    Object.entries(context).filter(([, value]) => {
      if (value === null || value === undefined) {
        return false;
      }
      if (typeof value === 'string') {
        return value.trim().length > 0;
      }
      return true;
    })
  );
}

function toIsoFromNanoseconds(
  value: string | number | null | undefined
): string {
  const fallback = new Date().toISOString();
  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  try {
    const nanoseconds = BigInt(value);
    const milliseconds = Number(nanoseconds / 1_000_000n);
    return new Date(milliseconds).toISOString();
  } catch {
    return fallback;
  }
}

function buildNotification(
  row: {
    id: string;
    block_height: string | number | null;
    block_timestamp: string | number | null;
    receipt_id: string | null;
  },
  input: {
    recipient: string;
    actor: string;
    appId?: string | null;
    notificationType: NotificationType;
    sourceContract: string;
    context: Record<string, unknown>;
  }
): NotificationInsert | null {
  const recipient = normalizeAccountId(input.recipient);
  const actor = normalizeAccountId(input.actor);
  if (!recipient || !actor || recipient === actor) {
    return null;
  }

  const appId = normalizeAppId(input.appId ?? null);

  return {
    ownerAccountId: recipient,
    appId,
    recipient,
    actor,
    notificationType: input.notificationType,
    sourceContract: input.sourceContract,
    sourceReceiptId: normalizeText(row.receipt_id),
    sourceBlockHeight: row.block_height,
    dedupeKey: `${row.id}:${input.notificationType}:${recipient}`,
    context: compactContext(input.context),
    createdAt: toIsoFromNanoseconds(row.block_timestamp),
  };
}

/** Mentions live on PostV1 inside the indexed `value` JSON column. */
const POST_SNIPPET_CHARS = 72;

/** First line of post `text` for Activity / push. */
export function postSnippetFromValue(value: string | null): string | null {
  if (!value?.trim()) return null;
  try {
    const parsed = JSON.parse(value) as { text?: unknown };
    const text = typeof parsed?.text === 'string' ? parsed.text : '';
    const first = text.replace(/\s+/g, ' ').trim();
    if (!first) return null;
    if (first.length <= POST_SNIPPET_CHARS) return first;
    return `${first.slice(0, POST_SNIPPET_CHARS - 1).trimEnd()}…`;
  } catch {
    return null;
  }
}

/** Same-path set after set is an edit. First set and re-add after remove notify. */
export function shouldNotifyEndorsementSet(
  priorOperation: string | null | undefined
): boolean {
  return normalizeText(priorOperation ?? null) !== 'set';
}

export async function lookupPriorEndorsementOperation(
  client: Client,
  row: Pick<
    DataUpdateRow,
    'id' | 'account_id' | 'author' | 'path' | 'block_height'
  >
): Promise<string | null> {
  const path = normalizeText(row.path);
  const accountId = normalizeText(row.account_id) ?? normalizeText(row.author);
  if (!path || !accountId) {
    return null;
  }

  const result = await client.query<{ operation: string | null }>(
    `
      SELECT operation
      FROM data_updates
      WHERE data_type = 'endorsement'
        AND account_id = $1
        AND path = $2
        AND (
          block_height < $3
          OR (block_height = $3 AND id < $4)
        )
      ORDER BY block_height DESC, id DESC
      LIMIT 1
    `,
    [accountId, path, row.block_height ?? 0, row.id]
  );

  return normalizeText(result.rows[0]?.operation ?? null);
}

function endorsementFieldsFromValue(value: string | null): {
  topic: string | null;
  note: string | null;
} {
  if (!value?.trim()) return { topic: null, note: null };
  try {
    const parsed = JSON.parse(value) as { topic?: unknown; note?: unknown };
    const topic =
      typeof parsed.topic === 'string' && parsed.topic.trim()
        ? parsed.topic.trim()
        : null;
    const note =
      typeof parsed.note === 'string' && parsed.note.trim()
        ? parsed.note.trim()
        : null;
    return { topic, note };
  } catch {
    return { topic: null, note: null };
  }
}

function parseMentions(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as { mentions?: unknown };
    if (Array.isArray(parsed?.mentions)) {
      return parsed.mentions.filter(
        (m: unknown): m is string => typeof m === 'string' && m.length > 0
      );
    }
  } catch {
    // Malformed JSON — skip
  }
  return [];
}

/**
 * v1 `{actor}/reaction/{owner}/{kind}/{contentPath}` or legacy without kind.
 * Returns a content path (`owner/post/{id}` or guild equivalent).
 */
export function extractReactionTargetPath(path: string | null): string | null {
  if (!path) {
    return null;
  }

  const trimmed = path.trim();
  const v1 = trimmed.match(
    /^[^/]+\/reaction\/([^/]+)\/[^/]+\/((?:groups\/[^/]+\/content\/)?post\/.+)$/
  );
  if (v1?.[1] && v1[2]) {
    return `${v1[1]}/${v1[2]}`;
  }

  const legacy = trimmed.match(
    /^[^/]+\/reaction\/([^/]+)\/((?:groups\/[^/]+\/content\/)?post\/.+)$/
  );
  if (legacy?.[1] && legacy[2]) {
    return `${legacy[1]}/${legacy[2]}`;
  }

  return null;
}

export function mapDataUpdateNotifications(
  row: DataUpdateRow,
  options?: { priorEndorsementOperation?: string | null }
): NotificationInsert[] {
  const operation = normalizeText(row.operation);
  const actor = normalizeAccountId(row.author ?? row.account_id);
  if (operation !== 'set' || !actor) {
    return [];
  }

  const notifications: NotificationInsert[] = [];
  const dataType = normalizeText(row.data_type);

  if (dataType === 'post') {
    const reply = buildNotification(row, {
      recipient: row.parent_author ?? '',
      actor,
      notificationType: 'reply',
      sourceContract: 'core',
      context: {
        postId: normalizeText(row.data_id),
        path: normalizeText(row.path),
        parentPath: normalizeText(row.parent_path),
        groupId: normalizeText(row.group_id),
        snippet: postSnippetFromValue(row.value),
      },
    });

    const refType = (normalizeText(row.ref_type) || 'quote').toLowerCase();
    const shareType = refType === 'repost' ? 'repost' : 'quote';
    const share = buildNotification(row, {
      recipient: row.ref_author ?? '',
      actor,
      notificationType: shareType,
      sourceContract: 'core',
      context: {
        postId: normalizeText(row.data_id),
        path: normalizeText(row.path),
        refPath: normalizeText(row.ref_path),
        groupId: normalizeText(row.group_id),
        refType: shareType,
        snippet: postSnippetFromValue(row.value),
      },
    });

    if (reply) {
      notifications.push(reply);
    }
    if (share) {
      notifications.push(share);
    }
  }

  if (dataType === 'reaction') {
    const reaction = buildNotification(row, {
      recipient: row.target_account ?? '',
      actor,
      notificationType: 'reaction',
      sourceContract: 'core',
      context: {
        path: normalizeText(row.path),
        reactionTargetPath: extractReactionTargetPath(row.path),
        reactionValue: normalizeText(row.value),
        groupId: normalizeText(row.group_id),
      },
    });

    if (reaction) {
      notifications.push(reaction);
    }
  }

  if (dataType === 'post') {
    // Extract mentions from post value JSON (PostV1.mentions)
    const mentionedAccounts = parseMentions(row.value);
    for (const mentioned of mentionedAccounts) {
      const mention = buildNotification(row, {
        recipient: mentioned,
        actor,
        notificationType: 'mention',
        sourceContract: 'core',
        context: {
          postId: normalizeText(row.data_id),
          path: normalizeText(row.path),
          groupId: normalizeText(row.group_id),
          snippet: postSnippetFromValue(row.value),
        },
      });
      if (mention) {
        notifications.push(mention);
      }
    }
  }

  if (dataType === 'standing') {
    const standing = buildNotification(row, {
      recipient: row.target_account ?? '',
      actor,
      notificationType: 'standing_new',
      sourceContract: 'core',
      context: {
        path: normalizeText(row.path),
        standingValue: normalizeText(row.value),
      },
    });

    if (standing) {
      notifications.push(standing);
    }
  }

  if (dataType === 'endorsement') {
    if (!shouldNotifyEndorsementSet(options?.priorEndorsementOperation)) {
      return notifications;
    }

    const fields = endorsementFieldsFromValue(row.value);
    const snippet = fields.note ?? fields.topic;
    const endorsement = buildNotification(row, {
      recipient: row.target_account ?? '',
      actor,
      notificationType: 'endorsement_new',
      sourceContract: 'core',
      context: {
        path: normalizeText(row.path),
        targetAccount: normalizeText(row.target_account),
        topic: fields.topic,
        note: fields.note,
        snippet,
      },
    });

    if (endorsement) {
      notifications.push(endorsement);
    }
  }

  return notifications;
}

export function mapGroupInviteNotification(
  row: GroupUpdateRow
): NotificationInsert[] {
  if (normalizeText(row.operation) !== 'member_invited') {
    return [];
  }

  const notification = buildNotification(row, {
    recipient: row.member_id ?? '',
    actor: row.author ?? '',
    notificationType: 'group_invite',
    sourceContract: 'core',
    context: {
      groupId: normalizeText(row.group_id),
      role: normalizeText(row.role),
    },
  });

  return notification ? [notification] : [];
}

export function mapGroupProposalNotifications(
  row: GroupUpdateRow,
  recipients: string[]
): NotificationInsert[] {
  if (normalizeText(row.operation) !== 'proposal_created') {
    return [];
  }

  return recipients
    .map((recipient) =>
      buildNotification(row, {
        recipient,
        actor: row.author ?? '',
        notificationType: 'group_proposal',
        sourceContract: 'core',
        context: {
          groupId: normalizeText(row.group_id),
          proposalId: normalizeText(row.proposal_id),
          proposalType: normalizeText(row.proposal_type),
          status: normalizeText(row.status),
          title: normalizeText(row.title),
          description: normalizeText(row.description),
          sequenceNumber: normalizeText(row.sequence_number),
        },
      })
    )
    .filter((notification): notification is NotificationInsert =>
      Boolean(notification)
    );
}

/**
 * First-party Collect Activity always uses `appId: 'default'` (same as Boost).
 * On-chain rewards `app_id` (e.g. `onsocial_portal`) is kept in context only —
 * otherwise resolveOwnerAccountId looks up a developer app and either drops the
 * row or stores it under the app owner, so the member never sees it in Activity.
 */
export function mapRewardsEventNotifications(
  row: RewardsEventRow
): NotificationInsert[] {
  if (row.success === false) {
    return [];
  }

  const eventType = normalizeText(row.event_type);
  const rewardsAppId = normalizeText(row.app_id);

  if (eventType === 'REWARD_CREDITED') {
    const notification = buildNotification(row, {
      recipient: row.account_id ?? '',
      actor: row.credited_by ?? row.account_id ?? '',
      appId: 'default',
      notificationType: 'reward_credited',
      sourceContract: 'rewards',
      context: {
        amount: normalizeText(row.amount),
        source: normalizeText(row.source),
        ...(rewardsAppId ? { rewardsAppId } : {}),
      },
    });

    return notification ? [notification] : [];
  }

  if (eventType === 'REWARD_CLAIMED') {
    // Own collect — toast + wallet already confirmed. Activity is inbound only.
    return [];
  }

  return [];
}

const SCARCES_SOLD_OPERATIONS = new Set([
  'purchase',
  'auction_settled',
  'offer_accepted',
  'collection_offer_accepted',
  'purchased',
]);

const SCARCES_OFFER_OPERATIONS = new Set([
  'offer_made',
  'collection_offer_made',
  'auction_bid',
]);

function parseJsonStringList(value: DbScalar): string[] {
  const raw = normalizeText(value);
  if (!raw || !raw.startsWith('[')) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

function positiveQuantity(value: DbScalar): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function isGiftMemo(value: DbScalar): boolean {
  return normalizeText(value)?.toLowerCase() === 'gift';
}

function scarceAppContext(row: ScarcesEventRow): Record<string, unknown> {
  const scarceAppId = normalizeText(row.app_id);
  return scarceAppId ? { scarceAppId } : {};
}

function firstTokenId(row: ScarcesEventRow): string | null {
  return (
    normalizeText(row.token_id) ?? parseJsonStringList(row.token_ids)[0] ?? null
  );
}

function isPostScarceToken(tokenId: string | null): boolean {
  return Boolean(tokenId?.startsWith('s:'));
}

async function collectionForToken(
  row: ScarcesEventRow,
  tokenId: string | null,
  directory: ScarcesDirectory
): Promise<string | null> {
  // `s:{id}` is a post scarce (quick_mint). It has no collection page.
  if (isPostScarceToken(tokenId)) return null;
  const fromRow = normalizeText(row.collection_id);
  if (fromRow) return fromRow;
  if (!tokenId) return null;
  const record = await directory.ownerByToken(tokenId);
  return record?.collectionId ?? null;
}

async function sourcePostForToken(
  tokenId: string | null,
  directory: ScarcesDirectory
): Promise<string | null> {
  if (!isPostScarceToken(tokenId) || !tokenId) return null;
  if (!directory.sourcePostByToken) return null;
  return normalizeText(await directory.sourcePostByToken(tokenId));
}

/**
 * One kind for the arrival line. A missing or mixed kind stays unset so
 * Activity and push fall back to "scarce".
 */
async function mediumKindForReceived(
  tokenIds: Array<string | null>,
  collectionId: string | null,
  directory: ScarcesDirectory
): Promise<string | null> {
  const ids = tokenIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) {
    if (!collectionId || !directory.mediumKindByCollection) return null;
    return (
      normalizeText(
        await directory.mediumKindByCollection(collectionId)
      )?.toLowerCase() ?? null
    );
  }
  const kinds = new Set<string>();
  for (const tokenId of ids) {
    let kind = directory.mediumKindByToken
      ? normalizeText(await directory.mediumKindByToken(tokenId))
      : null;
    if (!kind) {
      const record = await directory.ownerByToken(tokenId);
      const cid = isPostScarceToken(tokenId)
        ? null
        : (collectionId ?? record?.collectionId ?? null);
      if (cid && directory.mediumKindByCollection) {
        kind = normalizeText(await directory.mediumKindByCollection(cid));
      }
    }
    if (!kind) return null;
    kinds.add(kind.toLowerCase());
    if (kinds.size > 1) return null;
  }
  return [...kinds][0] ?? null;
}

/**
 * First-party Scarces Activity uses `appId: 'default'`, same as rewards.
 * A resolved on-chain `app_id` stays in context so a native secondary sale
 * is not dropped by the developer-app owner lookup.
 */
function scarceNotification(
  row: ScarcesEventRow,
  input: {
    recipient: string;
    actor: string;
    notificationType:
      | 'scarces_sold'
      | 'scarces_offer'
      | 'scarces_received'
      | 'royalty_paid';
    context: Record<string, unknown>;
    /** Royalty buyback: the payee is the buyer. Still their receipt. */
    allowSelf?: boolean;
  }
): NotificationInsert | null {
  const recipient = normalizeAccountId(input.recipient);
  const actor = normalizeAccountId(input.actor);
  if (!recipient || !actor) return null;
  if (!input.allowSelf && recipient === actor) return null;

  return {
    ownerAccountId: recipient,
    appId: 'default',
    recipient,
    actor,
    notificationType: input.notificationType,
    sourceContract: 'scarces',
    sourceReceiptId: normalizeText(row.receipt_id),
    sourceBlockHeight: row.block_height,
    dedupeKey: `${row.id}:${input.notificationType}:${recipient}`,
    context: compactContext({
      ...input.context,
      ...scarceAppContext(row),
    }),
    createdAt: toIsoFromNanoseconds(row.block_timestamp),
  };
}

async function mapScarcesSold(
  row: ScarcesEventRow,
  operation: string,
  directory: ScarcesDirectory
): Promise<NotificationInsert[]> {
  const recipient =
    normalizeAccountId(row.seller_id) ?? normalizeAccountId(row.creator_id);
  const actor = normalizeAccountId(row.buyer_id ?? row.winner_id ?? row.author);
  if (!recipient || !actor || recipient === actor) return [];

  const tokenId = firstTokenId(row);
  const collectionId = await collectionForToken(row, tokenId, directory);
  const notification = scarceNotification(row, {
    recipient,
    actor,
    notificationType: 'scarces_sold',
    context: {
      operation,
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      listingId: normalizeText(row.listing_id),
      price: normalizeText(row.price ?? row.amount ?? row.bid_amount),
      scarceContractId: normalizeText(row.scarce_contract_id),
      buyerId: normalizeAccountId(row.buyer_id ?? row.winner_id),
    },
  });
  return notification ? [notification] : [];
}

async function mapScarcesOffer(
  row: ScarcesEventRow,
  operation: string,
  directory: ScarcesDirectory
): Promise<NotificationInsert[]> {
  const actor = normalizeAccountId(row.buyer_id ?? row.bidder ?? row.author);
  if (!actor) return [];

  let recipient: string | null = null;
  let collectionId = normalizeText(row.collection_id);
  const tokenId = normalizeText(row.token_id);

  if (operation === 'collection_offer_made') {
    if (!collectionId) return [];
    recipient = normalizeAccountId(
      await directory.creatorByCollection(collectionId)
    );
  } else {
    if (!tokenId) return [];
    const record = await directory.ownerByToken(tokenId);
    recipient = normalizeAccountId(record?.ownerId ?? null);
    if (!collectionId) collectionId = record?.collectionId ?? null;
  }
  if (isPostScarceToken(tokenId)) collectionId = null;
  if (!recipient || recipient === actor) return [];

  const notification = scarceNotification(row, {
    recipient,
    actor,
    notificationType: 'scarces_offer',
    context: {
      operation,
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      listingId: normalizeText(row.listing_id),
      price: normalizeText(row.price),
      bidAmount: normalizeText(row.bid_amount ?? row.amount),
      scarceContractId: normalizeText(row.scarce_contract_id),
    },
  });
  return notification ? [notification] : [];
}

function receivedNotification(
  row: ScarcesEventRow,
  input: {
    recipient: string;
    actor: string;
    tokenId: string | null;
    collectionId: string | null;
    sourcePostPath: string | null;
    count: number;
    gift: boolean;
    mediumKind: string | null;
  }
): NotificationInsert | null {
  return scarceNotification(row, {
    recipient: input.recipient,
    actor: input.actor,
    notificationType: 'scarces_received',
    context: {
      operation: normalizeText(row.operation),
      tokenId: input.tokenId,
      collectionId: input.collectionId,
      sourcePostPath: input.sourcePostPath,
      count: input.count > 0 ? input.count : 1,
      gift: input.gift,
      memo: input.gift ? 'gift' : null,
      mediumKind: input.mediumKind,
    },
  });
}

async function transferIsMarketplaceSettlement(
  row: ScarcesEventRow,
  directory: ScarcesDirectory
): Promise<boolean> {
  if (isMarketplaceSettlementMemo(normalizeText(row.memo))) return true;
  const receiptId = normalizeText(row.receipt_id);
  if (!receiptId || !directory.receiptHasSettlement) return false;
  return directory.receiptHasSettlement(receiptId);
}

export function settlementReceiptIds(
  rows: readonly Pick<ScarcesEventRow, 'receipt_id' | 'operation'>[]
): Set<string> {
  const receipts = new Set<string>();
  for (const row of rows) {
    const receiptId = normalizeText(row.receipt_id);
    if (!receiptId || !isSettlementOperation(row.operation)) continue;
    receipts.add(receiptId);
  }
  return receipts;
}

async function mapScarcesReceived(
  row: ScarcesEventRow,
  operation: string,
  directory: ScarcesDirectory
): Promise<NotificationInsert[]> {
  if (operation === 'transfer') {
    if (await transferIsMarketplaceSettlement(row, directory)) return [];
    const actor = normalizeAccountId(row.sender_id ?? row.author);
    const recipient = normalizeAccountId(row.receiver_id);
    if (!actor || !recipient) return [];
    const tokenId = normalizeText(row.token_id);
    const gift = isGiftMemo(row.memo);
    const collectionId = await collectionForToken(row, tokenId, directory);
    const notification = receivedNotification(row, {
      recipient,
      actor,
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      count: 1,
      gift,
      mediumKind: await mediumKindForReceived(
        [tokenId],
        collectionId,
        directory
      ),
    });
    return notification ? [notification] : [];
  }

  if (operation === 'airdrop') {
    const actor = normalizeAccountId(row.author);
    if (!actor) return [];
    const tokenIds = parseJsonStringList(row.token_ids);
    const receivers = parseJsonStringList(row.receivers);
    const byReceiver = new Map<string, string[]>();
    const pairs = Math.min(tokenIds.length, receivers.length);
    for (let index = 0; index < pairs; index += 1) {
      const recipient = normalizeAccountId(receivers[index]);
      const tokenId = tokenIds[index]?.trim();
      if (!recipient || !tokenId || recipient === actor) continue;
      const tokens = byReceiver.get(recipient) ?? [];
      tokens.push(tokenId);
      byReceiver.set(recipient, tokens);
    }
    const notifications: NotificationInsert[] = [];
    for (const [recipient, tokens] of byReceiver) {
      const tokenId = tokens[0] ?? null;
      const collectionId = await collectionForToken(row, tokenId, directory);
      const notification = receivedNotification(row, {
        recipient,
        actor,
        tokenId,
        collectionId,
        sourcePostPath: await sourcePostForToken(tokenId, directory),
        count: tokens.length,
        gift: false,
        mediumKind: await mediumKindForReceived(
          tokens,
          collectionId,
          directory
        ),
      });
      if (notification) notifications.push(notification);
    }
    return notifications;
  }

  if (operation === 'creator_mint') {
    const actor = normalizeAccountId(row.author);
    const recipient = normalizeAccountId(row.receiver_id);
    if (!actor || !recipient) return [];
    const tokenIds = parseJsonStringList(row.token_ids);
    const tokenId = tokenIds[0] ?? null;
    const count = tokenIds.length || positiveQuantity(row.quantity) || 1;
    const collectionId = await collectionForToken(row, tokenId, directory);
    const notification = receivedNotification(row, {
      recipient,
      actor,
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      count,
      gift: false,
      mediumKind: await mediumKindForReceived(
        tokenIds,
        collectionId,
        directory
      ),
    });
    return notification ? [notification] : [];
  }

  if (operation === 'quick_mint') {
    const actor = normalizeAccountId(row.author);
    const recipient = normalizeAccountId(row.owner_id ?? row.receiver_id);
    if (!actor || !recipient) return [];
    const tokenId = normalizeText(row.token_id);
    const collectionId = await collectionForToken(row, tokenId, directory);
    const notification = receivedNotification(row, {
      recipient,
      actor,
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      count: 1,
      gift: false,
      mediumKind: await mediumKindForReceived(
        [tokenId],
        collectionId,
        directory
      ),
    });
    return notification ? [notification] : [];
  }

  return [];
}

/**
 * One royalty share on a secondary settlement. `creator_id` is the payee
 * (`emit_royalty_paid` writes the recipient there). The seller already gets
 * `scarces_sold` for the same receipt, including when they are also in the
 * royalty map (`settle_secondary_sale` emits both). A payee who is the buyer
 * still gets a row: the contract emits that share on a buyback, and the sale
 * itself rejects buyer == seller.
 */
async function mapScarcesRoyalty(
  row: ScarcesEventRow,
  directory: ScarcesDirectory
): Promise<NotificationInsert[]> {
  const recipient = normalizeAccountId(row.creator_id);
  const seller = normalizeAccountId(row.seller_id);
  const actor = normalizeAccountId(row.buyer_id);
  if (!recipient || !actor) return [];
  if (seller && recipient === seller) return [];
  const buyback = recipient === actor;

  const amount = normalizeText(row.amount);
  if (!amount || amount === '0') return [];

  const tokenId = firstTokenId(row);
  const collectionId = await collectionForToken(row, tokenId, directory);
  const notification = scarceNotification(row, {
    recipient,
    actor,
    allowSelf: buyback,
    notificationType: 'royalty_paid',
    context: {
      operation: 'royalty_paid',
      tokenId,
      collectionId,
      sourcePostPath: await sourcePostForToken(tokenId, directory),
      amount,
      price: normalizeText(row.price),
      scarceContractId: normalizeText(row.scarce_contract_id),
      buyerId: actor,
      sellerId: seller,
      buyback: buyback ? true : undefined,
    },
  });
  return notification ? [notification] : [];
}

export async function mapScarcesEventNotifications(
  row: ScarcesEventRow,
  directory: ScarcesDirectory = NO_SCARCES_DIRECTORY
): Promise<NotificationInsert[]> {
  const operation = normalizeText(row.operation);
  if (!operation) return [];

  if (SCARCES_SOLD_OPERATIONS.has(operation)) {
    return mapScarcesSold(row, operation, directory);
  }
  if (SCARCES_OFFER_OPERATIONS.has(operation)) {
    return mapScarcesOffer(row, operation, directory);
  }
  if (
    operation === 'transfer' ||
    operation === 'airdrop' ||
    operation === 'creator_mint' ||
    operation === 'quick_mint'
  ) {
    return mapScarcesReceived(row, operation, directory);
  }
  if (operation === 'royalty_paid') {
    return mapScarcesRoyalty(row, directory);
  }
  return [];
}

/** Map a receipt's events together so a sale transfer is not also "received". */
export async function mapScarcesEventBatch(
  rows: readonly ScarcesEventRow[],
  directory: ScarcesDirectory = NO_SCARCES_DIRECTORY
): Promise<NotificationInsert[]> {
  const receipts = settlementReceiptIds(rows);
  const withReceipts: ScarcesDirectory = {
    ...directory,
    async receiptHasSettlement(receiptId: string) {
      if (receipts.has(receiptId)) return true;
      return directory.receiptHasSettlement?.(receiptId) ?? false;
    },
  };
  const notifications: NotificationInsert[] = [];
  for (const row of rows) {
    notifications.push(
      ...(await mapScarcesEventNotifications(row, withReceipts))
    );
  }
  return notifications;
}

export function mapAppNotificationEventNotifications(
  row: AppNotificationEventRow
): NotificationInsert[] {
  const ownerAccountId = normalizeAccountId(row.owner_account_id);
  const recipient = normalizeAccountId(row.recipient);
  const actor = normalizeAccountId(row.actor) ?? 'system';
  const appId = normalizeAccountId(row.app_id);
  const eventType = normalizeText(row.event_type);

  if (!ownerAccountId || !recipient || !appId || !eventType) {
    return [];
  }

  const context =
    row.context && typeof row.context === 'object' ? row.context : {};
  const createdAt = row.created_at
    ? new Date(row.created_at).toISOString()
    : new Date().toISOString();

  return [
    {
      ownerAccountId,
      appId,
      recipient,
      actor,
      notificationType: 'app_event',
      sourceContract: normalizeText(row.source_contract) ?? 'app',
      sourceReceiptId: normalizeText(row.source_receipt_id),
      sourceBlockHeight: row.source_block_height,
      dedupeKey: `${normalizeText(row.dedupe_key) ?? row.id}:${recipient}`,
      context: compactContext({
        ...context,
        eventType,
        objectId: normalizeText(row.object_id),
        groupId: normalizeText(row.group_id),
      }),
      createdAt,
    },
  ];
}

function getSelectSql(sourceTable: SourceTable): string {
  switch (sourceTable) {
    case 'data_updates':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, operation, author, path, value,
               account_id, data_type, data_id, group_id, target_account, parent_path,
               parent_author, ref_path, ref_author, ref_type, extra_data
        FROM data_updates
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'group_updates':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, operation, author, group_id,
               member_id, role, proposal_id, proposal_type, status, title, description,
               sequence_number
        FROM group_updates
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'rewards_events':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, account_id, event_type, success,
               amount, source, credited_by, app_id
        FROM rewards_events
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'boost_events':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, account_id, event_type,
               success, amount, effective_boost, months, new_months,
               new_effective_boost, infra_share, rewards_share, deposit
        FROM boost_events
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'scarces_events':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, event_type, operation, author,
               token_id, collection_id, listing_id, owner_id, creator_id, buyer_id, seller_id,
               bidder, winner_id, sender_id, receiver_id, account_id, amount, price,
               bid_amount, app_id, scarce_contract_id, memo, token_ids, receivers, quantity
        FROM scarces_events
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'social_spend_events':
      return `
        SELECT id, block_height, block_timestamp, receipt_id, account_id, event_type, success,
               spender_id, amount, target_amount, app_id, action, target_type, target_id,
               recipient_id, metadata
        FROM social_spend_events
        WHERE (block_height > $1 OR (block_height = $1 AND id > $2))
        ORDER BY block_height ASC, id ASC
        LIMIT $3
      `;
    case 'app_notification_events':
      return `
        SELECT id, sequence AS block_height, created_at, owner_account_id, app_id,
               recipient, actor, event_type, dedupe_key, object_id, group_id,
               source_contract, source_receipt_id, source_block_height, context
        FROM app_notification_events
        WHERE (sequence > $1 OR (sequence = $1 AND id > $2::uuid))
        ORDER BY sequence ASC, id ASC
        LIMIT $3
      `;
  }
}

async function ensureCursorRow(
  client: Client,
  sourceTable: SourceTable
): Promise<void> {
  await client.query(
    `
      INSERT INTO notification_cursors (source_table, last_block_height, last_event_id)
      VALUES ($1, 0, $2)
      ON CONFLICT (source_table) DO NOTHING
    `,
    [
      sourceTable,
      sourceTable === 'app_notification_events'
        ? APP_NOTIFICATION_CURSOR_FLOOR_UUID
        : '',
    ]
  );
}

async function getCursor(
  client: Client,
  sourceTable: SourceTable
): Promise<CursorRow> {
  await ensureCursorRow(client, sourceTable);

  const result = await client.query<CursorRow>(
    `
      SELECT source_table, last_block_height, last_event_id
      FROM notification_cursors
      WHERE source_table = $1
      FOR UPDATE
    `,
    [sourceTable]
  );

  return {
    ...result.rows[0],
    last_event_id:
      sourceTable === 'app_notification_events'
        ? result.rows[0]?.last_event_id || APP_NOTIFICATION_CURSOR_FLOOR_UUID
        : (result.rows[0]?.last_event_id ?? ''),
  };
}

async function listCurrentGroupRecipients(
  client: Client,
  row: GroupUpdateRow
): Promise<string[]> {
  const groupId = normalizeText(row.group_id);
  if (!groupId) {
    return [];
  }

  const result = await client.query<{ account_id: string }>(
    `
      WITH latest_members AS (
        SELECT DISTINCT ON (member_id)
          member_id,
          operation
        FROM group_updates
        WHERE group_id = $1
          AND member_id IS NOT NULL
          AND member_id != ''
        ORDER BY member_id, block_height DESC, id DESC
      ),
      member_accounts AS (
        SELECT author AS account_id
        FROM group_updates
        WHERE group_id = $1
          AND operation = 'create_group'
        UNION
        SELECT member_id AS account_id
        FROM latest_members
        WHERE operation = ANY($2)
      )
      SELECT DISTINCT account_id
      FROM member_accounts
      WHERE account_id IS NOT NULL
        AND account_id != ''
    `,
    [groupId, Array.from(ACTIVE_GROUP_MEMBER_OPERATIONS)]
  );

  return result.rows
    .map((entry) => normalizeAccountId(entry.account_id))
    .filter((accountId): accountId is string => Boolean(accountId));
}

async function resolveOwnerAccountId(
  notification: NotificationInsert
): Promise<string | null> {
  if (notification.sourceContract === 'app') {
    return notification.ownerAccountId;
  }

  if (notification.appId === 'default') {
    return notification.ownerAccountId;
  }

  const app = await getDeveloperAppById(notification.appId);
  return app?.ownerAccountId ?? null;
}

export function mapBoostEventNotifications(
  _row: BoostEventRow
): NotificationInsert[] {
  // Lock, extend, claim, and credit events are the viewer's own taps.
  // A post amplify is social-spend `boost_post`, not a row in this table.
  return [];
}

function endorsementSupportFieldsFromMetadata(metadata: string | null): {
  issuer: string | null;
  topic: string | null;
} {
  if (!metadata?.trim()) return { issuer: null, topic: null };
  try {
    const parsed = JSON.parse(metadata) as {
      issuer?: unknown;
      topic?: unknown;
    };
    const issuer =
      typeof parsed.issuer === 'string' && parsed.issuer.trim()
        ? parsed.issuer.trim()
        : null;
    const topic =
      typeof parsed.topic === 'string' && parsed.topic.trim()
        ? parsed.topic.trim()
        : null;
    return { issuer, topic };
  } catch {
    return { issuer: null, topic: null };
  }
}

/**
 * Full spend plus the indexed credit. Missing `target_amount` (rows indexed
 * before the column) leaves the key off so Activity can fall back to `amount`.
 */
function socialSpendAmountContext(
  row: SocialSpendEventRow
): Record<string, unknown> {
  return {
    amount: normalizeText(row.amount),
    targetAmount: normalizeText(row.target_amount),
  };
}

/**
 * Inbound SOCIAL support. Spender → profile or endorsement target.
 * Own support and failed spends stay off Activity (toast already confirmed).
 */
export function mapSocialSpendNotifications(
  row: SocialSpendEventRow
): NotificationInsert[] {
  if (row.success === false) {
    return [];
  }
  if (normalizeText(row.event_type) !== 'SOCIAL_SPENT') {
    return [];
  }

  const action = normalizeText(row.action);
  const actor = row.spender_id ?? row.account_id ?? '';

  if (action === 'support_profile') {
    const recipient = row.recipient_id || row.target_id || '';
    const notification = buildNotification(row, {
      recipient,
      actor,
      appId: 'default',
      notificationType: 'profile_supported',
      sourceContract: 'social-spend',
      context: {
        ...socialSpendAmountContext(row),
        targetId: normalizeText(row.target_id),
        targetAccount: normalizeText(recipient),
      },
    });
    return notification ? [notification] : [];
  }

  if (action === 'signal_profile') {
    const targetType = normalizeText(row.target_type);
    if (targetType && targetType !== 'profile') return [];
    const recipient = row.recipient_id || row.target_id || '';
    const notification = buildNotification(row, {
      recipient,
      actor,
      appId: 'default',
      notificationType: 'signal_profile',
      sourceContract: 'social-spend',
      context: {
        ...socialSpendAmountContext(row),
        targetId: normalizeText(row.target_id),
        targetAccount: normalizeText(recipient),
        targetType: 'profile',
        spendAppId: normalizeText(row.app_id),
      },
    });
    return notification ? [notification] : [];
  }

  if (action === 'boost_post') {
    const targetType = normalizeText(row.target_type);
    if (targetType && targetType !== 'post') return [];
    const postPath = normalizeText(row.target_id);
    const notification = buildNotification(row, {
      recipient: row.recipient_id ?? '',
      actor,
      appId: 'default',
      notificationType: 'boost_post',
      sourceContract: 'social-spend',
      context: {
        ...socialSpendAmountContext(row),
        targetId: postPath,
        path: postPath,
        targetType: 'post',
        spendAppId: normalizeText(row.app_id),
      },
    });
    return notification ? [notification] : [];
  }

  if (action !== 'support_endorsement') {
    return [];
  }

  const fields = endorsementSupportFieldsFromMetadata(row.metadata);
  const notification = buildNotification(row, {
    recipient: row.recipient_id ?? '',
    actor,
    appId: 'default',
    notificationType: 'endorsement_supported',
    sourceContract: 'social-spend',
    context: {
      ...socialSpendAmountContext(row),
      targetId: normalizeText(row.target_id),
      targetAccount: normalizeText(row.recipient_id),
      issuer: fields.issuer,
      topic: fields.topic,
    },
  });

  return notification ? [notification] : [];
}

export class NotificationWorker {
  private readonly batchSize: number;
  private ruleCache: NotificationRuleRecord[] | null = null;
  private webhookCache = new Map<
    string,
    Awaited<ReturnType<typeof listNotificationWebhooksForApp>>
  >();
  private blockCache = new Map<string, boolean>();
  private muteCache = new Map<string, boolean>();
  private tokenCache = new Map<string, ScarcesTokenRecord | null>();
  private sourcePostCache = new Map<string, string | null>();
  private collectionCreatorCache = new Map<string, string | null>();
  private tokenMediumKindCache = new Map<string, string | null>();
  private collectionMediumKindCache = new Map<string, string | null>();
  private settlementReceipts = new Set<string>();
  private sourceRetryAt = new Map<
    SourceTable,
    { at: number; attempt: number }
  >();

  constructor(
    private readonly client: Client,
    options: NotificationWorkerOptions = {}
  ) {
    this.batchSize = Math.max(options.batchSize ?? 250, 1);
  }

  async acquireLock(): Promise<boolean> {
    const result = await this.client.query<{ pg_try_advisory_lock: boolean }>(
      'SELECT pg_try_advisory_lock($1)',
      [NOTIFICATION_WORKER_LOCK_ID]
    );
    return result.rows[0]?.pg_try_advisory_lock ?? false;
  }

  async releaseLock(): Promise<void> {
    await this.client.query('SELECT pg_advisory_unlock($1)', [
      NOTIFICATION_WORKER_LOCK_ID,
    ]);
  }

  async runOnce(): Promise<SourceProcessingResult[]> {
    this.ruleCache = null;
    this.webhookCache.clear();
    this.blockCache.clear();
    this.muteCache.clear();
    this.tokenCache.clear();
    this.sourcePostCache.clear();
    this.collectionCreatorCache.clear();
    this.tokenMediumKindCache.clear();
    this.collectionMediumKindCache.clear();
    this.settlementReceipts.clear();
    const results: SourceProcessingResult[] = [];
    for (const sourceTable of SOURCE_TABLES) {
      const gate = this.sourceRetryAt.get(sourceTable);
      if (gate && Date.now() < gate.at) {
        logger.warn(
          { sourceTable, retryAt: new Date(gate.at).toISOString() },
          'Notification source backing off'
        );
        results.push(emptySourceResult(sourceTable));
        continue;
      }
      try {
        results.push(await this.processSourceTable(sourceTable));
        this.sourceRetryAt.delete(sourceTable);
      } catch (error) {
        if (isInboundBlockCheckUnavailable(error)) throw error;
        const attempt = gate?.attempt ?? 0;
        const delayMs = sourceRetryDelayMs(attempt);
        this.sourceRetryAt.set(sourceTable, {
          at: Date.now() + delayMs,
          attempt: attempt + 1,
        });
        logger.error(
          {
            sourceTable,
            tokenIds:
              error instanceof ScarceDirectoryError ? error.tokenIds : [],
            delayMs,
            error,
          },
          'Notification source failed; cursor unchanged, other sources continue'
        );
        results.push(emptySourceResult(sourceTable));
      }
    }
    return results;
  }

  async processSourceTable(
    sourceTable: SourceTable
  ): Promise<SourceProcessingResult> {
    const pendingDeliveries: Array<{
      notificationId: string;
      notification: NotificationInsert;
    }> = [];
    let cursor: CursorRow | null = null;

    await this.client.query('BEGIN');
    try {
      cursor = await getCursor(this.client, sourceTable);
      const rows = await this.fetchRows(sourceTable, cursor);

      if (sourceTable === 'scarces_events' && rows.length > 0) {
        await this.prepareScarcesBatch(rows);
      }

      if (rows.length === 0) {
        await this.client.query('COMMIT');
        return {
          sourceTable,
          processedRows: 0,
          insertedNotifications: 0,
          lastBlockHeight: String(cursor.last_block_height ?? '0'),
          lastEventId: cursor.last_event_id ?? '',
        };
      }

      let insertedNotifications = 0;

      for (const row of rows) {
        const notifications = await this.expandNotificationsForRules(
          await this.mapSourceRow(sourceTable, row)
        );
        for (const notification of notifications) {
          const suppressed = await inboundNotificationSuppressed(
            notification.recipient,
            notification.actor,
            {
              checkBlock: (recipient, actor) =>
                this.cachedBlock(recipient, actor),
              recipientMutesActor: (recipient, actor) =>
                this.cachedMute(recipient, actor),
            }
          );
          if (suppressed) {
            logger.debug(
              {
                recipient: notification.recipient,
                actor: notification.actor,
                type: notification.notificationType,
              },
              'Dropped notification for block or mute'
            );
            continue;
          }
          const insertedId = await insertNotification(
            this.client,
            notification
          );
          if (!insertedId) {
            continue;
          }
          insertedNotifications += 1;
          pendingDeliveries.push({
            notificationId: insertedId,
            notification,
          });
        }
      }

      const lastRow = rows.at(-1) as {
        id: string;
        block_height: string | number | null;
      };
      const lastBlockHeight = normalizeText(lastRow.block_height) ?? '0';
      const lastEventId = lastRow.id;

      await this.client.query(
        `
          UPDATE notification_cursors
          SET last_block_height = $2,
              last_event_id = $3,
              last_processed_at = NOW()
          WHERE source_table = $1
        `,
        [sourceTable, lastBlockHeight, lastEventId]
      );

      await this.client.query('COMMIT');

      // Deliver webhooks AFTER commit so Hasura can see the notification rows
      for (const { notificationId, notification } of pendingDeliveries) {
        await this.deliverNotification(notificationId, notification);
      }

      return {
        sourceTable,
        processedRows: rows.length,
        insertedNotifications,
        lastBlockHeight,
        lastEventId,
      };
    } catch (error) {
      await this.client.query('ROLLBACK');
      if (isUndefinedTableError(error)) {
        logger.warn(
          { sourceTable, error },
          'Notification source table missing; skipping source table'
        );
        return {
          sourceTable,
          processedRows: 0,
          insertedNotifications: 0,
          lastBlockHeight: String(cursor?.last_block_height ?? '0'),
          lastEventId:
            cursor?.last_event_id ??
            (sourceTable === 'app_notification_events'
              ? APP_NOTIFICATION_CURSOR_FLOOR_UUID
              : ''),
        };
      }
      throw error;
    }
  }

  private async fetchRows(
    sourceTable: SourceTable,
    cursor: CursorRow
  ): Promise<Array<Record<string, unknown>>> {
    const cursorEventId =
      sourceTable === 'app_notification_events'
        ? cursor.last_event_id || APP_NOTIFICATION_CURSOR_FLOOR_UUID
        : (cursor.last_event_id ?? '');

    const result = await this.client.query<Record<string, unknown>>(
      getSelectSql(sourceTable),
      [cursor.last_block_height ?? 0, cursorEventId, this.batchSize]
    );

    return result.rows;
  }

  private async mapSourceRow(
    sourceTable: SourceTable,
    row: Record<string, unknown>
  ): Promise<NotificationInsert[]> {
    switch (sourceTable) {
      case 'data_updates': {
        const dataRow = row as unknown as DataUpdateRow;
        if (
          normalizeText(dataRow.data_type) === 'endorsement' &&
          normalizeText(dataRow.operation) === 'set'
        ) {
          const priorEndorsementOperation =
            await lookupPriorEndorsementOperation(this.client, dataRow);
          return mapDataUpdateNotifications(dataRow, {
            priorEndorsementOperation,
          });
        }
        return mapDataUpdateNotifications(dataRow);
      }
      case 'group_updates': {
        const groupRow = row as unknown as GroupUpdateRow;
        const notifications = [...mapGroupInviteNotification(groupRow)];
        if (normalizeText(groupRow.operation) === 'proposal_created') {
          const recipients = await listCurrentGroupRecipients(
            this.client,
            groupRow
          );
          notifications.push(
            ...mapGroupProposalNotifications(groupRow, recipients)
          );
        }
        return notifications;
      }
      case 'rewards_events':
        return mapRewardsEventNotifications(row as unknown as RewardsEventRow);
      case 'boost_events':
        return mapBoostEventNotifications(row as unknown as BoostEventRow);
      case 'scarces_events':
        return mapScarcesEventNotifications(
          row as unknown as ScarcesEventRow,
          this.scarcesDirectory()
        );
      case 'social_spend_events':
        return mapSocialSpendNotifications(
          row as unknown as SocialSpendEventRow
        );
      case 'app_notification_events':
        return mapAppNotificationEventNotifications(
          row as unknown as AppNotificationEventRow
        );
    }
  }

  private async expandNotificationsForRules(
    notifications: NotificationInsert[]
  ): Promise<NotificationInsert[]> {
    const expanded: NotificationInsert[] = [];
    for (const notification of notifications) {
      if (
        notification.sourceContract !== 'core' ||
        notification.appId !== 'default'
      ) {
        expanded.push(notification);
        continue;
      }

      const matchedRules = (await this.getRuleCache()).filter((rule) =>
        matchesNotificationRule(rule, notification)
      );

      if (matchedRules.length === 0) {
        expanded.push(notification);
        continue;
      }

      for (const rule of matchedRules) {
        expanded.push({
          ...notification,
          ownerAccountId: rule.ownerAccountId,
          appId: rule.appId,
        });
      }
    }
    return expanded;
  }

  private async getRuleCache(): Promise<NotificationRuleRecord[]> {
    if (!this.ruleCache) {
      this.ruleCache = await listAllNotificationRules();
    }
    return this.ruleCache;
  }

  private pairKey(recipient: string, actor: string): string {
    return `${recipient}\0${actor}`;
  }

  private async cachedBlock(
    recipient: string,
    actor: string
  ): Promise<BlockCheckResult> {
    const key = this.pairKey(recipient, actor);
    const cached = this.blockCache.get(key);
    if (cached != null) return { ok: true, blocked: cached };
    const result = await checkBlockEitherWay(recipient, actor);
    if (result.ok) this.blockCache.set(key, result.blocked);
    return result;
  }

  private async cachedMute(recipient: string, actor: string): Promise<boolean> {
    const key = this.pairKey(recipient, actor);
    const cached = this.muteCache.get(key);
    if (cached != null) return cached;
    let muted = false;
    try {
      const result = await this.client.query(
        `
          SELECT 1
          FROM user_mutes
          WHERE owner_account_id = $1
            AND muted_account_id = $2
          LIMIT 1
        `,
        [recipient, actor]
      );
      muted = (result.rowCount ?? 0) > 0;
    } catch (error) {
      if (!isUndefinedTableError(error)) throw error;
    }
    this.muteCache.set(key, muted);
    return muted;
  }

  private scarcesDirectory(): ScarcesDirectory {
    return {
      ownerByToken: async (tokenId) => this.tokenCache.get(tokenId) ?? null,
      sourcePostByToken: async (tokenId) =>
        this.sourcePostCache.get(tokenId) ?? null,
      creatorByCollection: async (collectionId) =>
        this.collectionCreatorCache.get(collectionId) ?? null,
      receiptHasSettlement: async (receiptId) =>
        this.settlementReceipts.has(receiptId),
      mediumKindByToken: async (tokenId) =>
        this.tokenMediumKindCache.get(tokenId) ?? null,
      mediumKindByCollection: async (collectionId) =>
        this.collectionMediumKindCache.get(collectionId) ?? null,
    };
  }

  /**
   * One indexed read for every token in this batch, plus receipt ids that
   * also carry a sale. A lookup error throws {@link ScarceDirectoryError}
   * before any cursor advance.
   */
  private async prepareScarcesBatch(
    rows: Array<Record<string, unknown>>
  ): Promise<void> {
    const scarceRows = rows as unknown as ScarcesEventRow[];
    const tokenIds = new Set<string>();
    const collectionIds = new Set<string>();
    const receiptIds = new Set<string>();
    for (const row of scarceRows) {
      const tokenId = normalizeText(row.token_id);
      if (tokenId) tokenIds.add(tokenId);
      for (const id of parseJsonStringList(row.token_ids)) tokenIds.add(id);
      const collectionId = normalizeText(row.collection_id);
      if (collectionId) collectionIds.add(collectionId);
      const receiptId = normalizeText(row.receipt_id);
      if (receiptId) receiptIds.add(receiptId);
      if (receiptId && isSettlementOperation(row.operation)) {
        this.settlementReceipts.add(receiptId);
      }
    }

    const wanted = [...tokenIds];
    try {
      if (receiptIds.size > 0) {
        const settled = await this.client.query<{ receipt_id: string }>(
          `
            SELECT DISTINCT receipt_id
            FROM scarces_events
            WHERE receipt_id = ANY($1::text[])
              AND operation = ANY($2::text[])
          `,
          [[...receiptIds], [...SETTLEMENT_OPERATIONS]]
        );
        for (const row of settled.rows) {
          const receiptId = normalizeText(row.receipt_id);
          if (receiptId) this.settlementReceipts.add(receiptId);
        }
      }

      const events: ScarceTokenEvent[] = [];
      if (wanted.length > 0) {
        const indexed = await this.client.query<ScarceTokenDbRow>(
          SCARCE_TOKEN_EVENT_SQL,
          [wanted]
        );
        const arrays = await this.client.query<ScarceTokenDbRow>(
          SCARCE_TOKEN_ARRAY_SQL,
          [wanted, [...SCARCE_ARRAY_OPERATIONS]]
        );
        const seen = new Set<string>();
        for (const row of [...indexed.rows, ...arrays.rows]) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          events.push(scarceTokenEventFromDb(row));
        }
      }
      const resolved = resolveScarceTokenRecords(events, wanted);
      for (const tokenId of wanted) {
        const record = resolved.get(tokenId) ?? null;
        this.tokenCache.set(tokenId, record);
        if (record?.collectionId && !isPostScarceToken(tokenId)) {
          collectionIds.add(record.collectionId);
        }
      }
      await this.rememberPostScarceSources(
        wanted.filter((tokenId) => isPostScarceToken(tokenId))
      );

      if (collectionIds.size > 0) {
        const creators = await this.client.query<{
          collection_id: string;
          creator_id: string | null;
        }>(
          `
            SELECT collection_id, NULLIF(creator_id, '') AS creator_id
            FROM scarces_collections_current
            WHERE collection_id = ANY($1::text[])
          `,
          [[...collectionIds]]
        );
        const found = new Set<string>();
        for (const row of creators.rows) {
          const collectionId = normalizeText(row.collection_id);
          if (!collectionId) continue;
          found.add(collectionId);
          const creator = normalizeAccountId(row.creator_id);
          this.collectionCreatorCache.set(
            collectionId,
            creator && creator !== 'unknown' ? creator : null
          );
        }
        for (const collectionId of collectionIds) {
          if (!found.has(collectionId)) {
            this.collectionCreatorCache.set(collectionId, null);
          }
        }
      }
      await this.rememberMediumKinds(wanted, [...collectionIds]);
    } catch (error) {
      if (error instanceof ScarceDirectoryError) throw error;
      throw new ScarceDirectoryError(wanted, error);
    }
  }

  /**
   * `scarces_events` has no item kind. Tokens and collections current do.
   * A missing table or column leaves the kind empty so copy falls back to
   * "scarce". Any other lookup error fails the batch.
   */
  private async rememberMediumKinds(
    tokenIds: string[],
    collectionIds: string[]
  ): Promise<void> {
    if (tokenIds.length > 0) {
      try {
        const tokens = await this.client.query<{
          token_id: string;
          medium_kind: string | null;
        }>(
          `
            SELECT token_id, NULLIF(btrim(medium_kind), '') AS medium_kind
            FROM scarces_tokens_current
            WHERE token_id = ANY($1::text[])
          `,
          [tokenIds]
        );
        const found = new Set<string>();
        for (const row of tokens.rows) {
          const tokenId = normalizeText(row.token_id);
          if (!tokenId) continue;
          found.add(tokenId);
          this.tokenMediumKindCache.set(
            tokenId,
            normalizeText(row.medium_kind)?.toLowerCase() ?? null
          );
        }
        for (const tokenId of tokenIds) {
          if (!found.has(tokenId)) this.tokenMediumKindCache.set(tokenId, null);
        }
      } catch (error) {
        if (!isOptionalLookupError(error)) throw error;
        for (const tokenId of tokenIds) {
          this.tokenMediumKindCache.set(tokenId, null);
        }
      }
    }
    if (collectionIds.length > 0) {
      try {
        const collections = await this.client.query<{
          collection_id: string;
          medium_kind: string | null;
        }>(
          `
            SELECT collection_id, NULLIF(btrim(medium_kind), '') AS medium_kind
            FROM scarces_collections_current
            WHERE collection_id = ANY($1::text[])
          `,
          [collectionIds]
        );
        const found = new Set<string>();
        for (const row of collections.rows) {
          const collectionId = normalizeText(row.collection_id);
          if (!collectionId) continue;
          found.add(collectionId);
          this.collectionMediumKindCache.set(
            collectionId,
            normalizeText(row.medium_kind)?.toLowerCase() ?? null
          );
        }
        for (const collectionId of collectionIds) {
          if (!found.has(collectionId)) {
            this.collectionMediumKindCache.set(collectionId, null);
          }
        }
      } catch (error) {
        if (!isOptionalLookupError(error)) throw error;
        for (const collectionId of collectionIds) {
          this.collectionMediumKindCache.set(collectionId, null);
        }
      }
    }
  }

  /**
   * Post scarces keep their source post on the live listing, and on the
   * `list_native` event after that listing is sold. A missing table or
   * column leaves the path empty. Any other lookup error fails the batch
   * so the cursor stays put instead of committing a Collectibles link.
   */
  private async rememberPostScarceSources(tokenIds: string[]): Promise<void> {
    if (tokenIds.length === 0) return;
    try {
      const listed = await this.client.query<{
        token_id: string;
        source_post_path: string | null;
      }>(
        `
          SELECT token_id, source_post_path
          FROM scarces_active_listings
          WHERE token_id = ANY($1::text[])
            AND source_post_path IS NOT NULL
            AND btrim(source_post_path) <> ''
        `,
        [tokenIds]
      );
      for (const row of listed.rows) {
        const tokenId = normalizeText(row.token_id);
        const path = normalizeText(row.source_post_path);
        if (tokenId && path) this.sourcePostCache.set(tokenId, path);
      }
    } catch (error) {
      if (!isOptionalLookupError(error)) throw error;
    }
    const missing = tokenIds.filter(
      (tokenId) => !this.sourcePostCache.has(tokenId)
    );
    if (missing.length > 0) {
      try {
        const events = await this.client.query<{
          token_id: string;
          extra_data: string | null;
        }>(
          `
            SELECT DISTINCT ON (token_id) token_id, extra_data
            FROM scarces_events
            WHERE token_id = ANY($1::text[])
              AND operation = 'list_native'
            ORDER BY token_id, block_height DESC, id DESC
          `,
          [missing]
        );
        for (const row of events.rows) {
          const tokenId = normalizeText(row.token_id);
          const path = sourcePostPathFromScarceExtra(row.extra_data);
          if (tokenId && path) this.sourcePostCache.set(tokenId, path);
        }
      } catch (error) {
        if (!isOptionalLookupError(error)) throw error;
      }
    }
    for (const tokenId of tokenIds) {
      if (!this.sourcePostCache.has(tokenId)) {
        this.sourcePostCache.set(tokenId, null);
      }
    }
  }

  private async deliverNotification(
    notificationId: string,
    notification: NotificationInsert
  ): Promise<void> {
    const cacheKey = `${notification.ownerAccountId}:${notification.appId}`;
    let endpoints = this.webhookCache.get(cacheKey);
    if (!endpoints) {
      endpoints = await listNotificationWebhooksForApp(
        notification.ownerAccountId,
        notification.appId
      );
      this.webhookCache.set(cacheKey, endpoints);
    }

    for (const endpoint of endpoints) {
      await sendNotificationWebhookDelivery({
        endpoint,
        notificationId,
        payload: {
          event: 'notification.created',
          notification: {
            id: notificationId,
            recipient: notification.recipient,
            actor: notification.actor,
            type: notification.notificationType,
            createdAt: notification.createdAt,
            appId: notification.appId,
            source: {
              contract: notification.sourceContract,
              receiptId: notification.sourceReceiptId,
              blockHeight: notification.sourceBlockHeight,
            },
            context: notification.context,
          },
        },
      });
    }
  }
}

function matchesNotificationRule(
  rule: NotificationRuleRecord,
  notification: NotificationInsert
): boolean {
  if (!rule.active) {
    return false;
  }

  const groupId =
    typeof notification.context.groupId === 'string'
      ? notification.context.groupId
      : null;

  const targetMatches =
    (rule.ruleType === 'recipient' &&
      rule.recipientAccountId === notification.recipient) ||
    (rule.ruleType === 'group' && rule.groupId === groupId);

  if (!targetMatches) {
    return false;
  }

  return (
    !rule.notificationTypes ||
    rule.notificationTypes.includes(notification.notificationType)
  );
}

async function insertNotification(
  client: Client,
  notification: NotificationInsert
): Promise<string | null> {
  const ownerAccountId = await resolveOwnerAccountId(notification);
  if (!ownerAccountId) {
    return null;
  }

  const result = await client.query<{ id: string }>(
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
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
      ON CONFLICT (owner_account_id, app_id, dedupe_key) DO NOTHING
      RETURNING id
    `,
    [
      ownerAccountId,
      notification.appId,
      notification.recipient,
      notification.actor,
      notification.notificationType,
      notification.sourceContract,
      notification.sourceReceiptId,
      notification.sourceBlockHeight,
      notification.dedupeKey,
      JSON.stringify(notification.context),
      notification.createdAt,
    ]
  );

  return result.rows[0]?.id ?? null;
}

export async function runNotificationWorkerOnce(
  client: Client,
  options: NotificationWorkerOptions = {}
): Promise<SourceProcessingResult[]> {
  const worker = new NotificationWorker(client, options);
  return worker.runOnce();
}

export function logProcessingSummary(results: SourceProcessingResult[]): void {
  const totals = results.reduce(
    (summary, result) => ({
      processedRows: summary.processedRows + result.processedRows,
      insertedNotifications:
        summary.insertedNotifications + result.insertedNotifications,
    }),
    { processedRows: 0, insertedNotifications: 0 }
  );

  logger.info(
    {
      totals,
      sources: results,
    },
    'Notification worker cycle complete'
  );
}
