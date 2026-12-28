import { compareHasuraInt, type PostRow, type ThreadNode } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import { revokeOptimisticMediaPreviewUrls } from '@/lib/post-media';
import { publicCountsOnFeedRow } from '@/lib/prepare-feed-paint';
import type { ThreadReplySort } from '@/lib/thread-reply-sort';

/**
 * Stable render key for a reply row — the same value the row's keyed
 * wrapper gets, so windowing ranges and height caches track it.
 */
export function threadReplyRowKey(row: ThreadReplyRow): string {
  return row.kind === 'more'
    ? `more-${postKey(row.parent)}`
    : postKey(row.post);
}

export type ReplyEngagementBand = {
  mounted: ReadonlySet<string>;
  known: ReadonlySet<string>;
};

export function replyEngagementBand(
  keys: readonly string[],
  range: { start: number; end: number }
): ReplyEngagementBand {
  const from = Math.max(0, range.start - 1);
  const to = Math.min(keys.length, range.end + 1);
  return {
    mounted: new Set(keys.slice(from, to).filter(Boolean)),
    known: new Set(keys),
  };
}

export function sameReplyEngagementBand(
  a: ReplyEngagementBand | null,
  b: ReplyEngagementBand
): boolean {
  if (!a || a.mounted.size !== b.mounted.size || a.known.size !== b.known.size)
    return false;
  for (const key of b.mounted) if (!a.mounted.has(key)) return false;
  for (const key of b.known) if (!a.known.has(key)) return false;
  return true;
}

/** Mounted replies, plus replies that arrived since the band was measured. */
export function repliesInEngagementBand(
  posts: readonly PostRow[],
  band: ReplyEngagementBand | null
): PostRow[] {
  if (!band) return [...posts];
  return posts.filter((post) => {
    const key = postKey(post);
    return band.mounted.has(key) || !band.known.has(key);
  });
}

/** The opened post continues into its first reply when that reply is the author's. */
export function threadRootContinued(
  rootAuthorId: string | undefined,
  rows: readonly ThreadReplyRow[],
  sort: ThreadReplySort = 'conversation'
): boolean {
  const first = rows[0];
  return (
    sort === 'conversation' &&
    rootAuthorId != null &&
    first?.kind === 'post' &&
    first.post.accountId === rootAuthorId
  );
}

/** End of a branch line. Opens `parent` to read its replies. */
export type ThreadFoldRow = {
  kind: 'more';
  parent: PostRow;
  hiddenCount: number;
  /** Replies of `parent` already loaded, to seed its open. */
  hidden: PostRow[];
};

/** Display row on a thread page: a post, or the link that ends a branch. */
export type ThreadReplyRow =
  | {
      kind: 'post';
      post: PostRow;
      /** Drawn with the rail into the previous row, the post it answers. */
      connectedToPrevious: boolean;
    }
  | ThreadFoldRow;

/** Replies followed under a branch before the line hands off. */
export const THREAD_BRANCH_STEPS = 2;

export function threadFoldLabel(
  count: number,
  noun: 'reply' | 'post' = 'reply'
): string {
  const word = count === 1 ? noun : noun === 'reply' ? 'replies' : 'posts';
  return `Show ${count} more ${word}`;
}

export type ThreadReplyRowsOptions = {
  sort?: ThreadReplySort;
  /** Viewer whose nested replies came with this page. */
  viewer?: string | null;
  /** Paths the line must reach, oldest first. The latest wins. */
  pinned?: ReadonlySet<string>;
  /** False while only seeded replies are painted. */
  folds?: boolean;
};

