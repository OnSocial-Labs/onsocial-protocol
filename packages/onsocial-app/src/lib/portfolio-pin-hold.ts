'use client';

import { useEffect, useState } from 'react';
import { createAppCache } from '@/lib/app-cache';
import { accountIdsEqual } from '@/lib/account-match';
import { accountHoldsCollection } from '@/lib/pinned-song-catalog';

const holds = createAppCache<boolean>({
  name: 'portfolio-pin-hold',
  max: 400,
  idleMs: null,
  staleMs: 60_000,
});

function holdKey(accountId: string, collectionId: string): string {
  return `${accountId.trim().toLowerCase()}:${collectionId.trim()}`;
}

export function readPinnedDropHold(
  accountId: string,
  collectionId: string
): boolean | null {
  const key = holdKey(accountId, collectionId);
  if (!accountId.trim() || !collectionId.trim()) return null;
  return holds.peek(key) ?? null;
}

export function writePinnedDropHold(
  accountId: string,
  collectionId: string,
  value: boolean
): void {
  const key = holdKey(accountId, collectionId);
  if (!accountId.trim() || !collectionId.trim()) return;
  holds.set(key, value);
}

export function clearPinnedDropHoldCacheForTests(): void {
  holds.clear();
}

/** Creator pages hold their own release. Collected pins need a vault read. */
export async function resolvePinnedDropHold(
  pageAccountId: string,
  collectionId: string,
  creatorId: string
): Promise<boolean | null> {
  const page = pageAccountId.trim();
  const id = collectionId.trim();
  const creator = creatorId.trim();
  if (!page || !id || !creator) return null;
  if (accountIdsEqual(page, creator)) {
    writePinnedDropHold(page, id, true);
    return true;
  }
  try {
    const value = await accountHoldsCollection(page, id);
    writePinnedDropHold(page, id, value);
    return value;
  } catch {
    return readPinnedDropHold(page, id);
  }
}

/**
 * Known hold for a pinned drop. `null` means the seat stays reserved.
 * A failed refresh keeps a hold that already painted.
 */
export function usePinnedDropHold(opts: {
  pageAccountId: string;
  collectionId: string | null;
  creatorId: string | null;
  initialHoldsCopy?: boolean | null;
}): boolean | null {
  const {
    pageAccountId,
    collectionId,
    creatorId,
    initialHoldsCopy = null,
  } = opts;
  const releasedHere = Boolean(
    collectionId && creatorId && accountIdsEqual(pageAccountId, creatorId)
  );
  const cached =
    collectionId != null
      ? readPinnedDropHold(pageAccountId, collectionId)
      : null;
  const seeded =
    releasedHere || initialHoldsCopy === true
      ? true
      : initialHoldsCopy === false
        ? false
        : cached;
  const [hold, setHold] = useState<{
    collectionId: string;
    holds: boolean;
  } | null>(
    collectionId && seeded != null ? { collectionId, holds: seeded } : null
  );
  const paintedHold = hold?.collectionId === collectionId ? hold.holds : seeded;

  useEffect(() => {
    if (releasedHere && collectionId) {
      writePinnedDropHold(pageAccountId, collectionId, true);
      setHold({ collectionId, holds: true });
      return;
    }
    if (initialHoldsCopy != null && collectionId) {
      writePinnedDropHold(pageAccountId, collectionId, initialHoldsCopy);
      setHold({ collectionId, holds: initialHoldsCopy });
    }
  }, [collectionId, initialHoldsCopy, pageAccountId, releasedHere]);

  useEffect(() => {
    if (!collectionId || !pageAccountId || !creatorId || releasedHere) return;
    let cancelled = false;
    void resolvePinnedDropHold(pageAccountId, collectionId, creatorId).then(
      (next) => {
        if (cancelled || next == null) return;
        setHold({ collectionId, holds: next });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [collectionId, creatorId, pageAccountId, releasedHere]);

  if (!collectionId) return null;
  if (releasedHere) return true;
  return paintedHold;
}
