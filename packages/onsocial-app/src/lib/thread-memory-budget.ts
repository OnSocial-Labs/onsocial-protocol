/**
 * Thread screen memory contract — structural caps + soft heap probe.
 *
 * Heap MB varies by device and media; structural caps bound what the thread
 * UI keeps alive. Reply lists virtualise via `useFeedWindow` once past
 * `FEED_WINDOW_MIN_COUNT`. Off-window rows unmount (media + listeners go
 * with them). Active AV is one element (`single-media-playback`); media
 * faces release history on unmount (`releaseMediaFaceHistory`).
 *
 * Session cache: last N painted trees (personal and guild each) for warm
 * re-open; LRU eviction. Soft-fill trees stop at `THREAD_REPLY_TREE_MAX_NODES`.
 * Near the top, idle trim keeps `THREAD_REPLY_WORKING_SET` conversation-order
 * replies and drops the far tail so later pages can load again.
 *
 * `THREAD_SCREEN_HEAP_SOFT_MB` is a diagnostic soft ceiling from Chrome
 * `performance.memory` spot-checks on a warm personal thread with ~50 reply
 * seats (2026 laptop). Not enforced in production — use `readThreadHeapUsedMb`
 * in tests or local profiling.
 */
import {
  FEED_WINDOW_MIN_COUNT,
  FEED_WINDOW_OVERSCAN_PX,
  FEED_WINDOW_OVERSCAN_WARM_PX,
} from '@/features/home/feed-window';
import {
  THREAD_REPLY_PAGE_SIZE,
  THREAD_REPLY_TREE_MAX_NODES,
} from '@/lib/load-personal-post-page';
import { THREAD_SESSION_CACHE_MAX } from '@/lib/thread-session-cache';
import { THREAD_REPLY_WORKING_SET } from '@/lib/thread-reply-working-set';

/** Soft heap ceiling (MB) for a warm thread overlay — diagnostic only. */
export const THREAD_SCREEN_HEAP_SOFT_MB = 48;

export const THREAD_SCREEN_MEMORY = {
  sessionCacheMax: THREAD_SESSION_CACHE_MAX,
  replyPageSize: THREAD_REPLY_PAGE_SIZE,
  replyTreeMaxNodes: THREAD_REPLY_TREE_MAX_NODES,
  replyWorkingSet: THREAD_REPLY_WORKING_SET,
  feedWindowMinCount: FEED_WINDOW_MIN_COUNT,
  feedWindowOverscanColdPx: FEED_WINDOW_OVERSCAN_PX,
  feedWindowOverscanWarmPx: FEED_WINDOW_OVERSCAN_WARM_PX,
  heapSoftMb: THREAD_SCREEN_HEAP_SOFT_MB,
} as const;

/** Chrome-only memory shape — kept loose so tests need not fake Performance. */
export type ThreadHeapSampleSource = {
  memory?: { usedJSHeapSize?: number };
};

/** Chrome-only used-heap sample in MB; null when the API is unavailable. */
export function readThreadHeapUsedMb(
  perf?: ThreadHeapSampleSource | null
): number | null {
  const source =
    perf === undefined
      ? typeof performance !== 'undefined'
        ? (performance as ThreadHeapSampleSource)
        : null
      : perf;
  const used = source?.memory?.usedJSHeapSize;
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) {
    return null;
  }
  return used / (1024 * 1024);
}
