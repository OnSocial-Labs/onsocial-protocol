// ---------------------------------------------------------------------------
// Internal helpers shared across query domain modules.
// ---------------------------------------------------------------------------

/**
 * Thrown when the GraphQL endpoint returns errors and no `data` payload.
 * This typically indicates schema drift between the SDK's queries and the
 * deployed Hasura schema (e.g. a column added to a view that hasn't been
 * re-introspected). Letting it bubble prevents `res.data?.x ?? []` from
 * silently producing empty results.
 */
export class GraphQLValidationError extends Error {
  errors: Array<{ message: string; [key: string]: unknown }>;
  constructor(
    message: string,
    errors: Array<{ message: string; [key: string]: unknown }>
  ) {
    super(`GraphQL query failed: ${message}`);
    this.name = 'GraphQLValidationError';
    this.errors = errors;
  }
}

/** Row from `postsCurrent` / `postsFeed` view. */
export interface PostRow {
  accountId: string;
  postId: string;
  value: string;
  blockHeight: number;
  blockTimestamp: string | number;
  receiptId?: string;
  parentPath?: string;
  parentAuthor?: string;
  parentType?: string;
  refPath?: string;
  refAuthor?: string;
  refType?: string;
  channel?: string;
  kind?: string;
  audiences?: string;
  groupId?: string;
  isGroupContent?: boolean;
  /** Conversation root — equals this post when it is the thread head. */
  rootPath?: string;
  rootAuthor?: string;
  /** Present when row comes from `posts_feed` or client enrich. */
  authorName?: string | null;
  authorAvatar?: string | null;
  groupName?: string | null;
  /**
   * Soft amplify ranking heat from `posts_feed.amplify_heat`
   * (decaying; 0 when cold / unavailable).
   */
  amplifyHeat?: number | null;
  /**
   * Lifetime amplify (`boost_post`) count from `posts_feed.amplify_count`.
   * Absent until Hasura tracks the column — callers soft-fill then.
   */
  amplifyCount?: number | string | null;
  /**
   * Public counts and the quoted post, when `posts_feed` is serving the
   * paint columns. Absent until Hasura tracks them — callers keep the
   * second read in that case.
   */
  replyCount?: number | string | null;
  quoteCount?: number | string | null;
  repostCount?: number | string | null;
  reactionCount?: number | string | null;
  quotedPost?: PostRow | string | null;
  quotedRefPost?: PostRow | string | null;
  /** Present when client enrich hydrates quoted-author shells. */
  refAuthorName?: string | null;
  refAuthorAvatar?: string | null;
  /**
   * Delegated writer from `posts_current.actor_id`.
   * Absent until Hasura tracks the column — callers soft-fill then.
   */
  actorId?: string | null;
}

export const POST_ROW_FIELDS = `
  accountId postId value blockHeight blockTimestamp receiptId
  parentPath parentAuthor parentType refPath refAuthor refType channel kind audiences
  groupId isGroupContent actorId
`;

export const FEED_POST_ROW_FIELDS = `
  accountId postId value blockHeight blockTimestamp receiptId
  parentPath parentAuthor parentType refPath refAuthor refType channel kind audiences
  groupId isGroupContent rootPath rootAuthor
  authorName authorAvatar groupName amplifyHeat amplifyCount
  replyCount quoteCount repostCount reactionCount quotedPost quotedRefPost
`;

/** Paint columns stripped when Hasura has not tracked them yet. */
export const FEED_POST_ROW_PAINT_FIELDS =
  'replyCount quoteCount repostCount reactionCount quotedPost quotedRefPost';

export function stripFeedPaintFields(query: string): string {
  return query.replace(FEED_POST_ROW_PAINT_FIELDS, '');
}

/** Amplify count column — own soft-fallback so paint counts stay when only this lags. */
export function stripFeedAmplifyCountField(query: string): string {
  return query.replace(/\s*amplifyCount\s*/g, ' ');
}