function byAge(a: ThreadNode, b: ThreadNode): number {
  return (
    compareHasuraInt(a.post.blockTimestamp, b.post.blockTimestamp) ||
    (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  );
}

function replyCountOf(node: ThreadNode): number {
  const count = publicCountsOnFeedRow(node.post)?.replyCount ?? 0;
  return Math.max(count, node.replies.length);
}

/** The child on the way to the latest pinned reply below `node`. */
function pinnedChild(
  node: ThreadNode,
  order: ReadonlyMap<string, number>
): ThreadNode | undefined {
  if (order.size === 0) return undefined;
  const latest = (at: ThreadNode): number => {
    let best = order.get(at.path) ?? -1;
    for (const child of at.replies) best = Math.max(best, latest(child));
    return best;
  };
  let pick: ThreadNode | undefined;
  let rank = -1;
  for (const child of node.replies) {
    const score = latest(child);
    if (score > rank) {
      rank = score;
      pick = child;
    }
  }
  return pick;
}

function leadsTo(node: ThreadNode, accountId: string): boolean {
  return (
    node.post.accountId === accountId ||
    node.replies.some((child) => leadsTo(child, accountId))
  );
}

/**
 * Flatten the reply tree into display rows for the thread page:
 *
 * - The root author's own thread leads: their self-reply run, connected by
 *   the rail.
 * - Then each branch as one connected line, a few replies deep. The root
 *   author's answer continues it first, then the branch author's own.
 * - A line ends in a link to its last reply when that reply has answers.
 *
 * A rail only joins a reply to the post it answers.
 */
export function buildReplyRows(
  nodes: readonly ThreadNode[],
  rootAuthor: string | undefined,
  options: ThreadReplyRowsOptions = {}
): ThreadReplyRow[] {
  const { sort = 'conversation', viewer, pinned, folds = true } = options;
  if (sort !== 'conversation') {
    return nodes.map((node) => ({
      kind: 'post',
      post: node.post,
      connectedToPrevious: false,
    }));
  }

  const order = new Map([...(pinned ?? [])].map((path, i) => [path, i]));
  const rows: ThreadReplyRow[] = [];

  const emitBranch = (branch: ThreadNode) => {
    const branchAuthor = branch.post.accountId;
    let authorRun = Boolean(rootAuthor) && branchAuthor === rootAuthor;
    let steps = 0;
    let cursor = branch;
    rows.push({ kind: 'post', post: branch.post, connectedToPrevious: false });

    for (;;) {
      const children = [...cursor.replies].sort(byAge);
      if (children.length === 0) break;
      const by = (accountId: string | undefined) =>
        accountId
          ? children.find((child) => child.post.accountId === accountId)
          : undefined;
      const mine =
        viewer && viewer !== rootAuthor
          ? children.find((child) => leadsTo(child, viewer))
          : undefined;
      let next = pinnedChild(cursor, order);
      if (!next && authorRun) next = by(rootAuthor);
      if (!next) {
        authorRun = false;
        if (steps >= THREAD_BRANCH_STEPS * (mine ? 2 : 1)) break;
        next = mine ?? by(rootAuthor) ?? by(branchAuthor) ?? children[0]!;
        steps += 1;
      } else if (next.post.accountId !== rootAuthor) {
        authorRun = false;
      }
      rows.push({ kind: 'post', post: next.post, connectedToPrevious: true });
      cursor = next;
    }

    const hiddenCount = replyCountOf(cursor);
    if (folds && hiddenCount > 0) {
      rows.push({
        kind: 'more',
        parent: cursor.post,
        hiddenCount,
        hidden: cursor.replies.map((child) => child.post),
      });
    }
  };

  const isAuthor = (node: ThreadNode) =>
    Boolean(rootAuthor) && node.post.accountId === rootAuthor;
  for (const node of nodes) if (isAuthor(node)) emitBranch(node);
  for (const node of nodes) if (!isAuthor(node)) emitBranch(node);

  return rows;
}

export function leafThreadNode(post: PostRow, path: string): ThreadNode {
  return { post, path, edge: 'reply', depth: 1, replies: [], quotes: [] };
}

/** Drop locally-confirmed rows once the indexed list contains them. */
export function withoutIndexedPosts(
  local: PostRow[],
  indexed: PostRow[]
): PostRow[] {
  const indexedKeys = new Set(indexed.map(postKey));
  const kept: PostRow[] = [];
  for (const row of local) {
    if (indexedKeys.has(postKey(row))) {
      revokeOptimisticMediaPreviewUrls(row.value);
    } else {
      kept.push(row);
    }
  }
  return kept;
}
