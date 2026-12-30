import { postContentPath, type PostRow, type ThreadNode } from '@onsocial/sdk';
import { postKey, resolvePostDate } from '@/lib/post-display';
import { leafThreadNode } from '@/lib/thread-display';
import { invalidateThreadFirstPage } from '@/lib/thread-first-page';
import { publicCountsOnFeedRow } from '@/lib/prepare-feed-paint';
import {
  findThreadNode,
  graftThreadChildren,
  refreshThreadTreePosts,
} from '@/lib/thread-page';
import type { ThreadReplySort } from '@/lib/thread-reply-sort';
import {
  readThreadSession,
  writeThreadSession,
} from '@/lib/thread-session-cache';

/** Optimistic replies carry milliseconds; indexed replies carry nanoseconds. */
export function withIndexedTimestamp(reply: PostRow): PostRow {
  const raw = Number(reply.blockTimestamp);
  if (!(raw > 0) || raw > 100_000_000_000_000_000) return reply;
  const ms = resolvePostDate(reply.blockTimestamp)?.getTime();
  return ms ? { ...reply, blockTimestamp: ms * 1_000_000 } : reply;
}

/**
 * Graft a chain-confirmed reply under its parent in the painted tree.
 * Root-targeted replies append at the tail, or lead a Newest list.
 * A reply whose parent is not in this thread is left out.
 */
export function graftConfirmedReply(
  nodes: ThreadNode[],
  reply: PostRow,
  rootPath: string,
  sort: ThreadReplySort = 'conversation'
): ThreadNode[] {
  const replyPath = postContentPath(reply).trim();
  if (!replyPath || threadHasConfirmedReply(nodes, reply)) return nodes;
  const parent = reply.parentPath?.trim() ?? '';
  if (parent !== rootPath.trim()) {
    if (sort !== 'conversation') return nodes;
    const next = graftThreadChildren(nodes, [reply]);
    const answered = next === nodes ? null : findThreadNode(next, parent);
    const count = answered
      ? publicCountsOnFeedRow(answered.post)?.replyCount
      : undefined;
    if (!answered || count == null) return next;
    return refreshThreadTreePosts(next, [
      { ...answered.post, replyCount: count + 1 },
    ]);
  }
  const node = leafThreadNode(reply, replyPath);
  return sort === 'newest' ? [node, ...nodes] : [...nodes, node];
}

/** Drop a sending reply that never landed. */
export function ungraftThreadReply(
  nodes: ThreadNode[],
  replyKey: string
): ThreadNode[] {
  let changed = false;
  const next: ThreadNode[] = [];
  for (const node of nodes) {
    if (postKey(node.post) === replyKey) {
      changed = true;
      continue;
    }
    const replies = ungraftThreadReply(node.replies, replyKey);
    if (replies !== node.replies) {
      changed = true;
      next.push({ ...node, replies });
      continue;
    }
    next.push(node);
  }
  return changed ? next : nodes;
}

/** True when this reply is already grafted in the painted tree. */
export function threadHasConfirmedReply(
  nodes: readonly ThreadNode[],
  reply: PostRow
): boolean {
  const key = postKey(reply);
  for (const node of nodes) {
    if (postKey(node.post) === key) return true;
    if (threadHasConfirmedReply(node.replies, reply)) return true;
  }
  return false;
}

/** True when the reply answers the opened post or a reply in this tree. */
export function replyBelongsToThread(
  nodes: readonly ThreadNode[],
  reply: PostRow,
  rootPath: string
): boolean {
  const parent = reply.parentPath?.trim() ?? '';
  if (!parent) return false;
  if (parent === rootPath.trim()) return true;
  const has = (list: readonly ThreadNode[]): boolean =>
    list.some((node) => node.path === parent || has(node.replies));
  return has(nodes);
}

/**
 * Feed-originated open seeds (`seedEmbeddedThread` / `seedGuildThread`) omit
 * `directRepliesResolved`. Those replies must sit in `localReplies` so the
 * first-page paint cannot wipe them (same seat as `insertConfirmedReply`).
 */
export function feedOriginSeedLocalReplies(
  initial:
    | {
        directRepliesResolved?: boolean;
        replies?: readonly PostRow[] | null;
      }
    | null
    | undefined
): PostRow[] {
  if (!initial || typeof initial.directRepliesResolved === 'boolean') {
    return [];
  }
  return initial.replies?.map(withIndexedTimestamp) ?? [];
}

/** Keep just-landed locals in a session snapshot written after first-page paint. */
export function withConfirmedLocalsInThreadPage<
  T extends { replies: PostRow[]; replyTree: ThreadNode[] },
>(page: T, locals: readonly PostRow[], rootPath: string): T {
  if (locals.length === 0) return page;
  let replyTree = page.replyTree;
  for (const local of locals) {
    replyTree = graftConfirmedReply(replyTree, local, rootPath);
  }
  if (replyTree === page.replyTree) return page;
  return { ...page, replyTree, replies: replyTree.map((node) => node.post) };
}

/**
 * After a confirmed reply: drop the first-page settled fetch (stale without
 * the new row) but patch the session tree so reopen still paints the land.
 * Quotes stay valid — do not wipe them.
 */
export function patchThreadCachesAfterConfirmedReply(input: {
  rootPath: string;
  reply: PostRow;
}): void {
  const rootPath = input.rootPath.trim();
  if (!rootPath) return;
  invalidateThreadFirstPage(rootPath);
  const hit = readThreadSession(rootPath);
  if (!hit) return;
  writeThreadSession(
    rootPath,
    withConfirmedLocalsInThreadPage(hit, [input.reply], rootPath)
  );
}