/** `posts_current.actorId` — own soft-fallback until Hasura tracks the column. */
export function stripPostActorIdField(query: string): string {
  return query.replace(/\s*actorId\s*/g, ' ');
}

export function isActorIdUnavailableError(err: unknown): boolean {
  if (!(err instanceof GraphQLValidationError)) return false;
  const hay =
    `${err.message} ${err.errors.map((e) => e.message ?? '').join(' ')}`.toLowerCase();
  return hay.includes('actorid') || hay.includes('actor_id');
}

/**
 * Downgrade window after a schema miss before retrying the full query.
 * Keeps one transient Hasura metadata gap from degrading a long-lived
 * client (or SSR process) forever.
 */
const SCHEMA_FALLBACK_TTL_MS = 5 * 60 * 1000;

/** Per-client "schema feature missing" latch with expiry. */
export class SchemaFallback {
  private until = 0;

  get active(): boolean {
    return Date.now() < this.until;
  }

  trip(): void {
    this.until = Date.now() + SCHEMA_FALLBACK_TTL_MS;
  }

  clear(): void {
    this.until = 0;
  }
}

export async function graphqlWithPostActorIdFallback<T>(
  graphql: (req: {
    query: string;
    variables?: Record<string, unknown>;
  }) => Promise<T>,
  req: { query: string; variables?: Record<string, unknown> },
  fallback: SchemaFallback
): Promise<T> {
  const query = fallback.active ? stripPostActorIdField(req.query) : req.query;
  try {
    const res = await graphql({ ...req, query });
    if (query.includes('actorId')) fallback.clear();
    return res;
  } catch (err) {
    if (query.includes('actorId') && isActorIdUnavailableError(err)) {
      fallback.trip();
      return graphql({
        ...req,
        query: stripPostActorIdField(req.query),
      });
    }
    throw err;
  }
}

/** Home / list feed ranking. `hot` needs `posts_feed.amplify_heat`. */
export type FeedSort = 'recent' | 'hot';

/** Profile feed section filter for `feed.recent`. */
export type FeedSection = 'posts' | 'replies' | 'reposts';

export function feedOrderByClause(sort: FeedSort = 'recent'): string {
  return sort === 'hot'
    ? '[{amplifyHeat: DESC}, {blockHeight: DESC}, {contentPath: DESC}]'
    : '[{blockHeight: DESC}, {contentPath: DESC}]';
}

/**
 * GraphQL `_and` fragment for a descending (height, contentPath) keyset.
 * Callers still declare `$beforeBlockHeight` / `$beforePostKey`.
 */
export function chronoContentPathKeysetAnd(): string {
  return `{_or: [
    {blockHeight: {_lt: $beforeBlockHeight}},
    {_and: [
      {blockHeight: {_eq: $beforeBlockHeight}},
      {contentPath: {_lt: $beforePostKey}}
    ]}
  ]}`;
}

/**
 * GraphQL `_and` fragment for descending (heat, height, contentPath) keyset.
 * Callers declare `$beforeHeat` / `$beforeBlockHeight` / `$beforePostKey`.
 */
export function hotContentPathKeysetAnd(): string {
  return `{_or: [
    {heat: {_lt: $beforeHeat}},
    {_and: [
      {heat: {_eq: $beforeHeat}},
      {blockHeight: {_lt: $beforeBlockHeight}}
    ]},
    {_and: [
      {heat: {_eq: $beforeHeat}},
      {blockHeight: {_eq: $beforeBlockHeight}},
      {contentPath: {_lt: $beforePostKey}}
    ]}
  ]}`;
}

/**
 * GraphQL `_and` fragment for guild `postsCurrent` (no contentPath column) —
 * (height, accountId, groupId, postId) matches group content-path order.
 */
