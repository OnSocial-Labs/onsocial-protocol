'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PageConfig, PageFaceConfig } from '@onsocial/sdk';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { accountIdsEqual } from '@/lib/account-match';
import { sanitizePageFace } from '@/lib/page-face';
import type { PublicPageConfig } from '@/lib/page-data';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';

function formatApplyFaceError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Could not update page layout.';
  }

  const message = error.message.trim();
  if (!message || message === 'Failed to fetch') {
    return 'Could not reach OnSocial. Check your connection and try again.';
  }

  return message;
}

function toSdkPageConfig(config: PublicPageConfig): PageConfig {
  return config as PageConfig;
}

export function useApplyPageFace(
  pageAccountId: string,
  initialConfig: PublicPageConfig
) {
  const router = useRouter();
  const { accountId, isConnected, isBootstrappingSession } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applyFailedRef = useRef(false);
  const applyFailed = useCallback(() => applyFailedRef.current, []);

  const isOwner =
    isConnected &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId);

  const applyFacePatch = useCallback(
    async (patch: Partial<PageFaceConfig>): Promise<string | null> => {
      setError(null);
      applyFailedRef.current = false;
      setIsApplying(true);

      try {
        const { client, accountId: signingAccountId } = await getClient();

        if (!accountIdsEqual(signingAccountId, pageAccountId)) {
          throw new Error(
            `Connect as @${pageAccountId} to update this page layout.`
          );
        }

        const current = await fetchPageConfigFromBrowserProxy(signingAccountId);
        const fallback = toSdkPageConfig(initialConfig);
        const mergedFace = sanitizePageFace({
          ...fallback.face,
          ...current.face,
          ...patch,
        });

        const next: PageConfig = {
          ...fallback,
          ...current,
          face: mergedFace,
        };

        const response = await client.pages.setConfig(next, { wait: true });
        router.refresh();
        return collectRelayTxHashes(response)[0] ?? '';
      } catch (err) {
        if (isWalletUserCancellation(err)) {
          return null;
        }
        applyFailedRef.current = true;
        setError(formatApplyFaceError(err));
        return null;
      } finally {
        setIsApplying(false);
      }
    },
    [getClient, initialConfig, pageAccountId, router]
  );

  const applyPinnedSong = useCallback(
    async (
      songId: string | null,
      songStart?: number | null
    ): Promise<string | null> =>
      applyFacePatch({
        songId: songId ?? '',
        songStart: songId && songStart && songStart > 0 ? songStart : undefined,
      }),
    [applyFacePatch]
  );

  const applyPinnedBook = useCallback(
    async (bookId: string | null): Promise<string | null> =>
      applyFacePatch({ bookId: bookId ?? '' }),
    [applyFacePatch]
  );

  return {
    applyFacePatch,
    applyFailed,
    applyPinnedBook,
    applyPinnedSong,
    error,
    isApplying: isApplying || isBootstrappingSession,
    isOwner,
    walletAccountId: accountId,
  };
}
