import type { PostRow } from '@onsocial/sdk';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import { appendThreadFocusReply, postThreadPath } from '@/lib/post-routes';

/** Deep-link href: open the parent thread with the new reply focused. */
export function feedOriginatedReplyThreadHref(
  parent: PostRow,
  reply: PostRow
): string {
  return appendThreadFocusReply(postThreadPath(parent), reply.postId);
}

/**
 * When a place already covers the feed, open stays put — the covering thread
 * inserts if this confirm targets its root (same seat as in-panel dock).
 */
export function isOpenThreadReplyParent(
  root: Pick<PostRow, 'accountId' | 'postId'> | null | undefined,
  parent: Pick<PostRow, 'accountId' | 'postId'>
): boolean {
  if (!root) return false;
  return (
    root.accountId === parent.accountId && root.postId === parent.postId
  );
}

type OpenPostThread = (input: {
  href: string;
  root?: PostRow | null;
  seedReplies?: PostRow[] | null;
  context?: ThreadSheetContext | null;
}) => boolean;

/**
 * Feed-list reply confirm — open the thread with green focus flash.
 * Back restores the underlay feed scroll (place stack). Do not scroll the
 * timeline to top; that path is for new roots / catch-up only.
 *
 * When a place sheet already covers the feed (`placeDepth > 0`), stay put —
 * the open thread owns insert + focus. Opening again would stack a nested
 * reply as a new reader on top of the conversation.
 */
export function openFeedOriginatedReplyThread(
  openPostThread: OpenPostThread,
  parent: PostRow,
  reply: PostRow,
  context?: ThreadSheetContext | null,
  placeDepth = 0
): boolean {
  if (placeDepth > 0) return false;
  return openPostThread({
    href: feedOriginatedReplyThreadHref(parent, reply),
    root: parent,
    seedReplies: [reply],
    ...(context ? { context } : {}),
  });
}
