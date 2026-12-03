// ---------------------------------------------------------------------------
// Thread queries — replies and quotes for a post (by id or by full path).
// Accessed as `os.query.threads.<method>()`.
// ---------------------------------------------------------------------------

import { hasuraIntegerString } from './hasura-numeric.js';
import type { QueryModule } from './index.js';
import type { Paginated, PostRow } from './types.js';
import {
  accountFromContentPath,
  GraphQLValidationError,
  postContentPath,
} from './_shared.js';

export { postContentPath } from './_shared.js';

function reposterTimestampCursor(
  value: string | number | undefined
): string | number | undefined {
  if (typeof value === 'string') {
    const digits = hasuraIntegerString(value);
    return digits != null && digits !== '0' ? value : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return undefined;
}

const DEFAULT_THREAD_LIMIT = 100;
const DEFAULT_THREAD_TREE_DEPTH = 4;
const DEFAULT_THREAD_TREE_MAX_NODES = 500;
const DEFAULT_THREAD_TREE_PAGE_SIZE = 100;
const MAX_THREAD_TREE_DEPTH = 12;
const MAX_THREAD_TREE_PAGE_SIZE = 250;

/** Hasura tracks `text[]` as `_text`. Quote each path so it stays one element. */
function hasuraTextArray(values: readonly string[]): string {
  return `{${values
    .map((value) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
    .join(',')}}`;
}

interface ReplyRow {
  replyAuthor: string;
  replyId: string;
  value: string;
  blockHeight: number;
  blockTimestamp: string | number;
  groupId?: string;
  parentAuthor: string;
  parentPath: string;
  parentType?: string;
}

function mapReply(r: ReplyRow): PostRow {
  return {
    accountId: r.replyAuthor,
    postId: r.replyId,
    value: r.value,
    blockHeight: r.blockHeight,
    blockTimestamp: r.blockTimestamp,
    parentAuthor: r.parentAuthor,
    parentPath: r.parentPath,
    parentType: r.parentType,
    groupId: r.groupId,
  };
}

interface QuoteRow {
  quoteAuthor: string;
  quoteId: string;
  value: string;
  blockHeight: number;
  blockTimestamp: string | number;
  groupId?: string;
  refAuthor: string;
  refPath: string;
  refType?: string;
}

function mapQuote(q: QuoteRow): PostRow {
  return {
    accountId: q.quoteAuthor,
    postId: q.quoteId,
    value: q.value,
    blockHeight: q.blockHeight,
    blockTimestamp: q.blockTimestamp,
    refAuthor: q.refAuthor,
    refPath: q.refPath,
    refType: q.refType,
    groupId: q.groupId,
  };
}

export type ThreadEdge = 'reply' | 'quote';

/** One repost of a post — who and when (repost shells carry no value). */
export interface ReposterRow {
  accountId: string;
  repostId: string;
  groupId?: string | null;
  blockTimestamp: string | number;
}

export interface ThreadNode {
  /** The reply or quote post represented by this node. */
  post: PostRow;
  /** Full indexed content path for this post. */
  path: string;
  /** Relationship from the parent node/root to this node. */
  edge: ThreadEdge;
  /** 1 for direct children of the root, 2+ for nested descendants. */
  depth: number;
  /** Replies directly attached to this post. */
  replies: ThreadNode[];
  /** Quotes directly attached to this post. */
  quotes: ThreadNode[];
}

export interface ThreadTree {
  /** Full indexed path used as the tree root. */
  rootPath: string;
  /** Direct reply branches. */
  replies: ThreadNode[];
  /** Direct quote branches. */
  quotes: ThreadNode[];
  /** Depth-first descendant list, excluding the root post itself. */
  flat: ThreadNode[];
  /** True when `maxNodes` stopped expansion before all fetched branches were traversed. */
  truncated: boolean;
}

export interface ThreadTreeOptions {
  /** Maximum descendant depth. `1` returns direct replies/quotes only. Defaults to 4. */
  depth?: number;
  /** Maximum replies to fetch per parent. Defaults to 100. */
  replyLimit?: number;
  /** Maximum quotes to fetch per parent. Defaults to 100. */
  quoteLimit?: number;
  /** GraphQL page size used while walking long sibling lists. Defaults to 100. */
  pageSize?: number;
  /** Total reply/quote nodes to return before stopping expansion. Defaults to 500. */
  maxNodes?: number;
  /** Include quote branches while walking the tree. Defaults to true. */
  includeQuotes?: boolean;
}

interface ResolvedThreadTreeOptions {
  depth: number;
  replyLimit: number;
  quoteLimit: number;
  pageSize: number;
  maxNodes: number;
  includeQuotes: boolean;
}

interface TreeState {
  visited: Set<string>;
  count: number;
  truncated: boolean;
}

function positiveInt(
  value: number | undefined,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER
): number {
  if (value == null || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.floor(value), max);
}

function nonNegativeInt(value: number | undefined, fallback: number): number {
  if (value == null || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

function resolveTreeOptions(
  opts: ThreadTreeOptions
): ResolvedThreadTreeOptions {
  return {
    depth: Math.min(
      nonNegativeInt(opts.depth, DEFAULT_THREAD_TREE_DEPTH),
      MAX_THREAD_TREE_DEPTH
    ),
    replyLimit: positiveInt(opts.replyLimit, DEFAULT_THREAD_LIMIT),
    quoteLimit: positiveInt(opts.quoteLimit, DEFAULT_THREAD_LIMIT),
    pageSize: positiveInt(
      opts.pageSize,
      DEFAULT_THREAD_TREE_PAGE_SIZE,
      MAX_THREAD_TREE_PAGE_SIZE
    ),
    maxNodes: positiveInt(opts.maxNodes, DEFAULT_THREAD_TREE_MAX_NODES),
    includeQuotes: opts.includeQuotes ?? true,
  };
}

export interface ThreadCounts {
  replyCount: number;
  quoteCount: number;
  repostCount: number;
}

export interface ViewerRepostRow {
  refPath: string;
  repostId: string;
  groupId?: string;
}

function flattenThreadNodes(nodes: ThreadNode[]): ThreadNode[] {
  return nodes.flatMap((node) => [
    node,
    ...flattenThreadNodes(node.replies),
    ...flattenThreadNodes(node.quotes),
  ]);
}

export class ThreadsQuery {
  constructor(private _q: QueryModule) {}

  /**
   * Replies to a post.
   *
   * ```ts
   * const replies = await os.query.threads.replies('alice.near', 'my-post-id');
   * ```
   */
  async replies(
    parentAuthor: string,
    postId: string,
    opts: {
      limit?: number;
      offset?: number;
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
    } = {}
  ): Promise<PostRow[]> {
    const parentPath = `${parentAuthor}/post/${postId}`;
    return (await this._repliesPageByPath(parentPath, opts)).items;
  }

  private async _repliesPageByPath(
    parentPath: string,
    opts: {
      limit?: number;
      offset?: number;
      /** Exclusive lower bound — require account + post for same-height siblings. */
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
    } = {}
  ): Promise<Paginated<PostRow>> {
    const limit = positiveInt(opts.limit, DEFAULT_THREAD_LIMIT);
    const after =
      opts.afterBlockHeight != null &&
      Number.isFinite(opts.afterBlockHeight) &&
      opts.afterBlockHeight >= 0
        ? opts.afterBlockHeight
        : undefined;
    const afterAccount = opts.afterAccountId?.trim() || undefined;
    const afterPost = opts.afterPostId?.trim() || undefined;
    if (after !== undefined && (!afterAccount || !afterPost)) {
      throw new Error(
        'reply keyset requires afterBlockHeight, afterAccountId, and afterPostId'
      );
    }
    const useKeyset = after !== undefined && Boolean(afterAccount && afterPost);
    const offset = useKeyset ? 0 : nonNegativeInt(opts.offset, 0);
    const where = useKeyset
      ? `{parentAuthor: {_eq: $parentAuthor}, parentPath: {_eq: $parentPath}, _or: [
          {blockHeight: {_gt: $afterBlockHeight}},
          {_and: [
            {blockHeight: {_eq: $afterBlockHeight}},
            {replyAuthor: {_gt: $afterAccountId}}
          ]},
          {_and: [
            {blockHeight: {_eq: $afterBlockHeight}},
            {replyAuthor: {_eq: $afterAccountId}},
            {replyId: {_gt: $afterPostId}}
          ]}
        ]}`
      : `{parentAuthor: {_eq: $parentAuthor}, parentPath: {_eq: $parentPath}}`;
    const params = useKeyset
      ? `$parentAuthor: String!, $parentPath: String!, $limit: Int!, $afterBlockHeight: bigint!, $afterAccountId: String!, $afterPostId: String!`
      : `$parentAuthor: String!, $parentPath: String!, $limit: Int!, $offset: Int!`;
    const paging = useKeyset ? '' : 'offset: $offset,';
    const variables: Record<string, unknown> = {
      parentAuthor: accountFromContentPath(parentPath),
      parentPath,
      limit,
    };
    if (useKeyset) {
      variables.afterBlockHeight = after;
      variables.afterAccountId = afterAccount;
      variables.afterPostId = afterPost;
    } else variables.offset = offset;

    const res = await this._q.graphql<{ threadReplies: ReplyRow[] }>({
      query: `query RepliesByPath(${params}) {
        threadReplies(
          where: ${where},
          limit: $limit,
          ${paging}
          orderBy: [{blockHeight: ASC}, {replyAuthor: ASC}, {replyId: ASC}]
        ) {
          replyAuthor replyId value blockHeight blockTimestamp groupId
          parentAuthor parentPath parentType
        }
      }`,
      variables,
    });
    const items = (res.data?.threadReplies ?? []).map(mapReply);
    if (items.length < limit) {
      return { items };
    }
    const edge = items[items.length - 1];
    const lastHeight = edge?.blockHeight;
    if (useKeyset) {
      return {
        items,
        nextAfterBlockHeight:
          typeof lastHeight === 'number' ? lastHeight : undefined,
      };
    }
    return {
      items,
      nextOffset: offset + limit,
      nextAfterBlockHeight:
        typeof lastHeight === 'number' ? lastHeight : undefined,
    };
  }

  /**
   * Replies to a post by its full indexed content path.
   *
   * Prefer `afterBlockHeight` (keyset) for load-more under live inserts;
   * `offset` remains for first-page / legacy callers.
   *
   * ```ts
   * const replies = await os.query.threads.repliesByPath(
   *   'alice.near/groups/dao/content/post/123'
   * );
   * ```
   */
  async repliesByPath(
    parentPath: string,
    opts: {
      limit?: number;
      offset?: number;
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
    } = {}
  ): Promise<PostRow[]> {
    return (await this._repliesPageByPath(parentPath, opts)).items;
  }

  /**
   * The one reply the thread page shows under each direct reply.
   * One indexer call for the whole page. An untracked function returns [].
   */
  async visibleReplies(parentPaths: readonly string[]): Promise<PostRow[]> {
    const paths = [
      ...new Set(parentPaths.map((path) => path.trim()).filter(Boolean)),
    ].slice(0, 12);
    if (paths.length === 0) return [];
    try {
      const res = await this._q.graphql<{
        threadVisibleReplies?: ReplyRow[];
      }>({
        query: `query ThreadVisibleReplies($paths: _text) {
          threadVisibleReplies(args: { paths: $paths }) {
            replyAuthor replyId value blockHeight blockTimestamp groupId
            parentAuthor parentPath parentType
          }
        }`,
        variables: { paths: hasuraTextArray(paths) },
      });
      return (res.data?.threadVisibleReplies ?? []).map(mapReply);
    } catch (err) {
      if (
        err instanceof GraphQLValidationError &&
        /threadVisibleReplies/i.test(err.message)
      ) {
        return [];
      }
      throw err;
    }
  }

  /**
   * Quotes of a post.
   *
   * ```ts
   * const quotes = await os.query.threads.quotes('alice.near', 'my-post-id');
   * ```
   */
  async quotes(
    refAuthor: string,
    postId: string,
    opts: {
      limit?: number;
      offset?: number;
      order?: 'asc' | 'desc';
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
      beforeBlockHeight?: number;
      beforeAccountId?: string;
      beforePostId?: string;
    } = {}
  ): Promise<PostRow[]> {
    const refPath = `${refAuthor}/post/${postId}`;
    return (await this._quotesPageByPath(refPath, opts)).items;
  }

  private async _quotesPageByPath(
    refPath: string,
    opts: {
      limit?: number;
      offset?: number;
      order?: 'asc' | 'desc';
      /** Exclusive lower bound for ascending pages. */
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
      /** Exclusive upper bound for descending pages. */
      beforeBlockHeight?: number;
      beforeAccountId?: string;
      beforePostId?: string;
    } = {}
  ): Promise<Paginated<PostRow>> {
    const desc = opts.order === 'desc';
    const orderDir = desc ? 'DESC' : 'ASC';
    const orderBy = `[{blockHeight: ${orderDir}}, {quoteAuthor: ${orderDir}}, {quoteId: ${orderDir}}]`;
    const limit = positiveInt(opts.limit, DEFAULT_THREAD_LIMIT);
    const after =
      !desc &&
      opts.afterBlockHeight != null &&
      Number.isFinite(opts.afterBlockHeight) &&
      opts.afterBlockHeight >= 0
        ? opts.afterBlockHeight
        : undefined;
    const before =
      desc &&
      opts.beforeBlockHeight != null &&
      Number.isFinite(opts.beforeBlockHeight) &&
      opts.beforeBlockHeight > 0
        ? opts.beforeBlockHeight
        : undefined;
    const afterAccount = opts.afterAccountId?.trim() || undefined;
    const afterPost = opts.afterPostId?.trim() || undefined;
    const beforeAccount = opts.beforeAccountId?.trim() || undefined;
    const beforePost = opts.beforePostId?.trim() || undefined;
    if (after !== undefined && (!afterAccount || !afterPost)) {
      throw new Error(
        'quote keyset requires afterBlockHeight, afterAccountId, and afterPostId'
      );
    }
    if (before !== undefined && (!beforeAccount || !beforePost)) {
      throw new Error(
        'quote keyset requires beforeBlockHeight, beforeAccountId, and beforePostId'
      );
    }
    const useKeyset =
      (after !== undefined && Boolean(afterAccount && afterPost)) ||
      (before !== undefined && Boolean(beforeAccount && beforePost));
    const offset = useKeyset ? 0 : nonNegativeInt(opts.offset, 0);
    const heightFilter =
      after !== undefined
        ? `, _or: [
          {blockHeight: {_gt: $afterBlockHeight}},
          {_and: [
            {blockHeight: {_eq: $afterBlockHeight}},
            {quoteAuthor: {_gt: $afterAccountId}}
          ]},
          {_and: [
            {blockHeight: {_eq: $afterBlockHeight}},
            {quoteAuthor: {_eq: $afterAccountId}},
            {quoteId: {_gt: $afterPostId}}
          ]}
        ]`
        : before !== undefined
          ? `, _or: [
          {blockHeight: {_lt: $beforeBlockHeight}},
          {_and: [
            {blockHeight: {_eq: $beforeBlockHeight}},
            {quoteAuthor: {_lt: $beforeAccountId}}
          ]},
          {_and: [
            {blockHeight: {_eq: $beforeBlockHeight}},
            {quoteAuthor: {_eq: $beforeAccountId}},
            {quoteId: {_lt: $beforePostId}}
          ]}
        ]`
          : '';
    const params = [
      '$refAuthor: String!',
      '$refPath: String!',
      '$limit: Int!',
      ...(after !== undefined
        ? [
            '$afterBlockHeight: bigint!',
            '$afterAccountId: String!',
            '$afterPostId: String!',
          ]
        : []),
      ...(before !== undefined
        ? [
            '$beforeBlockHeight: bigint!',
            '$beforeAccountId: String!',
            '$beforePostId: String!',
          ]
        : []),
      ...(useKeyset ? [] : ['$offset: Int!']),
    ].join(', ');
    const paging = useKeyset ? '' : 'offset: $offset,';
    const variables: Record<string, unknown> = {
      refAuthor: accountFromContentPath(refPath),
      refPath,
      limit,
    };
    if (after !== undefined) {
      variables.afterBlockHeight = after;
      variables.afterAccountId = afterAccount;
      variables.afterPostId = afterPost;
    } else if (before !== undefined) {
      variables.beforeBlockHeight = before;
      variables.beforeAccountId = beforeAccount;
      variables.beforePostId = beforePost;
    } else variables.offset = offset;

    const res = await this._q.graphql<{ quotes: QuoteRow[] }>({
      query: `query QuotesByPath(${params}) {
        quotes(
          where: {refAuthor: {_eq: $refAuthor}, refPath: {_eq: $refPath}${heightFilter}},
          limit: $limit,
          ${paging}
          orderBy: ${orderBy}
        ) {
          quoteAuthor quoteId value blockHeight blockTimestamp groupId
          refAuthor refPath refType
        }
      }`,
      variables,
    });
    const items = (res.data?.quotes ?? []).map(mapQuote);
    if (items.length < limit) return { items };
    const edgeHeight = items[items.length - 1]?.blockHeight;
    if (useKeyset) {
      // Desc pages key off the composite cursor from the last item at the app.
      if (desc || typeof edgeHeight !== 'number') return { items };
      return { items, nextAfterBlockHeight: edgeHeight };
    }
    return {
      items,
      nextOffset: offset + limit,
      nextAfterBlockHeight:
        typeof edgeHeight === 'number' ? edgeHeight : undefined,
    };
  }

  /**
   * Quotes of a post by its full indexed content path.
   *
   * Descending load-more: `beforeBlockHeight`. Ascending: `afterBlockHeight`.
   *
   * ```ts
   * const quotes = await os.query.threads.quotesByPath(
   *   'alice.near/groups/dao/content/post/123'
   * );
   * ```
   */
  async quotesByPath(
    refPath: string,
    opts: {
      limit?: number;
      offset?: number;
      order?: 'asc' | 'desc';
      afterBlockHeight?: number;
      afterAccountId?: string;
      afterPostId?: string;
      beforeBlockHeight?: number;
      beforeAccountId?: string;
      beforePostId?: string;
    } = {}
  ): Promise<PostRow[]> {
    return (await this._quotesPageByPath(refPath, opts)).items;
  }

  /**
   * Accounts that reposted a post, newest first (repost shells, no value).
   *
   * Prefer `beforeBlockTimestamp` for load-more under live inserts.
   *
   * ```ts
   * const reposters = await os.query.threads.repostersByPath('alice.near/post/1');
   * ```
   */
  async repostersByPath(
    refPath: string,
    opts: {
      limit?: number;
      offset?: number;
      beforeBlockTimestamp?: string | number;
    } = {}
  ): Promise<ReposterRow[]> {
    const limit = positiveInt(opts.limit, DEFAULT_THREAD_LIMIT);
    const before = reposterTimestampCursor(opts.beforeBlockTimestamp);
    const useKeyset = before !== undefined;
    const offset = useKeyset ? 0 : nonNegativeInt(opts.offset, 0);
    const where = useKeyset
      ? `{refPath: {_eq: $refPath}, blockTimestamp: {_lt: $beforeBlockTimestamp}}`
      : `{refPath: {_eq: $refPath}}`;
    const params = useKeyset
      ? `$refPath: String!, $limit: Int!, $beforeBlockTimestamp: bigint!`
      : `$refPath: String!, $limit: Int!, $offset: Int!`;
    const paging = useKeyset ? '' : 'offset: $offset,';
    const variables: Record<string, unknown> = { refPath, limit };
    if (useKeyset) variables.beforeBlockTimestamp = before;
    else variables.offset = offset;

    const res = await this._q.graphql<{
      reposts: Array<{
        repostAuthor: string;
        repostId: string;
        groupId?: string | null;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query RepostersByPath(${params}) {
        reposts(
          where: ${where},
          limit: $limit,
          ${paging}
          orderBy: [{blockTimestamp: DESC}]
        ) {
          repostAuthor repostId groupId blockTimestamp
        }
      }`,
      variables,
    });
    return (res.data?.reposts ?? []).map((row) => ({
      accountId: row.repostAuthor,
      repostId: row.repostId,
      groupId: row.groupId ?? null,
      blockTimestamp: row.blockTimestamp,
    }));
  }

  /**
   * Batched reply/quote counts for a set of indexed content paths.
   * One flat GraphQL round-trip against the `thread_reply_counts` and
   * `quote_counts` views — no aggregate fields, so it stays within
   * free-tier query complexity limits.
   *
   * ```ts
   * const counts = await os.query.threads.countsByPaths([
   *   'alice.near/groups/dao/content/post/1',
   *   'bob.near/post/2',
   * ]);
   * // counts['bob.near/post/2'] → { replyCount: 3, quoteCount: 1 }
   * ```
   */
  async countsByPaths(paths: string[]): Promise<Record<string, ThreadCounts>> {
    const uniquePaths = [...new Set(paths.filter(Boolean))];
    if (uniquePaths.length === 0) return {};

    const res = await this._q.graphql<{
      threadReplyCounts: Array<{ parentPath: string; replyCount: number }>;
      quoteCounts: Array<{ refPath: string; quoteCount: number }>;
      repostCounts: Array<{ refPath: string; repostCount: number }>;
    }>({
      query: `query ThreadCountsByPaths($paths: [String!]) {
        threadReplyCounts(where: {parentPath: {_in: $paths}}) {
          parentPath replyCount
        }
        quoteCounts(where: {refPath: {_in: $paths}}) {
          refPath quoteCount
        }
        repostCounts(where: {refPath: {_in: $paths}}) {
          refPath repostCount
        }
      }`,
      variables: { paths: uniquePaths },
    });

    const out: Record<string, ThreadCounts> = {};
    for (const path of uniquePaths) {
      out[path] = { replyCount: 0, quoteCount: 0, repostCount: 0 };
    }
    for (const row of res.data?.threadReplyCounts ?? []) {
      const entry = out[row.parentPath];
      if (entry) entry.replyCount = row.replyCount;
    }
    for (const row of res.data?.quoteCounts ?? []) {
      const entry = out[row.refPath];
      if (entry) entry.quoteCount = row.quoteCount;
    }
    for (const row of res.data?.repostCounts ?? []) {
      const entry = out[row.refPath];
      if (entry) entry.repostCount = row.repostCount;
    }
    return out;
  }

  /**
   * Viewer's current reposts of the given content paths (newest first).
   * One row per path — extra shares of the same original are dropped.
   */
  async viewerReposts(
    accountId: string,
    paths: string[]
  ): Promise<ViewerRepostRow[]> {
    const unique = [
      ...new Set(paths.map((path) => path.trim()).filter(Boolean)),
    ];
    if (!accountId.trim() || unique.length === 0) return [];

    const res = await this._q.graphql<{
      reposts: Array<{
        refPath: string;
        repostId: string;
        groupId?: string | null;
      }>;
    }>({
      query: `query ViewerReposts($id: String!, $paths: [String!]!, $limit: Int!) {
        reposts(
          where: {repostAuthor: {_eq: $id}, refPath: {_in: $paths}},
          limit: $limit,
          orderBy: [{blockTimestamp: DESC}]
        ) {
          refPath repostId groupId
        }
      }`,
      variables: {
        id: accountId,
        paths: unique,
        limit: unique.length * 4,
      },
    });

    const seen = new Set<string>();
    const out: ViewerRepostRow[] = [];
    for (const row of res.data?.reposts ?? []) {
      if (!row.refPath || !row.repostId || seen.has(row.refPath)) continue;
      seen.add(row.refPath);
      out.push({
        refPath: row.refPath,
        repostId: row.repostId,
        ...(row.groupId ? { groupId: row.groupId } : {}),
      });
    }
    return out;
  }

  /**
   * Recursive reply/quote tree for a top-level account post.
   *
   * ```ts
   * const tree = await os.query.threads.tree('alice.near', 'root', {
   *   depth: 5,
   *   includeQuotes: true,
   * });
   * ```
   */
  tree(
    rootAuthor: string,
    postId: string,
    opts: ThreadTreeOptions = {}
  ): Promise<ThreadTree> {
    return this.treeByPath(`${rootAuthor}/post/${postId}`, opts);
  }

  /**
   * Recursive reply/quote tree for any indexed content path, including group posts.
   */
  async treeByPath(
    rootPath: string,
    opts: ThreadTreeOptions = {}
  ): Promise<ThreadTree> {
    const resolved = resolveTreeOptions(opts);
    const state: TreeState = {
      visited: new Set([rootPath]),
      count: 0,
      truncated: false,
    };
    const { replies, quotes } = await this._children(
      rootPath,
      1,
      resolved,
      state
    );

    return {
      rootPath,
      replies,
      quotes,
      flat: [...flattenThreadNodes(replies), ...flattenThreadNodes(quotes)],
      truncated: state.truncated,
    };
  }

  private async _children(
    parentPath: string,
    depth: number,
    opts: ResolvedThreadTreeOptions,
    state: TreeState
  ): Promise<{ replies: ThreadNode[]; quotes: ThreadNode[] }> {
    if (depth > opts.depth || state.count >= opts.maxNodes) {
      if (state.count >= opts.maxNodes) state.truncated = true;
      return { replies: [], quotes: [] };
    }

    const replyRows = await this._fetchAllReplies(parentPath, opts, state);
    const replies = await this._expandRows(
      replyRows,
      'reply',
      depth,
      opts,
      state
    );

    if (!opts.includeQuotes || state.count >= opts.maxNodes) {
      if (state.count >= opts.maxNodes) state.truncated = true;
      return { replies, quotes: [] };
    }

    const quoteRows = await this._fetchAllQuotes(parentPath, opts, state);
    const quotes = await this._expandRows(
      quoteRows,
      'quote',
      depth,
      opts,
      state
    );

    return { replies, quotes };
  }

  private async _expandRows(
    rows: PostRow[],
    edge: ThreadEdge,
    depth: number,
    opts: ResolvedThreadTreeOptions,
    state: TreeState
  ): Promise<ThreadNode[]> {
    const nodes: ThreadNode[] = [];
    for (const post of rows) {
      if (state.count >= opts.maxNodes) {
        state.truncated = true;
        break;
      }

      const path = postContentPath(post);
      const node: ThreadNode = {
        post,
        path,
        edge,
        depth,
        replies: [],
        quotes: [],
      };
      nodes.push(node);
      state.count += 1;

      if (depth >= opts.depth || state.visited.has(path)) continue;
      state.visited.add(path);

      const children = await this._children(path, depth + 1, opts, state);
      node.replies = children.replies;
      node.quotes = children.quotes;
    }
    return nodes;
  }

  private async _fetchAllReplies(
    parentPath: string,
    opts: ResolvedThreadTreeOptions,
    state: TreeState
  ): Promise<PostRow[]> {
    return this._fetchAllByPath(parentPath, opts.replyLimit, opts, state, (p) =>
      this._repliesPageByPath(p.parentPath, {
        limit: p.limit,
        offset: p.offset,
      })
    );
  }

  private async _fetchAllQuotes(
    refPath: string,
    opts: ResolvedThreadTreeOptions,
    state: TreeState
  ): Promise<PostRow[]> {
    return this._fetchAllByPath(refPath, opts.quoteLimit, opts, state, (p) =>
      this._quotesPageByPath(p.parentPath, {
        limit: p.limit,
        offset: p.offset,
      })
    );
  }

  private async _fetchAllByPath(
    parentPath: string,
    perParentLimit: number,
    opts: ResolvedThreadTreeOptions,
    state: TreeState,
    fetchPage: (page: {
      parentPath: string;
      limit: number;
      offset: number;
    }) => Promise<Paginated<PostRow>>
  ): Promise<PostRow[]> {
    const rows: PostRow[] = [];
    let offset = 0;

    while (rows.length < perParentLimit) {
      const remainingNodeBudget = opts.maxNodes - state.count - rows.length;
      if (remainingNodeBudget <= 0) {
        state.truncated = true;
        break;
      }

      const limit = Math.min(
        opts.pageSize,
        perParentLimit - rows.length,
        remainingNodeBudget
      );
      const page = await fetchPage({ parentPath, limit, offset });
      rows.push(...page.items);

      if (!page.nextOffset || page.items.length === 0) break;
      offset = page.nextOffset;
    }

    return rows;
  }
}
