import type { PostRow, ThreadNode } from '@onsocial/sdk';
import {
  HOME_FEED_MEMORY_TRIM_IDLE_MS,
  HOME_FEED_TRIM_NEAR_TOP_PX,
  HOME_FEED_WORKING_SET_POSTS,
  planHomeFeedMemoryTrim,
} from '@/lib/home-feed-working-set';
import { postKey } from '@/lib/post-display';
import type { ThreadReplySort } from '@/lib/thread-reply-sort';

/**
 * Reply lists use the same near-top working set as Home. Conversation order
 * is oldest-first, so the kept head is the start of the thread. Deep scroll
 * keeps already-loaded replies so scroll-up still reaches that head.
 */
export const THREAD_REPLY_WORKING_SET = HOME_FEED_WORKING_SET_POSTS;
export const THREAD_REPLY_TRIM_NEAR_TOP_PX = HOME_FEED_TRIM_NEAR_TOP_PX;
export const THREAD_REPLY_MEMORY_TRIM_IDLE_MS = HOME_FEED_MEMORY_TRIM_IDLE_MS;

export type ThreadReplyMemoryTrimPlan = {
  replies: PostRow[];
  droppedTail: PostRow[];
};

function noThreadReplyMemoryTrim(
  replies: readonly PostRow[]
): ThreadReplyMemoryTrimPlan {
  return { replies: replies as PostRow[], droppedTail: [] };
}

/**
 * Near the top of a Relevant thread, drop the far tail once the loaded
 * reply list exceeds the working set. Ranked sorts leave the list alone —
 * their visual order is not the keyset order.
 */
export function planThreadReplyMemoryTrim(options: {
  replies: readonly PostRow[];
  scrollTop: number;
  sort: ThreadReplySort;
  max?: number;
  nearTopPx?: number;
}): ThreadReplyMemoryTrimPlan {
  if (options.sort !== 'relevant') {
    return noThreadReplyMemoryTrim(options.replies);
  }
  const planned = planHomeFeedMemoryTrim({
    posts: options.replies,
    scrollTop: options.scrollTop,
    max: options.max ?? THREAD_REPLY_WORKING_SET,
    nearTopPx: options.nearTopPx ?? THREAD_REPLY_TRIM_NEAR_TOP_PX,
  });
  return {
    replies: planned.posts,
    droppedTail: planned.droppedTail,
  };
}

/** Keep tree nodes whose posts survived the reply trim. */
export function threadReplyTreeAfterMemoryTrim(
  tree: readonly ThreadNode[],
  keptReplies: readonly PostRow[]
): ThreadNode[] {
  const kept = new Set(keptReplies.map(postKey));
  const retainDescendants = (nodes: readonly ThreadNode[]): ThreadNode[] =>
    nodes.map((node) => ({
      ...node,
      replies: retainDescendants(node.replies),
      quotes: retainDescendants(node.quotes),
    }));
  const next: ThreadNode[] = [];
  for (const node of tree) {
    if (!kept.has(postKey(node.post))) continue;
    next.push({
      ...node,
      replies: retainDescendants(node.replies),
      quotes: retainDescendants(node.quotes),
    });
  }
  return next;
}
