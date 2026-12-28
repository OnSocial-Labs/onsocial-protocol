import {
  buildThreadPageTree,
  compareThreadPageRows,
  postContentPath,
  type OnSocial,
  type PostRow,
  type ThreadNode,
  type ThreadPage,
  type ThreadPageCursor,
  type ThreadPageSort,
} from '@onsocial/sdk';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import { capFeedTask } from '@/lib/prepare-feed-paint';

/** Direct replies that fill the post sheet and the reply drawer. */
export const THREAD_REPLY_FIRST_PAGE = 12;
/** Later pages. Small enough that nested lines fit in one read. */
export const THREAD_REPLY_PAGE_SIZE = 20;

const VISIBLE_LINE_BATCH = 12;
const HYDRATE_BATCH = 50;
const HYDRATE_CAP_MS = 1_200;
const AUTHOR_RUN_DEPTH = 5;

export type ThreadPageRequest = {
  sort?: ThreadPageSort;
  limit?: number;
  cursor?: ThreadPageCursor | null;
  viewer?: string | null;
  withAncestors?: boolean;
  /** Stay on the older reads that served this thread's first page. */
  legacy?: boolean;
};

export type LoadedThreadPage = ThreadPage & {
  /** Viewer whose nested replies this page already includes. */
  viewer: string | null;
  /** Served by the older reads. */
  legacy?: boolean;
};

type Threads = OnSocial['query']['threads'];

function optional<T>(
  read: () => Promise<T> | undefined,
  fallback: T
): Promise<T> {
  try {
    const task = read();
    return task
      ? Promise.resolve(task).catch(() => fallback)
      : Promise.resolve(fallback);
  } catch {
    return Promise.resolve(fallback);
  }
}

function rowsOf(value: unknown): PostRow[] {
  return Array.isArray(value) ? (value as PostRow[]) : [];
}

function isThreadPage(value: unknown): value is ThreadPage {
  return (
    value != null &&
    !Array.isArray(value) &&
    typeof value === 'object' &&
    Array.isArray((value as ThreadPage).replies) &&
    Array.isArray((value as ThreadPage).ancestors) &&
    typeof (value as ThreadPage).hasMore === 'boolean'
  );
}

export function directReplyPageHasMore(
  count: number,
  pageSize = THREAD_REPLY_FIRST_PAGE
): boolean {
  return count === pageSize;
}

export function flattenThreadTree(nodes: readonly ThreadNode[]): PostRow[] {
  const out: PostRow[] = [];
  const walk = (list: readonly ThreadNode[]) => {
    for (const node of list) {
      out.push(node.post);
      walk(node.replies);
    }
  };
  walk(nodes);
  return out;
}

export function findThreadNode(
  nodes: readonly ThreadNode[],
  path: string
): ThreadNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    const hit = findThreadNode(node.replies, path);
    if (hit) return hit;
  }
  return null;
}

/** Fill names, pictures, counts, and full post fields from the feed rows. */
export async function hydrateThreadRows(
  client: OnSocial,
  rows: readonly PostRow[]
): Promise<PostRow[]> {
  const missing = rows.filter((row) => row.replyCount == null);
  if (missing.length === 0) return [...rows];
  const batches: Promise<PostRow[]>[] = [];
  for (let i = 0; i < missing.length; i += HYDRATE_BATCH) {
    const pairs = missing
      .slice(i, i + HYDRATE_BATCH)
      .map(({ accountId, postId }) => ({ accountId, postId }));
    batches.push(
      optional(() => client.query.feed?.statesByIds?.(pairs), []).then(rowsOf)
    );
  }
  const found = await capFeedTask(
    Promise.all(batches).then((lists) => lists.flat()),
    [] as PostRow[],
    HYDRATE_CAP_MS
  );
  if (found.length === 0) return [...rows];
  const byPath = new Map(found.map((row) => [postContentPath(row), row]));
  return rows.map((row) => {
    const full = byPath.get(postContentPath(row));
    return full ? { ...row, ...full, parentPath: row.parentPath } : row;
  });
}

function mapTreePosts(
  nodes: readonly ThreadNode[],
  byPath: ReadonlyMap<string, PostRow>
): ThreadNode[] {
  return nodes.map((node) => ({
    ...node,
    post: byPath.get(node.path) ?? node.post,
    replies: mapTreePosts(node.replies, byPath),
  }));
}

async function visibleLines(
  threads: Threads,
  paths: readonly string[]
): Promise<PostRow[]> {
  const reads: Promise<PostRow[]>[] = [];
  for (let i = 0; i < paths.length; i += VISIBLE_LINE_BATCH) {
    const batch = paths.slice(i, i + VISIBLE_LINE_BATCH);
    reads.push(
      optional(() => threads.visibleReplies?.(batch), []).then(rowsOf)
    );
  }
  const wanted = new Set(paths);
  return (await Promise.all(reads))
    .flat()
    .filter((row) => wanted.has(row.parentPath?.trim() ?? ''));
}

