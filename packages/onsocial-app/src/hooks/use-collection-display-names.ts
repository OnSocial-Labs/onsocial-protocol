'use client';

import { useEffect, useState } from 'react';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';

/** Drop titles named in Activity rows this session. */
const COLLECTION_NAME_LIMIT = 500;
const nameCache = createAppCache<string>({
  name: 'collection-display-names',
  max: COLLECTION_NAME_LIMIT,
});

export function collectionDisplayName(
  title: string | null | undefined,
  collectionId: string
): string {
  return title?.trim() || collectionId.trim();
}

function readCachedNames(collectionIds: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const collectionId of collectionIds) {
    const cached = nameCache.peek(collectionId);
    if (cached !== undefined) out[collectionId] = cached;
  }
  return out;
}

async function fetchCollectionDisplayNamesBatch(
  collectionIds: string[]
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(collectionIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0) return {};

  return nameCache.loadMany(uniqueIds, async (missing) => {
    const next: Record<string, string> = {};
    try {
      const client = createReadOnlyOnSocialClient();
      const rows = await client.query.scarces.collectionsCurrentByIds(missing);
      const byId = new Map(
        rows.map((row) => [row.collectionId.trim(), row] as const)
      );
      for (const id of missing) {
        next[id] = collectionDisplayName(byId.get(id)?.title, id);
      }
    } catch {
      for (const id of missing) next[id] = id;
    }
    return next;
  });
}

/** Drop title keyed by collectionId for Activity place labels. */
export function useCollectionDisplayNames(
  collectionIds: string[]
): Record<string, string> {
  const collectionIdsKey = Array.from(new Set(collectionIds.filter(Boolean)))
    .sort()
    .join('\n');
  const ids = collectionIdsKey ? collectionIdsKey.split('\n') : [];
  const fromCache = readCachedNames(ids);
  const [fetched, setFetched] = useState<Record<string, string>>({});
  const [fetchedKey, setFetchedKey] = useState('');

  useEffect(() => {
    if (!collectionIdsKey) return;

    let cancelled = false;

    void fetchCollectionDisplayNamesBatch(ids).then((next) => {
      if (cancelled) return;
      setFetched(next);
      setFetchedKey(collectionIdsKey);
    });

    return () => {
      cancelled = true;
    };
  }, [collectionIdsKey]);

  const activeFetched = fetchedKey === collectionIdsKey ? fetched : {};
  return { ...fromCache, ...activeFetched };
}
