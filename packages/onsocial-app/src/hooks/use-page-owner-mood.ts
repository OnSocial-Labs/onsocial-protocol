'use client';

import { useEffect, useState } from 'react';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { createAppCache } from '@/lib/app-cache';

/** One mood per page owner seen this session (sheets, threads, standing lists). */
const PAGE_OWNER_MOOD_CACHE_LIMIT = 100;

const moodCache = createAppCache<ResolvedMood>({
  name: 'page-owner-mood',
  max: PAGE_OWNER_MOOD_CACHE_LIMIT,
});

type PageOwnerMoodEntry = {
  id: string;
  mood: ResolvedMood;
};

/** Drop a cached page mood after the owner changes their page config. */
export function invalidatePageOwnerMoodCache(accountId?: string) {
  if (accountId) {
    moodCache.delete(accountId);
    return;
  }
  moodCache.clear();
}

/** One read per owner, shared by every sheet asking at once. Failures are not cached. */
function loadPageOwnerMood(accountId: string): Promise<ResolvedMood> {
  return moodCache.load(accountId, () =>
    fetchPageConfigFromBrowserProxy(accountId).then(resolvePortfolioMood)
  );
}

/**
 * Resolve a page owner's committed mood (for Support / Amplify signal chrome).
 * Cached in memory; pass `enabled` false while the sheet is closed.
 */
export function usePageOwnerMood(
  accountId: string | null | undefined,
  enabled: boolean
): ResolvedMood | null {
  const id = accountId?.trim() || '';
  const [entry, setEntry] = useState<PageOwnerMoodEntry | null>(() => {
    if (!id) return null;
    const cached = moodCache.peek(id);
    return cached ? { id, mood: cached } : null;
  });

  useEffect(() => {
    if (!enabled || !id) {
      return;
    }

    const cached = moodCache.get(id);
    if (cached) {
      queueMicrotask(() => setEntry({ id, mood: cached }));
      return;
    }

    let cancelled = false;
    void loadPageOwnerMood(id)
      .catch(() => resolvePortfolioMood({}))
      .then((mood) => {
        if (!cancelled) setEntry({ id, mood });
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, id]);

  if (!enabled || !id) return null;
  // An entry for a previous account must not paint while this id is loading.
  if (entry?.id === id) return entry.mood;
  return moodCache.peek(id) ?? null;
}
