import { describe, expect, it } from 'vitest';
import {
  FEED_WINDOW_MIN_COUNT,
  FEED_WINDOW_OVERSCAN_PX,
  FEED_WINDOW_OVERSCAN_WARM_PX,
} from '@/features/home/feed-window';
import {
  THREAD_REPLY_PAGE_SIZE,
  THREAD_REPLY_TREE_MAX_NODES,
} from '@/lib/load-personal-post-page';
import { THREAD_REPLY_WORKING_SET } from '@/lib/thread-reply-working-set';
import {
  readThreadHeapUsedMb,
  THREAD_SCREEN_HEAP_SOFT_MB,
  THREAD_SCREEN_MEMORY,
} from '@/lib/thread-memory-budget';
import { THREAD_SESSION_CACHE_MAX } from '@/lib/thread-session-cache';

describe('THREAD_SCREEN_MEMORY', () => {
  it('mirrors the live thread caps in one shared budget', () => {
    expect(THREAD_SCREEN_MEMORY).toEqual({
      sessionCacheMax: THREAD_SESSION_CACHE_MAX,
      replyPageSize: THREAD_REPLY_PAGE_SIZE,
      replyTreeMaxNodes: THREAD_REPLY_TREE_MAX_NODES,
      replyWorkingSet: THREAD_REPLY_WORKING_SET,
      feedWindowMinCount: FEED_WINDOW_MIN_COUNT,
      feedWindowOverscanColdPx: FEED_WINDOW_OVERSCAN_PX,
      feedWindowOverscanWarmPx: FEED_WINDOW_OVERSCAN_WARM_PX,
      heapSoftMb: THREAD_SCREEN_HEAP_SOFT_MB,
    });
    expect(THREAD_SESSION_CACHE_MAX).toBe(15);
    expect(THREAD_REPLY_PAGE_SIZE).toBe(50);
    expect(THREAD_REPLY_TREE_MAX_NODES).toBe(300);
    expect(THREAD_REPLY_WORKING_SET).toBeGreaterThanOrEqual(120);
    expect(FEED_WINDOW_MIN_COUNT).toBe(12);
    expect(THREAD_SCREEN_HEAP_SOFT_MB).toBe(48);
  });

  it('reads Chrome heap samples and skips when memory is missing', () => {
    expect(
      readThreadHeapUsedMb({ memory: { usedJSHeapSize: 16 * 1024 * 1024 } })
    ).toBe(16);
    expect(readThreadHeapUsedMb({})).toBeNull();
    expect(readThreadHeapUsedMb(null)).toBeNull();
  });
});