export function chronoGroupRowKeysetAnd(): string {
  return `{_or: [
    {blockHeight: {_lt: $beforeBlockHeight}},
    {_and: [
      {blockHeight: {_eq: $beforeBlockHeight}},
      {accountId: {_lt: $beforeAccountId}}
    ]},
    {_and: [
      {blockHeight: {_eq: $beforeBlockHeight}},
      {accountId: {_eq: $beforeAccountId}},
      {groupId: {_lt: $beforeGroupId}}
    ]},
    {_and: [
      {blockHeight: {_eq: $beforeBlockHeight}},
      {accountId: {_eq: $beforeAccountId}},
      {groupId: {_eq: $beforeGroupId}},
      {postId: {_lt: $beforePostId}}
    ]}
  ]}`;
}

/** Parse `{account}/groups/{group}/content/post/{postId}` for guild keysets. */
export function parseGroupPostContentPath(path: string): {
  accountId: string;
  groupId: string;
  postId: string;
} | null {
  const match = path
    .trim()
    .match(/^([^/]+)\/groups\/([^/]+)\/content\/post\/([^/]+)$/);
  if (!match) return null;
  return {
    accountId: match[1]!,
    groupId: match[2]!,
    postId: match[3]!,
  };
}

export function accountFromContentPath(path: string): string {
  const [accountId] = path.split('/', 1);
  if (!accountId) {
    throw new Error(`invalid content path: ${path}`);
  }
  return accountId;
}

import type { GroupPostRef } from '../types.js';

export function groupPostPathValue(pathOrRef: string | GroupPostRef): string {
  if (typeof pathOrRef === 'string') return pathOrRef;
  return `${pathOrRef.author}/groups/${pathOrRef.groupId}/content/post/${pathOrRef.postId}`;
}

export function audienceLikeValue(audience: string): string {
  return `%|${audience}|%`;
}

/** Exclusive keyset upper bound — drop non-positive / non-finite. */
export function normalizeBeforeBlockHeight(
  value: number | string | undefined | null
): number | undefined {
  if (value == null || value === '') return undefined;
  const height = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(height) || height <= 0) return undefined;
  if (typeof value === 'string' && String(height) !== value.trim()) {
    return undefined;
  }
  return height;
}

/** Chrono / Hot tie-break — group-aware content path (matches SQL `content_path`). */
export function postContentPath(row: PostRow): string {
  if (row.groupId) {
    return `${row.accountId}/groups/${row.groupId}/content/post/${row.postId}`;
  }
  return `${row.accountId}/post/${row.postId}`;
}

/** Trimmed content-path cursor leg — empty / whitespace → undefined. */
export function normalizeBeforePostKey(
  value: string | undefined
): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Hot keyset heat leg — drop non-finite. Float8 may arrive as a string. */
export function normalizeBeforeHeat(
  value: number | string | undefined | null
): number | undefined {
  if (value == null || value === '') return undefined;
  const heat = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(heat)) return undefined;
  return heat;
}

/**
 * Chrono keyset needs height + content path together. Incomplete pairs are
 * rejected so callers cannot silently fall back to height-only skip.
 */
export function requireChronoKeyset(opts: {
  beforeBlockHeight?: number;
  beforePostKey?: string;
}):
  | { ok: true; before: number; beforePostKey: string }
  | { ok: true; before?: undefined; beforePostKey?: undefined }
  | { ok: false; message: string } {
  const before = normalizeBeforeBlockHeight(opts.beforeBlockHeight);
  const beforePostKey = normalizeBeforePostKey(opts.beforePostKey);
  if (before === undefined && beforePostKey === undefined) {
    return { ok: true };
  }
  if (before === undefined || beforePostKey === undefined) {
    return {
      ok: false,
      message:
        'chrono keyset requires beforeBlockHeight and beforePostKey together',
    };
  }
  return { ok: true, before, beforePostKey };
}

/**
 * Hot keyset needs heat + height + content path. Missing heat used to coalesce
 * to +Infinity in SQL and replay page 1 — reject incomplete triples here.
 */
