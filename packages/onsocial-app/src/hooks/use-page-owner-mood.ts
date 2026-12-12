'use client';

import { useEffect, useState } from 'react';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';

const moodCache = new Map<string, ResolvedMood>();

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
    const cached = moodCache.get(id);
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
    void fetchPageConfigFromBrowserProxy(id)
      .then((config) => {
        const resolved = resolvePortfolioMood(config);
        moodCache.set(id, resolved);
        if (!cancelled) setEntry({ id, mood: resolved });
      })
      .catch(() => {
        const fallback = resolvePortfolioMood({});
        moodCache.set(id, fallback);
        if (!cancelled) setEntry({ id, mood: fallback });
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, id]);

  if (!enabled || !id) return null;
  // An entry for a previous account must not paint while this id is loading.
  if (entry?.id === id) return entry.mood;
  return moodCache.get(id) ?? null;
}
