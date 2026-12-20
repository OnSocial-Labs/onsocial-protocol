import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';

export interface ThreadSessionSnapshot extends PersonalPostPageData {
  fetchedAt: number;
}

export interface GuildThreadSessionSnapshot extends GuildPostPageData {
  fetchedAt: number;
}

/*
 * Stale-while-revalidate thread store. Opening a post from the feed seeds
 * the sheet with the tapped row (root paints instantly) but replies always
 * waited on the network — every open, even one seconds after the last.
 * Keeping the last fetched tree per thread lets a re-open paint replies
 * immediately while the background refresh replaces them. Module scope =
 * SPA lifetime; a real page reload falls back to the normal fetch path.
 * Cap is part of `THREAD_SCREEN_MEMORY` in thread-memory-budget.ts.
 */
export const THREAD_SESSION_CACHE_MAX = 15;

export type ThreadSessionGeneration = {
  cache: number;
  path: number;
};

function createThreadSessionCache<TData>() {
  const cache = new Map<string, TData & { fetchedAt: number }>();
  /** Bumped by clear so a late write cannot refill the module cache. */
  let cacheGeneration = 0;
  /** Bumped by invalidate so a late write cannot restore that path. */
  const pathGenerations = new Map<string, number>();

  function pathGeneration(path: string): number {
    return pathGenerations.get(path) ?? 0;
  }

  function isCurrent(
    path: string,
    started: ThreadSessionGeneration | undefined
  ): boolean {
    if (!started) return true;
    return (
      started.cache === cacheGeneration && started.path === pathGeneration(path)
    );
  }

  return {
    read(rootPath: string): (TData & { fetchedAt: number }) | null {
      const hit = cache.get(rootPath);
      if (!hit) return null;
      // Touch — Map iteration order is insertion order, so re-insert on read
      // to keep genuinely recent threads from being evicted by one-off opens.
      cache.delete(rootPath);
      cache.set(rootPath, hit);
      return hit;
    },

    capture(rootPath: string): ThreadSessionGeneration {
      const path = rootPath.trim();
      return { cache: cacheGeneration, path: pathGeneration(path) };
    },

    write(
      rootPath: string,
      data: TData,
      started?: ThreadSessionGeneration
    ): void {
      if (!isCurrent(rootPath.trim(), started)) return;
      cache.delete(rootPath);
      cache.set(rootPath, { ...data, fetchedAt: Date.now() });
      while (cache.size > THREAD_SESSION_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest == null) break;
        cache.delete(oldest);
      }
    },

    invalidate(rootPath: string): void {
      const path = rootPath.trim();
      pathGenerations.set(path, pathGeneration(path) + 1);
      cache.delete(path);
    },

    /** Test hook — module state must not leak between specs. */
    clear(): void {
      cacheGeneration += 1;
      pathGenerations.clear();
      cache.clear();
    },
  };
}

const personalCache = createThreadSessionCache<PersonalPostPageData>();
const guildCache = createThreadSessionCache<GuildPostPageData>();

export function readThreadSession(
  rootPath: string
): ThreadSessionSnapshot | null {
  return personalCache.read(rootPath);
}

export function captureThreadSessionGeneration(
  rootPath: string
): ThreadSessionGeneration {
  return personalCache.capture(rootPath);
}

export function writeThreadSession(
  rootPath: string,
  data: PersonalPostPageData,
  started?: ThreadSessionGeneration
): void {
  personalCache.write(rootPath, data, started);
}

export function invalidateThreadSession(rootPath: string): void {
  personalCache.invalidate(rootPath);
}

/** Test hook — module state must not leak between specs. */
export function clearThreadSessionCache(): void {
  personalCache.clear();
}

export function readGuildThreadSession(
  rootPath: string
): GuildThreadSessionSnapshot | null {
  return guildCache.read(rootPath);
}

export function writeGuildThreadSession(
  rootPath: string,
  data: GuildPostPageData
): void {
  guildCache.write(rootPath, data);
}

export function invalidateGuildThreadSession(rootPath: string): void {
  guildCache.invalidate(rootPath);
}

/** Test hook — module state must not leak between specs. */
export function clearGuildThreadSessionCache(): void {
  guildCache.clear();
}
