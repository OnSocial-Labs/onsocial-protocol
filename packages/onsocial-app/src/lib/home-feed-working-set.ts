import type { PostRow } from '@onsocial/sdk';
import { HOME_FEED_SESSION_PERSISTED_POSTS } from '@/lib/home-feed-session';

/**
 * Cap for the live working set. Jump-to-newest and a near-top idle trim
 * drop the far-below tail. Deep scroll keeps already-loaded newest posts
 * so scroll-up still reaches the real head. DOM windowing bounds render.
 */
export const HOME_FEED_WORKING_SET_POSTS = Math.max(
  120,
  HOME_FEED_SESSION_PERSISTED_POSTS * 2
);

/** Scroll offset at or above this stays on the jump-to-newest head trim. */
export const HOME_FEED_TRIM_NEAR_TOP_PX = 480;

/** Wait for scroll to settle before a deep-scroll memory trim. */
export const HOME_FEED_MEMORY_TRIM_IDLE_MS = 400;

export type TrimHomeFeedWorkingSetResult = {
  posts: PostRow[];
  /** Rows removed; 0 when under the cap. */
  dropped: PostRow[];
};

/** Rows kept and the posts that left above and below the window. */
export type HomeFeedMemoryTrimResult = {
  posts: PostRow[];
  droppedHead: PostRow[];
  droppedTail: PostRow[];
};

/**
 * Drop far-below (tail) rows once the list exceeds the working set.
 * Used after the reader jumps to newest — the head they landed on stays.
 */
export function trimHomeFeedWorkingSetKeepingHead(
  posts: readonly PostRow[],
  max: number = HOME_FEED_WORKING_SET_POSTS
): TrimHomeFeedWorkingSetResult {
  if (max <= 0 || posts.length <= max) {
    return { posts: posts as PostRow[], dropped: [] };
  }
  return {
    posts: posts.slice(0, max) as PostRow[],
    dropped: posts.slice(max) as PostRow[],
  };
}

function noHomeFeedMemoryTrim(posts: readonly PostRow[]): HomeFeedMemoryTrimResult {
  return { posts: posts as PostRow[], droppedHead: [], droppedTail: [] };
}

export type HomeFeedMemoryTrimPlan = {
  posts: readonly PostRow[];
  scrollTop: number;
  nearTopPx?: number;
  /** Post cap for the near-top path. */
  max?: number;
};

/**
 * Choose a memory trim. Near the top, keep the newest head and drop the
 * far tail. Deeper, leave already-loaded posts alone so scroll-up can
 * still reach the real head. Under the cap, leave the list alone.
 */
export function planHomeFeedMemoryTrim(
  options: HomeFeedMemoryTrimPlan
): HomeFeedMemoryTrimResult {
  const max = options.max ?? HOME_FEED_WORKING_SET_POSTS;
  const nearTopPx = options.nearTopPx ?? HOME_FEED_TRIM_NEAR_TOP_PX;
  if (max <= 0 || options.posts.length <= max) {
    return noHomeFeedMemoryTrim(options.posts);
  }
  if (options.scrollTop <= nearTopPx) {
    const trimmed = trimHomeFeedWorkingSetKeepingHead(options.posts, max);
    return {
      posts: trimmed.posts,
      droppedHead: [],
      droppedTail: trimmed.dropped,
    };
  }
  return noHomeFeedMemoryTrim(options.posts);
}

/** Head drops shift document flow — pair with a scroll-anchor restore. */
export function homeFeedMemoryTrimNeedsScrollAnchor(
  trimmed: Pick<HomeFeedMemoryTrimResult, 'droppedHead'>
): boolean {
  return trimmed.droppedHead.length > 0;
}
