/**
 * Web Push subscriptions + delivery for first-party Activity.
 *
 * Storage is PostgreSQL when DATABASE_URL is set (same DB as notifications).
 * Delivery is driven by LISTEN `notification_push` in the notification worker
 * so worker, DM, and DAO inserts all fan out without sharing TS helpers.
 */

import {
  ACTIVITY_EXCLUDE_TYPES,
  SELF_CONFIRMED_NOTIFICATION_TYPES,
  extractPostMedia,
} from '@onsocial/sdk';
import { Pool } from 'pg';
import webpush from 'web-push';
import { config } from '../../config/index.js';
import { logger } from '../../logger.js';
import { landedSocialLabel, scarceNearLabel } from './amount-label.js';
import { getUnreadNotificationCount } from './index.js';

export interface PushSubscriptionRecord {
  id: string;
  ownerAccountId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

export interface PushStatus {
  configured: boolean;
  enabled: boolean;
  subscriptionCount: number;
  /** Whether the endpoint passed to status is on for this account. */
  deviceEnabled: boolean;
}

export interface WebPushAction {
  action: 'open' | 'mark-read';
  title: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  notificationId: string;
  /** DMs alert again when the same thread replaces. Activity replaces quietly. */
  renotify: boolean;
  icon?: string;
  image?: string;
  actions: WebPushAction[];
}

export interface PushError {
  code: 'NOT_CONFIGURED' | 'INVALID_SUBSCRIPTION' | 'NOT_FOUND';
  message: string;
}

type NotificationRow = {
  id: string;
  recipient: string;
  actor: string;
  notification_type: string;
  context: Record<string, unknown> | null;
};

type StoredNotificationRow = NotificationRow & {
  owner_account_id: string;
  app_id: string;
};

interface PushSubscriptionStatus {
  enabled: boolean;
  subscriptionCount: number;
  deviceEnabled: boolean;
}

interface PushSubscriptionStore {
  /** One endpoint belongs to one account. The latest subscribe takes it. */
  upsert(
    ownerAccountId: string,
    input: PushSubscriptionInput
  ): Promise<PushSubscriptionRecord>;
  listEnabled(ownerAccountId: string): Promise<PushSubscriptionRecord[]>;
  setEnabled(ownerAccountId: string, enabled: boolean): Promise<number>;
  remove(ownerAccountId: string, endpoint: string): Promise<boolean>;
  status(
    ownerAccountId: string,
    endpoint: string | null
  ): Promise<PushSubscriptionStatus>;
  removeByEndpoint(endpoint: string): Promise<void>;
  /** Move a row to the browser's new endpoint. False when the old one is unknown. */
  rotate(oldEndpoint: string, input: PushSubscriptionInput): Promise<boolean>;
}

function normalizeAccountId(accountId: string): string {
  return accountId.trim().toLowerCase();
}

/**
 * Browser push services. The gateway POSTs to whatever endpoint is stored, so
 * an arbitrary https URL would let a caller aim it at any host.
 */
const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
];
const PUSH_SERVICE_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com'];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username) return false;
  const host = url.hostname.toLowerCase();
  return (
    PUSH_SERVICE_HOSTS.includes(host) ||
    PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

function isValidKey(value: string): boolean {
  return value.trim().length >= 8;
}

class MemoryPushStore implements PushSubscriptionStore {
  private rows = new Map<string, PushSubscriptionRecord>();

  private owned(ownerAccountId: string): PushSubscriptionRecord[] {
    return Array.from(this.rows.values()).filter(
      (row) => row.ownerAccountId === ownerAccountId
    );
  }

  async upsert(
    ownerAccountId: string,
    input: PushSubscriptionInput
  ): Promise<PushSubscriptionRecord> {
    const now = new Date().toISOString();
    const existing = this.rows.get(input.endpoint);
    const record: PushSubscriptionRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      ownerAccountId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? existing?.userAgent ?? null,
      enabled: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.rows.set(input.endpoint, record);
    return record;
  }

  async listEnabled(ownerAccountId: string): Promise<PushSubscriptionRecord[]> {
    return this.owned(ownerAccountId).filter((row) => row.enabled);
  }

  async setEnabled(ownerAccountId: string, enabled: boolean): Promise<number> {
    const rows = this.owned(ownerAccountId);
    for (const row of rows) {
      row.enabled = enabled;
      row.updatedAt = new Date().toISOString();
    }
    return rows.length;
  }

  async remove(ownerAccountId: string, endpoint: string): Promise<boolean> {
    if (this.rows.get(endpoint)?.ownerAccountId !== ownerAccountId) {
      return false;
    }
    return this.rows.delete(endpoint);
  }

  async status(
    ownerAccountId: string,
    endpoint: string | null
  ): Promise<PushSubscriptionStatus> {
    const enabledRows = this.owned(ownerAccountId).filter((row) => row.enabled);
    return {
      enabled: enabledRows.length > 0,
      subscriptionCount: enabledRows.length,
      deviceEnabled: enabledRows.some((row) => row.endpoint === endpoint),
    };
  }

  async removeByEndpoint(endpoint: string): Promise<void> {
    this.rows.delete(endpoint);
  }

  async rotate(
    oldEndpoint: string,
    input: PushSubscriptionInput
  ): Promise<boolean> {
    const old = this.rows.get(oldEndpoint);
    if (!old) return false;
    this.rows.delete(oldEndpoint);
    const current = this.rows.get(input.endpoint);
    if (current) {
      current.p256dh = input.p256dh;
      current.auth = input.auth;
      current.updatedAt = new Date().toISOString();
      return true;
    }
    this.rows.set(input.endpoint, {
      ...old,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      updatedAt: new Date().toISOString(),
    });
    return true;
  }
}

class PostgresPushStore implements PushSubscriptionStore {
  constructor(private readonly pool: Pool) {}

  async upsert(
    ownerAccountId: string,
    input: PushSubscriptionInput
  ): Promise<PushSubscriptionRecord> {
    const result = await this.pool.query<{
      id: string;
      owner_account_id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      user_agent: string | null;
      enabled: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `INSERT INTO push_subscriptions (
         owner_account_id, endpoint, p256dh, auth, user_agent, enabled
       ) VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (endpoint) DO UPDATE SET
         owner_account_id = EXCLUDED.owner_account_id,
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         user_agent = COALESCE(EXCLUDED.user_agent, push_subscriptions.user_agent),
         enabled = TRUE,
         updated_at = NOW()
       RETURNING *`,
      [
        ownerAccountId,
        input.endpoint,
        input.p256dh,
        input.auth,
        input.userAgent ?? null,
      ]
    );
    return mapRow(result.rows[0]!);
  }

  async listEnabled(ownerAccountId: string): Promise<PushSubscriptionRecord[]> {
    const result = await this.pool.query<{
      id: string;
      owner_account_id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      user_agent: string | null;
      enabled: boolean;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM push_subscriptions
       WHERE owner_account_id = $1 AND enabled = TRUE`,
      [ownerAccountId]
    );
    return result.rows.map(mapRow);
  }

  async setEnabled(ownerAccountId: string, enabled: boolean): Promise<number> {
    const result = await this.pool.query(
      `UPDATE push_subscriptions
       SET enabled = $2, updated_at = NOW()
       WHERE owner_account_id = $1`,
      [ownerAccountId, enabled]
    );
    return result.rowCount ?? 0;
  }

  async remove(ownerAccountId: string, endpoint: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM push_subscriptions
       WHERE owner_account_id = $1 AND endpoint = $2`,
      [ownerAccountId, endpoint]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async status(
    ownerAccountId: string,
    endpoint: string | null
  ): Promise<PushSubscriptionStatus> {
    const result = await this.pool.query<{ count: string; device: boolean }>(
      `SELECT COUNT(*)::text AS count,
              COALESCE(BOOL_OR(endpoint = $2), FALSE) AS device
       FROM push_subscriptions
       WHERE owner_account_id = $1 AND enabled = TRUE`,
      [ownerAccountId, endpoint]
    );
    const count = Number.parseInt(result.rows[0]?.count ?? '0', 10) || 0;
    return {
      enabled: count > 0,
      subscriptionCount: count,
      deviceEnabled: result.rows[0]?.device === true,
    };
  }

  async removeByEndpoint(endpoint: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM push_subscriptions WHERE endpoint = $1`,
      [endpoint]
    );
  }

  async rotate(
    oldEndpoint: string,
    input: PushSubscriptionInput
  ): Promise<boolean> {
    const result = await this.pool.query(
      `WITH old AS (
         DELETE FROM push_subscriptions WHERE endpoint = $1
         RETURNING owner_account_id, user_agent, enabled, created_at
       )
       INSERT INTO push_subscriptions (
         owner_account_id, endpoint, p256dh, auth, user_agent, enabled, created_at
       )
       SELECT owner_account_id, $2, $3, $4, user_agent, enabled, created_at
       FROM old
       ON CONFLICT (endpoint) DO UPDATE SET
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         updated_at = NOW()`,
      [oldEndpoint, input.endpoint, input.p256dh, input.auth]
    );
    return (result.rowCount ?? 0) > 0;
  }
}

function mapRow(row: {
  id: string;
  owner_account_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  enabled: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): PushSubscriptionRecord {
  return {
    id: row.id,
    ownerAccountId: row.owner_account_id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    userAgent: row.user_agent,
    enabled: row.enabled,
    createdAt:
      typeof row.created_at === 'string'
        ? row.created_at
        : row.created_at.toISOString(),
    updatedAt:
      typeof row.updated_at === 'string'
        ? row.updated_at
        : row.updated_at.toISOString(),
  };
}

const databaseUrl = process.env.DATABASE_URL;
const allowMemoryStore =
  process.env.NODE_ENV !== 'production' ||
  process.env.PUSH_ALLOW_MEMORY_STORE === '1';

if (!databaseUrl && !allowMemoryStore) {
  throw new Error(
    'FATAL: DATABASE_URL is required for Web Push subscriptions in production'
  );
}

const pool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;
const store: PushSubscriptionStore = pool
  ? new PostgresPushStore(pool)
  : new MemoryPushStore();

let vapidConfigured = false;

function ensureVapid(): boolean {
  if (vapidConfigured) return true;
  const publicKey = config.vapidPublicKey;
  const privateKey = config.vapidPrivateKey;
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(config.vapidSubject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export function isWebPushConfigured(): boolean {
  return Boolean(config.vapidPublicKey && config.vapidPrivateKey);
}

export function getVapidPublicKey(): string | null {
  return config.vapidPublicKey || null;
}

function textField(
  context: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = context?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function numberField(
  context: Record<string, unknown> | null | undefined,
  key: string
): number | null {
  const value = context?.[key];
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function pushReactionVerb(
  context: Record<string, unknown> | null | undefined
): string {
  const raw = textField(context, 'reactionValue');
  if (!raw) return 'reacted to your post';
  try {
    const parsed = JSON.parse(raw) as { type?: unknown };
    if (parsed?.type === 'like') return 'liked your post';
  } catch {
    // Plain emoji / short token from older writers.
    if (raw.length <= 8 && !raw.includes('{')) {
      return `reacted ${raw} to your post`;
    }
  }
  return 'reacted to your post';
}

function pushDaoVoteVerb(vote: string | null | undefined): string {
  switch ((vote ?? '').trim()) {
    case 'Approve':
      return 'approved your proposal';
    case 'Reject':
      return 'rejected your proposal';
    case 'Remove':
      return 'voted to remove your proposal';
    default:
      return 'voted on your proposal';
  }
}

/** Compact verb for OS notification body (mirrors app Activity copy). */
export function pushNotificationVerb(
  type: string,
  _context?: Record<string, unknown> | null
): string {
  switch (type) {
    case 'reply':
      return 'replied to your post';
    case 'quote':
      return 'quoted your post';
    case 'repost':
      return 'reposted your post';
    case 'reaction':
      return pushReactionVerb(_context);
    case 'mention':
      return 'mentioned you';
    case 'standing_new':
      return 'stood with you';
    case 'endorsement_new':
      return 'endorsed you';
    case 'endorsement_supported':
      return 'supported your endorsement';
    case 'profile_supported':
      return 'supported you';
    case 'signal_profile':
      return 'signaled you';
    case 'boost_post':
      return 'amplified your post';
    case 'dm':
      return 'sent a private message';
    case 'group_invite':
      return 'invited you';
    case 'group_proposal':
      return 'opened a proposal';
    case 'dao_proposal':
      return 'opened a proposal';
    case 'dao_proposal_resolved': {
      const status = textField(_context, 'status');
      switch ((status ?? '').trim()) {
        case 'Approved':
          return 'Proposal approved';
        case 'Rejected':
          return 'Proposal rejected';
        case 'Removed':
          return 'Proposal removed';
        case 'Expired':
          return 'Proposal expired';
        case 'Failed':
          return 'Proposal failed';
        case 'Moved':
          return 'Proposal moved';
        default:
          return 'Proposal resolved';
      }
    }
    case 'dao_proposal_vote':
      return pushDaoVoteVerb(textField(_context, 'vote'));
    case 'scarces_sold':
      return 'bought this';
    case 'royalty_paid':
      return _context?.buyback === true
        ? 'royalty on your purchase'
        : 'paid you a royalty';
    case 'scarces_offer':
      return 'made an offer';
    case 'scarces_received':
      return pushScarcesReceivedVerb(_context);
    case 'reward_credited':
      return 'SOCIAL credited';
    case 'reward_claimed':
      return 'SOCIAL collected';
    case 'season_claim_open':
      return 'rally rewards ready to collect';
    case 'boost_locked':
      return 'your boost is locked';
    case 'boost_extended':
      return 'your boost was extended';
    case 'boost_unlocked':
      return 'your boost unlocked';
    case 'boost_reward_claimed':
      return 'boost collected';
    case 'boost_credits_purchased':
      return 'credits bought';
    case 'boost_storage_deposited':
      return 'storage deposited';
    case 'app_event':
      return 'app update';
    case 'profile_anniversary': {
      const years = numberField(_context, 'years');
      if (years === 1) return '1 year on OnSocial';
      if (years != null && years > 1) return `${years} years on OnSocial`;
      return 'anniversary on OnSocial';
    }
    default:
      if (type.startsWith('boost_')) return 'boost update';
      return 'new activity';
  }
}

/** Deep link path for notification click (app-relative). */
export function pushNotificationUrl(row: {
  notification_type: string;
  actor: string;
  recipient?: string;
  context: Record<string, unknown> | null;
}): string {
  const type = row.notification_type;
  const context = row.context;
  const actor = row.actor?.trim() || null;

  if (type === 'dm') {
    const threadId = textField(context, 'threadId');
    const peer =
      textField(context, 'peerAccountId') ??
      textField(context, 'peer') ??
      actor;
    if (threadId) {
      return `/messages?thread=${encodeURIComponent(threadId)}`;
    }
    if (peer) {
      return `/messages?peer=${encodeURIComponent(peer)}`;
    }
    return '/messages';
  }

  if (
    type === 'dao_proposal' ||
    type === 'dao_proposal_resolved' ||
    type === 'dao_proposal_vote'
  ) {
    const daoAccountId = textField(context, 'daoAccountId');
    if (daoAccountId) {
      const proposalId = numberField(context, 'proposalId');
      const qs = new URLSearchParams();
      if (proposalId != null) qs.set('proposal', String(proposalId));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return `/@${encodeURIComponent(daoAccountId)}${suffix}`;
    }
  }

  if (type === 'group_invite' || type === 'group_proposal') {
    const groupId = textField(context, 'groupId');
    if (groupId) {
      return type === 'group_proposal'
        ? `/groups/${encodeURIComponent(groupId)}?sheet=proposals`
        : `/groups/${encodeURIComponent(groupId)}`;
    }
    return '/groups';
  }

  if (type === 'endorsement_new' || type === 'endorsement_supported') {
    const target =
      textField(context, 'targetAccount') ?? (row.recipient?.trim() || null);
    if (target) {
      const topic = textField(context, 'topic');
      const id = textField(context, 'targetId');
      const issuer =
        type === 'endorsement_new' ? actor : textField(context, 'issuer');
      const params = new URLSearchParams();
      if (id) params.set('endorsement', id);
      const needsIssuer =
        Boolean(issuer) &&
        (!id ||
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            id
          ));
      if (needsIssuer && issuer) params.set('issuer', issuer);
      if (topic && !id) params.set('topic', topic);
      const qs = params.toString();
      return `/@${encodeURIComponent(target)}${qs ? `?${qs}` : ''}`;
    }
  }

  if (type === 'profile_anniversary') {
    const accountId =
      textField(context, 'accountId') ?? (row.recipient?.trim() || null);
    if (accountId) {
      return `/@${encodeURIComponent(accountId)}`;
    }
    return '/notifications';
  }

  if (
    type === 'scarces_sold' ||
    type === 'royalty_paid' ||
    type === 'scarces_offer' ||
    type === 'scarces_received'
  ) {
    const tokenId = textField(context, 'tokenId');
    if (tokenId?.startsWith('s:')) {
      const fromPath =
        parsePushPostPath(textField(context, 'sourcePostPath')) ??
        parsePushPostPath(textField(context, 'postPath')) ??
        parsePushPostPath(textField(context, 'path'));
      if (fromPath) {
        return fromPath.groupId
          ? `/groups/${encodeURIComponent(fromPath.groupId)}/posts/${encodeURIComponent(fromPath.author)}/${encodeURIComponent(fromPath.postId)}`
          : `/@${encodeURIComponent(fromPath.author)}/posts/${encodeURIComponent(fromPath.postId)}`;
      }
      return '/collectibles';
    }
    const collectionId = textField(context, 'collectionId');
    if (collectionId) {
      const base = `/collection/${encodeURIComponent(collectionId)}`;
      if (!tokenId) return base;
      const params = new URLSearchParams();
      params.set('t', tokenId);
      return `${base}?${params.toString()}`;
    }
  }

  if (type === 'boost_post') {
    const fromPath =
      parsePushPostPath(textField(context, 'path')) ??
      parsePushPostPath(textField(context, 'targetId'));
    if (fromPath) {
      return fromPath.groupId
        ? `/groups/${encodeURIComponent(fromPath.groupId)}/posts/${encodeURIComponent(fromPath.author)}/${encodeURIComponent(fromPath.postId)}`
        : `/@${encodeURIComponent(fromPath.author)}/posts/${encodeURIComponent(fromPath.postId)}`;
    }
  }

  if (type.startsWith('boost_') && type !== 'boost_post') {
    const recipient = row.recipient?.trim();
    if (recipient) {
      return `/@${encodeURIComponent(recipient)}?sheet=boost`;
    }
    return '/home';
  }

  if (type.startsWith('reward_')) {
    return '/home?sheet=wallet';
  }

  if (type === 'season_claim_open') {
    return '/home?sheet=rally';
  }

  if (
    type === 'reply' ||
    type === 'quote' ||
    type === 'repost' ||
    type === 'mention' ||
    type === 'reaction'
  ) {
    const contextGroupId = textField(context, 'groupId');
    const fromPath =
      type === 'reaction'
        ? (parsePushPostPath(textField(context, 'reactionTargetPath')) ??
          parsePushReactionPath(textField(context, 'path')))
        : (parsePushPostPath(textField(context, 'parentPath')) ??
          parsePushPostPath(textField(context, 'refPath')) ??
          parsePushPostPath(textField(context, 'path')));
    const postId = fromPath?.postId ?? textField(context, 'postId');
    const author = fromPath?.author ?? (type === 'reaction' ? null : actor);
    const groupId = fromPath?.groupId ?? contextGroupId;
    if (author && postId) {
      const href = groupId
        ? `/groups/${encodeURIComponent(groupId)}/posts/${encodeURIComponent(author)}/${encodeURIComponent(postId)}`
        : `/@${encodeURIComponent(author)}/posts/${encodeURIComponent(postId)}`;
      if (type === 'reply') {
        const replyId = textField(context, 'postId');
        if (replyId && replyId !== postId) {
          return `${href}?reply=${encodeURIComponent(replyId)}`;
        }
      }
      return href;
    }
  }

  if (actor) {
    return `/@${encodeURIComponent(actor)}`;
  }

  return '/notifications';
}

function parsePushPostPath(
  path: string | null
): { author: string; postId: string; groupId?: string } | null {
  if (!path) return null;
  const trimmed = path.trim();
  const group = trimmed.match(
    /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/
  );
  if (group?.[1] && group[2] && group[3]) {
    return { author: group[1], postId: group[3], groupId: group[2] };
  }
  const personal = trimmed.match(/^([^/]+)\/post\/(.+)$/);
  if (!personal?.[1] || !personal[2]) return null;
  if (personal[1] === 'like' || personal[1] === 'love') return null;
  return { author: personal[1], postId: personal[2] };
}

function parsePushReactionPath(
  path: string | null
): { author: string; postId: string; groupId?: string } | null {
  if (!path) return null;
  const trimmed = path.trim();
  const v1 = trimmed.match(
    /^[^/]+\/reaction\/([^/]+)\/[^/]+\/((?:groups\/[^/]+\/content\/)?post\/.+)$/
  );
  if (v1?.[1] && v1[2]) return parsePushPostPath(`${v1[1]}/${v1[2]}`);
  const legacy = trimmed.match(
    /^[^/]+\/reaction\/([^/]+)\/((?:groups\/[^/]+\/content\/)?post\/.+)$/
  );
  if (legacy?.[1] && legacy[2])
    return parsePushPostPath(`${legacy[1]}/${legacy[2]}`);
  return null;
}

function receivedCount(
  context: Record<string, unknown> | null | undefined
): number {
  const value = context?.count;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed >= 1) return parsed;
  }
  return 1;
}

const SCARCE_RECEIVED_NOUNS: Record<string, { one: string; many: string }> = {
  ticket: { one: 'ticket', many: 'tickets' },
  postcard: { one: 'postcard', many: 'postcards' },
  coupon: { one: 'coupon', many: 'coupons' },
  membership: { one: 'pass', many: 'passes' },
  pass: { one: 'pass', many: 'passes' },
  art: { one: 'edition', many: 'editions' },
  writing: { one: 'copy', many: 'copies' },
  audio: { one: 'edition', many: 'editions' },
  music: { one: 'edition', many: 'editions' },
  video: { one: 'edition', many: 'editions' },
  thought: { one: 'copy', many: 'copies' },
  custom: { one: 'edition', many: 'editions' },
};

function pushScarceReceivedNoun(
  mediumKind: string | null,
  count: number
): string {
  const entry = mediumKind ? SCARCE_RECEIVED_NOUNS[mediumKind] : undefined;
  if (!entry) return count === 1 ? 'scarce' : 'scarces';
  return count === 1 ? entry.one : entry.many;
}

function pushScarceReceivedArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? 'an' : 'a';
}

/** Mirrors Activity copy for a scarce landing in your wallet. */
function pushScarcesReceivedVerb(
  context: Record<string, unknown> | null | undefined
): string {
  const count = receivedCount(context);
  const mediumKind = textField(context, 'mediumKind')?.toLowerCase() ?? null;
  const noun = pushScarceReceivedNoun(mediumKind, count);
  if (context?.gift === true) {
    return `gifted you ${count} ${noun}`;
  }
  return count === 1
    ? `sent you ${pushScarceReceivedArticle(noun)} ${noun}`
    : `sent you ${count} ${noun}`;
}

/** Absolute https URL a service worker can show. Anything else is dropped. */
export function pushSafeHttpsUrl(
  value: string | null | undefined
): string | null {
  const cleaned = value?.trim();
  if (!cleaned) return null;
  let candidate = cleaned;
  if (/^ipfs:\/\//i.test(cleaned)) {
    const cid = cleaned.slice('ipfs://'.length).replace(/^ipfs\//, '');
    if (!cid) return null;
    candidate = `${config.lighthouseGatewayBase.replace(/\/+$/, '')}/${cid}`;
  } else if (/^[a-z0-9]+$/i.test(cleaned)) {
    candidate = `${config.lighthouseGatewayBase.replace(/\/+$/, '')}/${cleaned}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function postCollapseTarget(
  type: string,
  context: Record<string, unknown> | null
): string | null {
  const fromPath =
    type === 'reaction'
      ? (parsePushPostPath(textField(context, 'reactionTargetPath')) ??
        parsePushReactionPath(textField(context, 'path')))
      : (parsePushPostPath(textField(context, 'parentPath')) ??
        parsePushPostPath(textField(context, 'refPath')) ??
        parsePushPostPath(textField(context, 'path')));
  if (!fromPath) return null;
  return `${fromPath.author}/${fromPath.groupId ?? ''}/${fromPath.postId}`;
}

/**
 * One OS notification per type and target. A later row replaces the earlier
 * one instead of stacking a unique tag per insert.
 */
export function pushCollapseTag(row: NotificationRow): string {
  const type = row.notification_type;
  const context = row.context;
  const actor = row.actor?.trim().toLowerCase() || '';
  let target = 'all';
  if (type === 'dm') {
    target =
      textField(context, 'threadId') ??
      textField(context, 'peerAccountId') ??
      textField(context, 'peer') ??
      (actor || 'dm');
  } else if (type === 'scarces_received') {
    target = actor || 'sender';
  } else if (
    type === 'scarces_sold' ||
    type === 'scarces_offer' ||
    type === 'royalty_paid'
  ) {
    target =
      textField(context, 'tokenId') ??
      textField(context, 'collectionId') ??
      textField(context, 'listingId') ??
      'scarce';
  } else if (
    type === 'standing_new' ||
    type === 'profile_supported' ||
    type === 'signal_profile'
  ) {
    target = 'profile';
  } else if (type === 'boost_post') {
    const postPath =
      textField(context, 'path') ?? textField(context, 'targetId');
    target =
      postCollapseTarget('repost', postPath ? { path: postPath } : context) ??
      'post';
  } else if (
    type === 'reply' ||
    type === 'quote' ||
    type === 'repost' ||
    type === 'mention' ||
    type === 'reaction'
  ) {
    target = postCollapseTarget(type, context) ?? (actor || 'post');
  } else if (
    type === 'dao_proposal' ||
    type === 'dao_proposal_resolved' ||
    type === 'dao_proposal_vote'
  ) {
    const dao = textField(context, 'daoAccountId') ?? 'dao';
    const proposal = numberField(context, 'proposalId');
    target = proposal != null ? `${dao}/${proposal}` : dao;
  } else if (type === 'group_invite' || type === 'group_proposal') {
    target = textField(context, 'groupId') ?? 'group';
  } else if (type === 'endorsement_new' || type === 'endorsement_supported') {
    target =
      textField(context, 'targetId') ??
      textField(context, 'topic') ??
      (actor || 'endorsement');
  } else if (type === 'profile_anniversary') {
    target =
      textField(context, 'accountId') ??
      (row.recipient?.trim().toLowerCase() || 'anniversary');
  } else if (type === 'season_claim_open') {
    target = textField(context, 'seasonId') ?? 'season';
  }
  return `onsocial:${type}:${target}`.slice(0, 180);
}

/** Verb plus the amount Activity shows, when this row has one. */
export function pushNotificationBody(
  type: string,
  context?: Record<string, unknown> | null
): string {
  const verb = pushNotificationVerb(type, context);
  const money =
    scarceNearLabel(type, context) ??
    (type === 'profile_supported' ||
    type === 'endorsement_supported' ||
    type === 'signal_profile' ||
    type === 'boost_post'
      ? landedSocialLabel(context)
      : null);
  return money ? `${verb} · ${money}` : verb;
}

const PUSH_ACTIONS: WebPushAction[] = [
  { action: 'open', title: 'Open' },
  { action: 'mark-read', title: 'Mark read' },
];

export function buildWebPushPayload(row: NotificationRow): WebPushPayload {
  const type = row.notification_type;
  const body = pushNotificationBody(type, row.context);
  const shared = {
    body,
    url: pushNotificationUrl(row),
    tag: pushCollapseTag(row),
    notificationId: row.id,
    renotify: type === 'dm',
    actions: PUSH_ACTIONS,
  };
  if (type === 'profile_anniversary') {
    return { title: 'OnSocial', ...shared };
  }
  if (type.startsWith('reward_') || type === 'season_claim_open') {
    return { title: 'Collect', ...shared };
  }
  if (type.startsWith('boost_') && type !== 'boost_post') {
    return { title: 'Boost', ...shared };
  }
  if (type === 'royalty_paid' && row.context?.buyback === true) {
    return { title: 'Scarces', ...shared };
  }
  const actor = row.actor?.trim() || 'Someone';
  return { title: actor, ...shared };
}

export async function upsertPushSubscription(
  ownerAccountId: string,
  input: PushSubscriptionInput
): Promise<PushSubscriptionRecord | PushError> {
  if (!isWebPushConfigured()) {
    return {
      code: 'NOT_CONFIGURED',
      message: 'Web Push is not configured on this gateway',
    };
  }
  const subscription = cleanSubscription(input);
  if (!subscription) return invalidSubscription();
  return store.upsert(normalizeAccountId(ownerAccountId), subscription);
}

function cleanSubscription(
  input: PushSubscriptionInput
): PushSubscriptionInput | null {
  const endpoint = input.endpoint.trim();
  const p256dh = input.p256dh.trim();
  const auth = input.auth.trim();
  if (
    !isPushServiceEndpoint(endpoint) ||
    !isValidKey(p256dh) ||
    !isValidKey(auth)
  ) {
    return null;
  }
  return { endpoint, p256dh, auth, userAgent: input.userAgent ?? null };
}

function invalidSubscription(): PushError {
  return {
    code: 'INVALID_SUBSCRIPTION',
    message: 'A push service endpoint, p256dh, and auth are required',
  };
}

/**
 * The browser replaced its subscription (`pushsubscriptionchange`). The
 * service worker has no session, so knowing the old endpoint is the proof.
 */
export async function rotatePushSubscription(
  oldEndpoint: string,
  input: PushSubscriptionInput
): Promise<true | PushError> {
  if (!isWebPushConfigured()) {
    return {
      code: 'NOT_CONFIGURED',
      message: 'Web Push is not configured on this gateway',
    };
  }
  const old = oldEndpoint.trim();
  const subscription = cleanSubscription(input);
  if (!subscription || !isPushServiceEndpoint(old)) {
    return invalidSubscription();
  }
  if (old === subscription.endpoint) return true;
  const rotated = await store.rotate(old, subscription);
  if (!rotated) {
    return { code: 'NOT_FOUND', message: 'Subscription not found' };
  }
  return true;
}

export async function removePushSubscription(
  ownerAccountId: string,
  endpoint: string
): Promise<true | PushError> {
  const removed = await store.remove(
    normalizeAccountId(ownerAccountId),
    endpoint.trim()
  );
  if (!removed) {
    return { code: 'NOT_FOUND', message: 'Subscription not found' };
  }
  return true;
}

export async function setPushEnabled(
  ownerAccountId: string,
  enabled: boolean
): Promise<number> {
  return store.setEnabled(normalizeAccountId(ownerAccountId), enabled);
}

export async function getPushStatus(
  ownerAccountId: string,
  endpoint?: string | null
): Promise<PushStatus> {
  const status = await store.status(
    normalizeAccountId(ownerAccountId),
    endpoint?.trim() || null
  );
  return { configured: isWebPushConfigured(), ...status };
}

const SELF_CONFIRMED_TYPES = new Set<string>(SELF_CONFIRMED_NOTIFICATION_TYPES);
const ACTIVITY_EXCLUDE_TYPE = ACTIVITY_EXCLUDE_TYPES.join(',');

/** Your own money taps. The toast already confirmed them on the device you used. */
export function shouldPushNotificationType(type: string): boolean {
  return !SELF_CONFIRMED_TYPES.has(type);
}

/** A DM reaches a dozing phone right away. Activity can wait for the next wake. */
export function pushUrgency(type: string): 'high' | 'normal' {
  return type === 'dm' ? 'high' : 'normal';
}

/** The app icon mirrors the Activity pip, which leaves DMs to Messages. */
async function activityBadgeCount(
  row: StoredNotificationRow
): Promise<number | null> {
  if (row.notification_type === 'dm') return null;
  try {
    return await getUnreadNotificationCount({
      ownerAccountId: row.owner_account_id,
      appId: row.app_id,
      recipient: row.recipient,
      excludeType: ACTIVITY_EXCLUDE_TYPE,
    });
  } catch (error) {
    logger.warn(
      { error, notificationId: row.id },
      'Web Push badge count failed'
    );
    return null;
  }
}

function pushUsesActorFace(row: NotificationRow): boolean {
  const type = row.notification_type;
  if (type === 'profile_anniversary') return false;
  if (type.startsWith('reward_') || type === 'season_claim_open') return false;
  if (type.startsWith('boost_') && type !== 'boost_post') return false;
  if (type === 'royalty_paid' && row.context?.buyback === true) return false;
  return Boolean(row.actor?.trim());
}

function pushPostRef(
  row: NotificationRow
): { author: string; postId: string } | null {
  const type = row.notification_type;
  const context = row.context;
  if (type === 'reaction') {
    return (
      parsePushPostPath(textField(context, 'reactionTargetPath')) ??
      parsePushReactionPath(textField(context, 'path'))
    );
  }
  if (
    type === 'reply' ||
    type === 'quote' ||
    type === 'repost' ||
    type === 'mention' ||
    type === 'boost_post'
  ) {
    return (
      parsePushPostPath(textField(context, 'parentPath')) ??
      parsePushPostPath(textField(context, 'refPath')) ??
      parsePushPostPath(textField(context, 'path')) ??
      parsePushPostPath(textField(context, 'targetId'))
    );
  }
  if (
    type === 'scarces_sold' ||
    type === 'royalty_paid' ||
    type === 'scarces_offer' ||
    type === 'scarces_received'
  ) {
    return (
      parsePushPostPath(textField(context, 'sourcePostPath')) ??
      parsePushPostPath(textField(context, 'postPath')) ??
      parsePushPostPath(textField(context, 'path'))
    );
  }
  return null;
}

async function lookupActorAvatar(actor: string): Promise<string | null> {
  if (!pool) return null;
  try {
    const result = await pool.query<{ avatar: string | null }>(
      `SELECT avatar FROM profile_search WHERE account_id = $1`,
      [actor]
    );
    return pushSafeHttpsUrl(result.rows[0]?.avatar ?? null);
  } catch (error) {
    logger.warn({ error, actor }, 'Web Push avatar lookup failed');
    return null;
  }
}

async function lookupPostImage(
  author: string,
  postId: string
): Promise<string | null> {
  if (!pool) return null;
  try {
    const result = await pool.query<{ value: string | null }>(
      `SELECT value FROM posts_current WHERE account_id = $1 AND post_id = $2`,
      [author, postId]
    );
    const mediaCid = extractPostMedia(result.rows[0]?.value ?? null).mediaCid;
    return pushSafeHttpsUrl(mediaCid ?? null);
  } catch (error) {
    logger.warn({ error, author, postId }, 'Web Push post image lookup failed');
    return null;
  }
}

async function lookupScarceImage(
  tokenId: string | null,
  collectionId: string | null
): Promise<string | null> {
  if (!pool) return null;
  try {
    if (tokenId) {
      const token = await pool.query<{ media: string | null }>(
        `SELECT media FROM scarces_tokens_current WHERE token_id = $1`,
        [tokenId]
      );
      const tokenImage = pushSafeHttpsUrl(token.rows[0]?.media ?? null);
      if (tokenImage) return tokenImage;
    }
    if (collectionId) {
      const collection = await pool.query<{ media: string | null }>(
        `SELECT media FROM scarces_collections_current WHERE collection_id = $1`,
        [collectionId]
      );
      return pushSafeHttpsUrl(collection.rows[0]?.media ?? null);
    }
  } catch (error) {
    logger.warn(
      { error, tokenId, collectionId },
      'Web Push scarce image lookup failed'
    );
  }
  return null;
}

async function loadPushVisuals(row: NotificationRow): Promise<{
  icon?: string;
  image?: string;
}> {
  const visuals: { icon?: string; image?: string } = {};
  if (pushUsesActorFace(row) && row.actor?.trim()) {
    const icon = await lookupActorAvatar(row.actor.trim().toLowerCase());
    if (icon) visuals.icon = icon;
  }
  const post = pushPostRef(row);
  if (post) {
    const image = await lookupPostImage(post.author, post.postId);
    if (image) visuals.image = image;
  }
  if (!visuals.image) {
    const type = row.notification_type;
    if (
      type === 'scarces_sold' ||
      type === 'royalty_paid' ||
      type === 'scarces_offer' ||
      type === 'scarces_received'
    ) {
      const image = await lookupScarceImage(
        textField(row.context, 'tokenId'),
        textField(row.context, 'collectionId')
      );
      if (image) visuals.image = image;
    }
  }
  return visuals;
}

async function loadNotification(
  notificationId: string
): Promise<StoredNotificationRow | null> {
  if (!pool) return null;
  const result = await pool.query<StoredNotificationRow>(
    `SELECT id, owner_account_id, app_id, recipient, actor, notification_type,
            context
     FROM notifications
     WHERE id = $1`,
    [notificationId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    ...row,
    context:
      row.context && typeof row.context === 'object'
        ? (row.context as Record<string, unknown>)
        : {},
  };
}

/**
 * Deliver OS push for one notification id. Safe to call fire-and-forget;
 * no-ops when VAPID is unset or the recipient has no enabled subscriptions.
 */
export async function deliverWebPushForNotificationId(
  notificationId: string
): Promise<void> {
  if (!ensureVapid()) return;

  const row = await loadNotification(notificationId);
  if (!row || !shouldPushNotificationType(row.notification_type)) return;

  const subscriptions = await store.listEnabled(
    normalizeAccountId(row.recipient)
  );
  if (subscriptions.length === 0) return;

  const badge = await activityBadgeCount(row);
  const visuals = await loadPushVisuals(row);
  const payload = JSON.stringify({
    ...buildWebPushPayload(row),
    ...visuals,
    ...(badge == null ? {} : { badge }),
  });
  const urgency = pushUrgency(row.notification_type);

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          payload,
          { TTL: 60 * 60 * 12, urgency }
        );
      } catch (error) {
        const statusCode =
          error &&
          typeof error === 'object' &&
          'statusCode' in error &&
          typeof (error as { statusCode?: unknown }).statusCode === 'number'
            ? (error as { statusCode: number }).statusCode
            : null;
        // Gone / unsubscribed — drop the endpoint.
        if (statusCode === 404 || statusCode === 410) {
          await store.removeByEndpoint(subscription.endpoint).catch(() => {});
          logger.info(
            { endpoint: subscription.endpoint.slice(0, 64) },
            'Removed stale Web Push subscription'
          );
          return;
        }
        logger.warn(
          { error, notificationId, recipient: row.recipient },
          'Web Push delivery failed'
        );
      }
    })
  );
}
