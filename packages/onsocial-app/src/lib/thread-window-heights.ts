import { FeedWindowSizeCache } from '@/features/home/feed-window';
import { createAppCache } from '@/lib/app-cache';

/**
 * SPA-lifetime reply height caches keyed by root path. Reopening a thread
 * (or remounting a trail panel) reuses measured row heights so spacers do
 * not snap from estimates. Cap matches {@link thread-session-cache}.
 */
const THREAD_WINDOW_HEIGHTS_LIMIT = 15;
const caches = createAppCache<FeedWindowSizeCache>({
  name: 'thread-window-heights',
  max: THREAD_WINDOW_HEIGHTS_LIMIT,
  idleMs: null,
});

export function threadWindowSizeCache(rootPath: string): FeedWindowSizeCache {
  const key = rootPath.trim();
  if (!key) return new FeedWindowSizeCache();
  const existing = caches.get(key);
  if (existing) return existing;
  const created = new FeedWindowSizeCache();
  caches.set(key, created);
  return created;
}

/** Test hook — module state must not leak between specs. */
export function clearThreadWindowSizeCaches(): void {
  caches.clear();
}