/** One account's replies under these parents. */
export async function threadRepliesBy(
  client: OnSocial,
  paths: readonly string[],
  author: string
): Promise<PostRow[]> {
  if (paths.length === 0 || !author) return [];
  const rows = rowsOf(
    await optional(
      () => client.query.threads.repliesUnder?.(paths, { author, limit: 50 }),
      []
    )
  );
  const wanted = new Set(paths);
  return rows.filter(
    (row) =>
      row.accountId === author && wanted.has(row.parentPath?.trim() ?? '')
  );
}

/** Rows whose parent chain reaches one of these posts. */
function attachedRows(
  posts: readonly PostRow[],
  rows: readonly PostRow[]
): PostRow[] {
  const byParent = new Map<string, PostRow[]>();
  for (const row of rows) {
    const parent = row.parentPath?.trim();
    if (!parent) continue;
    const list = byParent.get(parent);
    if (list) list.push(row);
    else byParent.set(parent, [row]);
  }
  const seen = new Set(posts.map(postContentPath));
  const queue = [...seen];
  const out: PostRow[] = [];
  for (let i = 0; i < queue.length; i += 1) {
    for (const row of byParent.get(queue[i]!) ?? []) {
      const path = postContentPath(row);
      if (seen.has(path)) continue;
      seen.add(path);
      queue.push(path);
      out.push(row);
    }
  }
  return out;
}

function pathParts(path: string): { accountId: string; postId: string } | null {
  const match = /^([^/]+)\/(?:groups\/[^/]+\/content\/)?post\/(.+)$/.exec(path);
  return match ? { accountId: match[1]!, postId: match[2]! } : null;
}

/** The post at a content path, with feed fields when available. */
export async function threadPostAt(
  client: OnSocial,
  path: string
): Promise<PostRow | null> {
  const parts = pathParts(path);
  if (!parts) return null;
  const rows = rowsOf(await client.query.feed.statesByIds([parts]));
  return rows.find((row) => postContentPath(row) === path) ?? null;
}

/** A list row that carries the post it answers, so its thread opens whole. */
export type AnsweredPostRow = PostRow & { answered?: PostRow };

/** Full feed fields for these rows, each with the post it answers. */
export async function withAnsweredPosts(
  client: OnSocial,
  rows: readonly PostRow[]
): Promise<AnsweredPostRow[]> {
  const wanted = new Map<string, { accountId: string; postId: string }>();
  for (const row of rows) {
    if (row.replyCount == null) {
      wanted.set(postContentPath(row), {
        accountId: row.accountId,
        postId: row.postId,
      });
    }
    const path = row.parentPath?.trim();
    const parts = path ? pathParts(path) : null;
    if (path && parts) wanted.set(path, parts);
  }
  if (wanted.size === 0) return [...rows];
  const found = rowsOf(
    await capFeedTask(
      optional(
        () => client.query.feed?.statesByIds?.([...wanted.values()]),
        []
      ),
      [] as PostRow[],
      HYDRATE_CAP_MS
    )
  );
  const byPath = new Map(found.map((row) => [postContentPath(row), row]));
  return rows.map((row) => {
    const full = byPath.get(postContentPath(row));
    const answered = byPath.get(row.parentPath?.trim() ?? '');
    if (!full && !answered) return row;
    return {
      ...row,
      ...full,
      parentPath: row.parentPath,
      ...(answered ? { answered } : {}),
    };
  });
}

/** The plain post, without the answered post it carries. */
export function withoutAnswered(row: AnsweredPostRow): PostRow {
  if (!row.answered) return row;
  const post = { ...row };
  delete post.answered;
  return post;
}

function cursorFor(
  rows: readonly PostRow[],
  offset: number
): ThreadPageCursor | null {
  const edge = rows[rows.length - 1];
  if (!edge) return null;
  return {
    blockHeight: Number(edge.blockHeight) || 0,
    path: postContentPath(edge),
    offset: offset + rows.length,
  };
}

async function legacyDirect(
  threads: Threads,
  anchor: string,
  sort: ThreadPageSort,
  limit: number,
  cursor: ThreadPageCursor | null
): Promise<PostRow[]> {
  const offset = cursor?.offset ?? 0;
  if (sort === 'newest') {
    return rowsOf(await threads.newestRepliesByPath(anchor, { limit, offset }));
  }
  if (sort === 'top') {
    return rowsOf(await threads.topRepliesByPath(anchor, { limit, offset }));
  }
  const edge = cursor?.path ? pathParts(cursor.path) : null;
  return rowsOf(
    await threads.repliesByPath(
      anchor,
      edge && cursor?.blockHeight
        ? {
            limit,
            afterBlockHeight: cursor.blockHeight,
            afterAccountId: edge.accountId,
            afterPostId: edge.postId,
          }
        : { limit, ...(offset ? { offset } : {}) }
    )
  );
}

