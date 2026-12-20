'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collectionIdFromTokenId,
  fetchOwnedScarcesForCollection,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { transferableSendCopies } from '@/features/scarces/scarce-transfer';

const EMPTY_COPIES: readonly OwnedScarceItem[] = [];
const inflight = new Map<string, Promise<OwnedScarceItem[]>>();
const listeners = new Set<() => void>();
let revision = 0;

function collectionOf(item: OwnedScarceItem): string {
  return (
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || ''
  );
}

function loadCollectionCopies(
  owner: string,
  collectionId: string,
  atRevision: number
): Promise<OwnedScarceItem[]> {
  const key = `${owner}\n${collectionId}\n${atRevision}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const request = fetchOwnedScarcesForCollection(owner, collectionId).finally(
    () => {
      inflight.delete(key);
    }
  );
  inflight.set(key, request);
  return request;
}

/** Reload sibling copies after a transfer has settled in the index. */
export function refreshScarceTransferCopies(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

interface LoadedCopies {
  key: string;
  revision: number;
  byCollection: Map<string, OwnedScarceItem[]>;
}

/**
 * Load every owned copy of the collections that can open Transfer, before the
 * drawer opens, so the first frame already has the sibling-copy controls.
 * `suppliedComplete` skips the lookup when `supplied` is the owner's full list.
 */
export function useScarceTransferCopies({
  items,
  ownerAccountId,
  supplied = null,
  suppliedComplete = false,
}: {
  items: readonly OwnedScarceItem[];
  ownerAccountId: string | null | undefined;
  supplied?: readonly OwnedScarceItem[] | null;
  suppliedComplete?: boolean;
}): (item: OwnedScarceItem | null) => readonly OwnedScarceItem[] {
  const owner = ownerAccountId?.trim() || '';
  const collectionsKey = useMemo(() => {
    const ids = new Set<string>();
    for (const item of items) {
      const id = collectionOf(item);
      if (id) ids.add(id);
    }
    return [...ids].sort().join('\n');
  }, [items]);
  const loadKey = `${owner}\n${collectionsKey}`;
  const [loaded, setLoaded] = useState<LoadedCopies | null>(null);
  const [loadRevision, setLoadRevision] = useState(revision);

  useEffect(() => {
    const listener = () => setLoadRevision(revision);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (suppliedComplete || !owner || !collectionsKey) return;
    let cancelled = false;
    const collections = collectionsKey.split('\n');
    void Promise.all(
      collections.map(async (collectionId) => {
        try {
          const copies = await loadCollectionCopies(
            owner,
            collectionId,
            loadRevision
          );
          return { collectionId, copies, failed: false };
        } catch {
          return {
            collectionId,
            copies: [] as OwnedScarceItem[],
            failed: true,
          };
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setLoaded({
        key: loadKey,
        revision: loadRevision,
        byCollection: new Map(
          entries
            .filter((entry) => !entry.failed)
            .map((entry) => [entry.collectionId, entry.copies])
        ),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [collectionsKey, loadKey, loadRevision, owner, suppliedComplete]);

  const known = useMemo(() => {
    const byCollection = new Map<string, OwnedScarceItem[]>();
    const fresh =
      !suppliedComplete &&
      loaded &&
      loaded.key === loadKey &&
      loaded.revision === loadRevision
        ? loaded.byCollection
        : null;
    const add = (item: OwnedScarceItem) => {
      const id = collectionOf(item);
      if (!id) return;
      // A completed collection lookup is the current ownership list.
      if (fresh?.has(id)) return;
      const list = byCollection.get(id) ?? [];
      list.push(item);
      byCollection.set(id, list);
    };
    for (const item of supplied ?? EMPTY_COPIES) add(item);
    for (const item of items) add(item);
    if (fresh) {
      for (const copies of fresh.values()) {
        for (const item of copies) add(item);
      }
    }
    return byCollection;
  }, [items, loadKey, loadRevision, loaded, supplied, suppliedComplete]);

  return useCallback(
    (item: OwnedScarceItem | null) => {
      if (!item) return EMPTY_COPIES;
      const siblings = known.get(collectionOf(item)) ?? EMPTY_COPIES;
      const copies = transferableSendCopies(item, siblings);
      const kinds = new Map(
        siblings
          .filter((copy) => copy.mediumKind?.trim())
          .map((copy) => [copy.tokenId, copy.mediumKind])
      );
      return copies.map((copy) =>
        copy.mediumKind?.trim() || !kinds.get(copy.tokenId)
          ? copy
          : { ...copy, mediumKind: kinds.get(copy.tokenId) }
      );
    },
    [known]
  );
}
