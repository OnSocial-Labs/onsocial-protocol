'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  bindScarceCollectionSavesViewer,
  copyScarceCollectionSavedIds,
  getScarceCollectionSavesVersion,
  isScarceCollectionSaved,
  isScarceCollectionSavePending,
  mergeScarceCollectionSavesFromIndexer,
  setScarceCollectionSavedLocal,
  setScarceCollectionSavePending,
  subscribeScarceCollectionSaves,
} from '@/lib/scarce-collection-saves-global';
import {
  parseScarceCollectionSavePath,
  scarceCollectionContentPath,
} from '@/lib/scarce-save-content-path';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

/**
 * Private drop/collection bookmarks via `os.saves`.
 * Optimistic flip + faded pending; `wait: true` until chain confirms.
 * Shared same-tab bus so Events / Drops / drawer menus match the drop face.
 */
export function useScarceCollectionSaves(opts: {
  /** Optional ids to seed membership checks for (e.g. open collection page). */
  collectionIds?: ReadonlyArray<string>;
  onError?: (message: string) => void;
} = {}) {
  const {
    accountId,
    isConnected,
    connect,
    isLoading: walletLoading,
  } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const loadIdRef = useRef(0);
  const onErrorRef = useRef(opts.onError);
  onErrorRef.current = opts.onError;
  const collectionIdsRef = useRef(opts.collectionIds);
  collectionIdsRef.current = opts.collectionIds;

  const [savesVersion, setSavesVersion] = useState(
    getScarceCollectionSavesVersion
  );

  useEffect(() => {
    return subscribeScarceCollectionSaves(() => {
      setSavesVersion(getScarceCollectionSavesVersion());
    });
  }, []);

  // Wallet switch/disconnect also binds via `resetViewerScopedClientState`.
  useEffect(() => {
    if (!accountId && walletLoading) return;
    bindScarceCollectionSavesViewer(accountId);
  }, [accountId, walletLoading]);

  const savedIds = useMemo(
    () => copyScarceCollectionSavedIds(),
    [savesVersion]
  );

  const seedSignature = useMemo(
    () =>
      (opts.collectionIds ?? [])
        .map((id) => id.trim())
        .filter(Boolean)
        .sort()
        .join('\n') + `\n@${accountId ?? ''}`,
    [opts.collectionIds, accountId]
  );

  const reload = useCallback(async () => {
    if (!accountId) {
      if (!walletLoading) bindScarceCollectionSavesViewer(null);
      return;
    }
    bindScarceCollectionSavesViewer(accountId);
    const loadId = ++loadIdRef.current;
    const seedIds = (collectionIdsRef.current ?? [])
      .map((id) => id.trim())
      .filter(Boolean);
    try {
      const client = createReadOnlyOnSocialClient();
      // Seeded: exact membership for the visible collections only — cover
      // both on-chain (`account/saved/…`) and indexer-relative path shapes.
      // Unseeded: one account-scoped list, server-filtered to collection
      // saves instead of paging every save the account has.
      const rows = seedIds.length
        ? await client.query.saves.forPaths(
            accountId,
            seedIds.flatMap((id) => [
              scarceCollectionContentPath(id),
              `${accountId}/saved/${scarceCollectionContentPath(id)}`,
            ])
          )
        : await client.query.saves.list(accountId, {
            limit: 500,
            contentPathContains: 'scarce/collection/',
          });
      if (loadIdRef.current !== loadId) return;
      const fromIndexer: string[] = [];
      for (const row of rows) {
        const id = parseScarceCollectionSavePath(row.contentPath);
        if (id) fromIndexer.push(id);
      }
      mergeScarceCollectionSavesFromIndexer(fromIndexer, {
        seedIds: seedIds.length > 0 ? seedIds : undefined,
      });
    } catch {
      if (loadIdRef.current !== loadId) return;
    }
  }, [accountId, walletLoading]);

  useEffect(() => {
    void reload();
  }, [reload, seedSignature]);

  const viewerSaved = useCallback(
    (collectionId: string) => isScarceCollectionSaved(collectionId),
    []
  );

  const isSavePending = useCallback(
    (collectionId: string) => isScarceCollectionSavePending(collectionId),
    []
  );

  const toggleSave = useCallback(
    async (collectionId: string) => {
      const id = collectionId.trim();
      if (!id) return;
      if (isScarceCollectionSavePending(id)) return;

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      bindScarceCollectionSavesViewer(accountId);
      const path = scarceCollectionContentPath(id);
      const previous = isScarceCollectionSaved(id);
      const nextSaved = !previous;

      setScarceCollectionSavePending(id, true);
      setScarceCollectionSavedLocal(id, nextSaved);

      try {
        const { client } = await getClient();
        await client.saves.toggle(path, { viewer: accountId, wait: true });
      } catch (cause) {
        setScarceCollectionSavedLocal(id, previous);
        if (!isWalletUserCancellation(cause)) {
          onErrorRef.current?.(
            cause instanceof Error
              ? cause.message
              : 'Could not update bookmark.'
          );
        }
      } finally {
        setScarceCollectionSavePending(id, false);
      }
    },
    [accountId, connect, getClient, isConnected]
  );

  return {
    savedIds,
    viewerSaved,
    isSavePending,
    toggleSave,
    reload,
  };
}