async function legacyThreadPage(
  client: OnSocial,
  anchor: string,
  sort: ThreadPageSort,
  limit: number,
  cursor: ThreadPageCursor | null,
  viewer: string | null
): Promise<ThreadPage> {
  const threads = client.query.threads;
  const owner = anchor.split('/')[0]!;
  const page = await legacyDirect(threads, anchor, sort, limit, cursor);
  const hasMore = directReplyPageHasMore(page.length, limit);
  const next = hasMore ? cursorFor(page, cursor?.offset ?? 0) : null;
  if (sort !== 'conversation') {
    const rows = await hydrateThreadRows(client, page);
    return {
      anchor: null,
      ancestors: [],
      replies: buildThreadPageTree(rows, []),
      hasMore,
      next,
    };
  }

  // The opened author's own replies lead from the first page.
  const authored =
    !cursor && hasMore
      ? await capFeedTask(
          threadRepliesBy(client, [anchor], owner),
          [] as PostRow[],
          HYDRATE_CAP_MS
        )
      : [];
  const seen = new Set<string>();
  const direct = [...authored, ...page]
    .filter((row) => {
      const key = postContentPath(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(compareThreadPageRows('conversation', owner));

  const paths = direct.map(postContentPath);
  const [lines, mine] = await Promise.all([
    visibleLines(threads, paths),
    viewer && direct.length > 0
      ? capFeedTask(
          optional(
            () =>
              threads.repliesByAuthorInThread?.(
                page[0]?.rootPath?.trim() || anchor,
                viewer
              ),
            []
          ).then(rowsOf),
          [] as PostRow[],
          HYDRATE_CAP_MS
        )
      : Promise.resolve([] as PostRow[]),
  ]);
  const descendants = [...lines];

  // Follow the author's own run so it does not grow in later.
  let run = lines.filter(
    (row) => row.accountId === owner && row.parentAuthor === owner
  );
  for (let depth = 1; run.length > 0 && depth < AUTHOR_RUN_DEPTH; depth += 1) {
    run = (await visibleLines(threads, run.map(postContentPath))).filter(
      (row) => row.accountId === owner
    );
    descendants.push(...run);
  }

  descendants.push(...attachedRows([...direct, ...descendants], mine));

  const unique = new Map<string, PostRow>();
  for (const row of descendants) {
    const key = postContentPath(row);
    if (!seen.has(key)) unique.set(key, row);
  }
  const tree = buildThreadPageTree(direct, [...unique.values()]);
  const hydrated = await hydrateThreadRows(client, flattenThreadTree(tree));
  return {
    anchor: null,
    ancestors: [],
    replies: mapTreePosts(
      tree,
      new Map(hydrated.map((row) => [postContentPath(row), row]))
    ),
    hasMore,
    next,
  };
}

let threadPageSingleRead = false;

/** True once `thread_page` has answered, so a page also carries its post. */
export function threadPageCarriesRoot(): boolean {
  return threadPageSingleRead;
}

const ANCESTOR_HOP_CAP = 12;

/**
 * True when the opened post still names a parent and the loaded chain
 * stopped before that parent, below the hop cap. A full 12-hop chain is
 * truncated, not missing.
 */
export function missingAncestorFromChain(
  root: Pick<PostRow, 'parentPath'> | null | undefined,
  ancestors: readonly Pick<PostRow, 'parentPath'>[] | null | undefined
): boolean {
  if (ancestors == null) return false;
  if (!root?.parentPath?.trim()) return false;
  if (ancestors.length >= ANCESTOR_HOP_CAP) return false;
  if (ancestors.length === 0) return true;
  return Boolean(ancestors[0]?.parentPath?.trim());
}

async function withPermalinkActorId(
  root: PostRow,
  fetchRoot: () => Promise<PostRow | null>
): Promise<PostRow> {
  if (root.actorId?.trim()) return root;
  try {
    const full = await fetchRoot();
    const actorId = full?.actorId?.trim();
    return actorId ? { ...root, actorId } : root;
  } catch {
    return root;
  }
}

/** A page of replies with nested lines and full post fields. */
export async function loadThreadPage(
  client: OnSocial,
  anchorPath: string,
  request: ThreadPageRequest = {}
): Promise<LoadedThreadPage> {
  const anchor = anchorPath.trim();
  const sort = request.sort ?? 'conversation';
  const limit = request.limit ?? THREAD_REPLY_FIRST_PAGE;
  const cursor = request.cursor ?? null;
  const viewer = request.viewer?.trim() || null;
  const single = request.legacy
    ? null
    : await optional(
        () =>
          client.query.threads.pageByPath?.(anchor, {
            sort,
            limit,
            cursor,
            viewer,
            withAncestors: request.withAncestors ?? !cursor,
          }),
        null
      );
  if (isThreadPage(single)) {
    threadPageSingleRead = true;
    return { ...single, viewer };
  }
  if (!request.legacy) threadPageSingleRead = false;
  const page = await legacyThreadPage(
    client,
    anchor,
    sort,
    limit,
    cursor,
    viewer
  );
  return { ...page, viewer, legacy: true };
}

/**
 * The post and its first reply page. One read when `thread_page` answers;
 * otherwise the post and the replies load side by side.
 */
export async function loadThreadWithRoot(
  client: OnSocial,
  anchorPath: string,
  fetchRoot: () => Promise<PostRow | null>
): Promise<{ root: PostRow | null; page: LoadedThreadPage | null }> {
  const anchor = anchorPath.trim();
  const single = await optional(
    () =>
      client.query.threads.pageByPath?.(anchor, {
        sort: 'conversation',
        limit: THREAD_REPLY_FIRST_PAGE,
        withAncestors: true,
      }),
    null
  );
  if (isThreadPage(single) && single.anchor) {
    // `thread_page` reads `posts_feed`, which has no `actorId`.
    const root = await withPermalinkActorId(single.anchor, fetchRoot);
    return { root, page: { ...single, viewer: null, anchor: root } };
  }
  const [root, legacy] = await Promise.all([
    fetchRoot(),
    legacyThreadPage(
      client,
      anchor,
      'conversation',
      THREAD_REPLY_FIRST_PAGE,
      null,
      null
    ).catch(() => null),
  ]);
  return {
    root,
    page: legacy ? { ...legacy, viewer: null, legacy: true } : null,
  };
}

export function threadPageData(
  root: PostRow,
  page: LoadedThreadPage | null
): PersonalPostPageData {
  return {
    root,
    replies: page?.replies.map((node) => node.post) ?? [],
    quotes: [],
    replyTree: page?.replies ?? [],
    hasMoreReplies: page?.hasMore ?? false,
    directRepliesResolved: page != null,
    treeResolved: page != null,
    replyCursor: page?.next ?? null,
    replyViewer: page?.viewer ?? null,
    ...(page?.legacy ? { legacyReplies: true } : {}),
    ...(page?.anchor ? { ancestors: page.ancestors } : {}),
  };
}

/** Merge children under their parents without dropping what is painted. */
export function graftThreadChildren(
  nodes: ThreadNode[],
  children: readonly PostRow[]
): ThreadNode[] {
  if (children.length === 0) return nodes;
  const byParent = new Map<string, PostRow[]>();
  for (const child of children) {
    const parent = child.parentPath?.trim();
    if (!parent) continue;
    const list = byParent.get(parent);
    if (list) list.push(child);
    else byParent.set(parent, [child]);
  }
  const present = new Set(flattenThreadTree(nodes).map(postContentPath));
  const walk = (list: ThreadNode[]): ThreadNode[] => {
    let changed = false;
    const next = list.map((node) => {
      const replies = walk(node.replies);
      const added = (byParent.get(node.path) ?? []).filter((child) => {
        const path = postContentPath(child);
        if (present.has(path)) return false;
        present.add(path);
        return true;
      });
      if (added.length === 0 && replies === node.replies) return node;
      changed = true;
      const fresh = added.map((post) => ({
        post,
        path: postContentPath(post),
        edge: 'reply' as const,
        depth: node.depth + 1,
        replies: [],
        quotes: [],
      }));
      return {
        ...node,
        replies: [...replies, ...(fresh.length ? walk(fresh) : [])],
      };
    });
    return changed ? next : list;
  };
  return walk(nodes);
}

/** Replace matching posts in the tree with fresher rows. */
export function refreshThreadTreePosts(
  nodes: ThreadNode[],
  rows: readonly PostRow[]
): ThreadNode[] {
  if (rows.length === 0) return nodes;
  const byPath = new Map(rows.map((row) => [postContentPath(row), row]));
  const walk = (list: ThreadNode[]): ThreadNode[] => {
    let changed = false;
    const next = list.map((node) => {
      const post = byPath.get(node.path) ?? node.post;
      const replies = walk(node.replies);
      if (post === node.post && replies === node.replies) return node;
      changed = true;
      return { ...node, post, replies };
    });
    return changed ? next : list;
  };
  return walk(nodes);
}
