import type { PostRow, ThreadNode, ThreadPageCursor } from '@onsocial/sdk';
import {
  HOME_FEED_MEMORY_TRIM_IDLE_MS,
  HOME_FEED_TRIM_NEAR_TOP_PX,
  HOME_FEED_WORKING_SET_POSTS,
  planHomeFeedMemoryTrim,
} from '@/lib/home-feed-working-set';

/**
 * Reply lists use the same near-top working set as Home. Every sort pages in
 * display order, so the kept head is the start of the list. Deep scroll
 * keeps already-loaded replies so scroll-up still reaches that head.
 */
export const THREAD_REPLY_WORKING_SET = HOME_FEED_WORKING_SET_POSTS;
export const THREAD_REPLY_TRIM_NEAR_TOP_PX = HOME_FEED_TRIM_NEAR_TOP_PX;
export const THREAD_REPLY_MEMORY_TRIM_IDLE_MS = HOME_FEED_MEMORY_TRIM_IDLE_MS;

export type ThreadReplyMemoryTrimPlan = {
  tree: ThreadNode[];
  droppedTail: PostRow[];
  cursor: ThreadPageCursor;
};

/**
 * Near the top of a thread, drop the far tail once the loaded reply list
 * exceeds the working set. Kept branches keep their nested replies.
 */
export function planThreadReplyMemoryTrim(options: {
  tree: readonly ThreadNode[];
  scrollTop: number;
  max?: number;
  nearTopPx?: number;
}): ThreadReplyMemoryTrimPlan | null {
  const planned = planHomeFeedMemoryTrim({
    posts: options.tree.map((node) => node.post),
    scrollTop: options.scrollTop,
    max: options.max ?? THREAD_REPLY_WORKING_SET,
    nearTopPx: options.nearTopPx ?? THREAD_REPLY_TRIM_NEAR_TOP_PX,
  });
  if (planned.droppedTail.length === 0) return null;
  const tree = options.tree.slice(0, planned.posts.length);
  const edge = tree[tree.length - 1];
  if (!edge || !(Number(edge.post.blockHeight) > 0)) return null;
  return {
    tree,
    droppedTail: planned.droppedTail,
    cursor: {
      blockHeight: Number(edge.post.blockHeight),
      path: edge.path,
      offset: tree.length,
    },
  };
}
