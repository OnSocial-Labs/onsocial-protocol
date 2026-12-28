import { createAppCache } from '@/lib/app-cache';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';

export interface ThreadSessionSnapshot extends PersonalPostPageData {
  fetchedAt: number;
}

/*
 * Stale-while-revalidate thread store. Opening a post from the feed seeds
 * the sheet with the tapped row (root paints instantly) but replies always
 * waited on the network — every open, even one seconds after the last.
 * Keeping the last fetched tree per thread lets a re-open paint replies
 * immediately while the background refresh replaces them. Module scope =
 * SPA lifetime; a real page reload falls back to the normal fetch path.
 * Personal and guild content paths never collide, so one store serves both.
 */
export const THREAD_SESSION_CACHE_MAX = 15;
/** Reopen paints the snapshot, then a background read replaces it. */
export const THREAD_SESSION_STALE_MS = 45_000;
const PATH_GENERATION_MAX = 64;

export type ThreadSessionGeneration = {
  cache: number;
  path: number;
};

const cache = createAppCache<ThreadSessionSnapshot>({
  name: 'thread-session',
  max: THREAD_SESSION_CACHE_MAX,
  staleMs: THREAD_SESSION_STALE_MS,
  viewer: true,
});
/** Bumped by clear so a late write cannot refill the module cache. */
let cacheGeneration = 0;
/** Bumped by invalidate so a late write cannot restore that path. */
const pathGenerations = new Map<string, number>();
let nextPathGeneration = 0;

export function readThreadSession(
  rootPath: string
): ThreadSessionSnapshot | null {
  return cache.get(rootPath) ?? null;
}

/** A thread read moments ago. Reopen paints it without a refetch. */
export function threadSessionIsFresh(rootPath: string): boolean {
  const hit = cache.get(rootPath);
  return Boolean(hit?.treeResolved) && !cache.stale(rootPath);
}

export function captureThreadSessionGeneration(
  rootPath: string
): ThreadSessionGeneration {
  return {
    cache: cacheGeneration,
    path: pathGenerations.get(rootPath.trim()) ?? 0,
  };
}

export function writeThreadSession(
  rootPath: string,
  data: PersonalPostPageData,
  started?: ThreadSessionGeneration
): void {
  const path = rootPath.trim();
  if (
    started &&
    (started.cache !== cacheGeneration ||
      started.path !== (pathGenerations.get(path) ?? 0))
  ) {
    return;
  }
  cache.set(path, { ...data, fetchedAt: Date.now() });
}

export function invalidateThreadSession(rootPath: string): void {
  const path = rootPath.trim();
  pathGenerations.delete(path);
  pathGenerations.set(path, ++nextPathGeneration);
  if (pathGenerations.size > PATH_GENERATION_MAX) {
    // Forgetting a path would let its old writes land; retire them all.
    pathGenerations.clear();
    cacheGeneration += 1;
  }
  cache.delete(path);
}

/** Drop every snapshot and any write still on its way. */
export function clearThreadSessionCache(): void {
  cacheGeneration += 1;
  pathGenerations.clear();
  cache.clear();
}