export function requireHotKeyset(opts: {
  beforeBlockHeight?: number;
  beforeHeat?: number;
  beforePostKey?: string;
}):
  | {
      ok: true;
      before: number;
      beforeHeat: number;
      beforePostKey: string;
    }
  | {
      ok: true;
      before?: undefined;
      beforeHeat?: undefined;
      beforePostKey?: undefined;
    }
  | { ok: false; message: string } {
  const before = normalizeBeforeBlockHeight(opts.beforeBlockHeight);
  const beforeHeat = normalizeBeforeHeat(opts.beforeHeat);
  const beforePostKey = normalizeBeforePostKey(opts.beforePostKey);
  const any =
    before !== undefined ||
    beforeHeat !== undefined ||
    beforePostKey !== undefined;
  if (!any) return { ok: true };
  if (
    before === undefined ||
    beforeHeat === undefined ||
    beforePostKey === undefined
  ) {
    return {
      ok: false,
      message:
        'hot keyset requires beforeBlockHeight, beforeHeat, and beforePostKey together',
    };
  }
  return { ok: true, before, beforeHeat, beforePostKey };
}

/**
 * Pulse card keyset — hot: heat+height+key; recent: height+key.
 */
export function requirePulseKeyset(opts: {
  sort?: FeedSort;
  beforeEventHeight?: number;
  beforeEventHeat?: number;
  beforeEventKey?: string;
}):
  | {
      ok: true;
      beforeEventHeight: number;
      beforeEventHeat?: number;
      beforeEventKey: string;
    }
  | {
      ok: true;
      beforeEventHeight?: undefined;
      beforeEventHeat?: undefined;
      beforeEventKey?: undefined;
    }
  | { ok: false; message: string } {
  const beforeEventHeight = normalizeBeforeBlockHeight(opts.beforeEventHeight);
  const beforeEventHeat = normalizeBeforeHeat(opts.beforeEventHeat);
  const beforeEventKey = normalizeBeforePostKey(opts.beforeEventKey);
  const hot = (opts.sort ?? 'recent') === 'hot';
  const any =
    beforeEventHeight !== undefined ||
    beforeEventHeat !== undefined ||
    beforeEventKey !== undefined;
  if (!any) return { ok: true };
  if (beforeEventHeight === undefined || beforeEventKey === undefined) {
    return {
      ok: false,
      message:
        'pulse keyset requires beforeEventHeight and beforeEventKey together',
    };
  }
  if (hot && beforeEventHeat === undefined) {
    return {
      ok: false,
      message: 'pulse hot keyset also requires beforeEventHeat',
    };
  }
  return {
    ok: true,
    beforeEventHeight,
    ...(hot ? { beforeEventHeat } : {}),
    beforeEventKey,
  };
}

/**
 * Descending chrono page cursor — height + content path (matches `feed_recent`
 * ROW). Full pages return the composite keyset only. Incomplete edges end the
 * walk — never mint soft-deprecated `nextOffset`.
 */
export function chronoDescPage(
  items: PostRow[],
  limit: number,
  opts: {
    usedKeyset: boolean;
    /** Stub/raw count when hydrate can drop rows (topic indexes). */
    edgeCount?: number;
    edgeHeight?: number;
    /** Override tip row when edgeHeight is supplied without the row. */
    edgeRow?: PostRow;
    /** Prefer over `postContentPath(edgeRow)` when the stub already has path. */
    edgeKey?: string;
  }
): {
  items: PostRow[];
  nextBeforeBlockHeight?: number;
  nextBeforeEventKey?: string;
} {
  const edgeCount = opts.edgeCount ?? items.length;
  if (edgeCount < limit) return { items };
  const edgeRow = opts.edgeRow ?? items[items.length - 1];
  const edgeHeight =
    opts.edgeHeight ??
    (edgeRow ? normalizeBeforeBlockHeight(edgeRow.blockHeight) : undefined);
  const nextBefore =
    typeof edgeHeight === 'number' && Number.isFinite(edgeHeight)
      ? edgeHeight
      : undefined;
  const nextKey =
    opts.edgeKey ?? (edgeRow ? postContentPath(edgeRow) : undefined);
  if (nextBefore !== undefined && nextKey) {
    return {
      items,
      nextBeforeBlockHeight: nextBefore,
      nextBeforeEventKey: nextKey,
    };
  }
  return { items };
}
