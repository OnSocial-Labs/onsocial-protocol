'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  assertCanApplyPageMood,
  mergeMoodIntoPageConfig,
  PAGE_MOOD_CATALOG,
  pageMoodPresetForId,
  type PageMoodId,
} from '@onsocial/sdk';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { invalidatePageOwnerMoodCache } from '@/hooks/use-page-owner-mood';
import {
  invalidateViewerCommittedMoodCache,
  seedViewerCommittedMood,
} from '@/hooks/use-viewer-wallet-mood-vars';
import { useViewerWalletMoodContext } from '@/contexts/viewer-wallet-mood-context';
import { fetchWalletSocialBalanceYocto } from '@/features/boost/boost-position';
import {
  buildDaoPageMoodProposalPayload,
  buildDaoPremiumMoodProposePayloads,
  daoPageMoodNeedsUnlock,
  daoPageMoodUnlockPriceYocto,
} from '@/features/protocol/dao-page-mood';
import {
  submitProtocolProposal,
  submitProtocolProposals,
} from '@/features/protocol/protocol-create';
import { accountIdsEqual } from '@/lib/account-match';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import {
  txToastGovError,
  txToastGovPending,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';

function formatApplyMoodError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Could not apply mood on-chain.';
  }

  const message = error.message.trim();
  if (!message || message === 'Failed to fetch') {
    return 'Could not reach OnSocial. Check your connection and try again.';
  }

  return message;
}

export function useApplyMood(
  pageAccountId: string,
  opts?: { isDao?: boolean }
) {
  const isDao = Boolean(opts?.isDao);
  const router = useRouter();
  const {
    accountId,
    isConnected,
    isLoading,
    isBootstrappingSession,
    connect,
    getSigningWallet,
  } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { setMood } = useViewerWalletMoodContext();
  const { trackTransaction } = useAppTransactionFeedback();
  const { canPropose, eligibility, isLoading: eligibilityLoading } =
    useDaoPageCapability(pageAccountId, isDao);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAccountOwner =
    isConnected &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId);
  /** Mood write is Call — DAO needs `call:AddProposal`, not any propose path. */
  const canProposeCall = Boolean(eligibility?.canProposeCall);
  const isOwner =
    isAccountOwner || (isDao ? canProposeCall : canPropose);
  const needsConnect = !isLoading && !isConnected;

  const applyMood = useCallback(
    async (moodId: PageMoodId): Promise<string | null> => {
      setError(null);
      setIsApplying(true);

      try {
        const { client, accountId: signingAccountId } = await getClient();
        const asSelf = accountIdsEqual(signingAccountId, pageAccountId);

        if (!asSelf && !(isDao && canProposeCall)) {
          throw new Error(
            isDao
              ? 'Needs call propose permission to set this DAO mood.'
              : `Connect as @${pageAccountId} to update this page's mood.`
          );
        }

        const current = await fetchPageConfigFromBrowserProxy(pageAccountId);
        assertCanApplyPageMood(
          current,
          moodId,
          PAGE_MOOD_CATALOG,
          (id: string) => pageMoodPresetForId(id).label
        );

        if (asSelf) {
          const nextConfig = mergeMoodIntoPageConfig(current, moodId);
          const response = await client.pages.setConfig(nextConfig, {
            wait: true,
          });
          const nextMood = resolvePortfolioMood(nextConfig);
          invalidateViewerCommittedMoodCache(signingAccountId);
          invalidatePageOwnerMoodCache(signingAccountId);
          seedViewerCommittedMood(signingAccountId, nextMood);
          setMood(nextMood);
          router.refresh();
          return collectRelayTxHashes(response)[0] ?? '';
        }

        // DAO council — propose Call(s) as the DAO (treasury pays unlock).
        const { accountId: signerId, wallet } = await getSigningWallet();
        if (daoPageMoodNeedsUnlock(current, moodId)) {
          const amountYocto = daoPageMoodUnlockPriceYocto(moodId);
          const priceSocial = PAGE_MOOD_CATALOG[moodId]?.priceSocial;
          const treasuryYocto = await fetchWalletSocialBalanceYocto(
            pageAccountId
          );
          if (treasuryYocto < BigInt(amountYocto)) {
            throw new Error(
              priceSocial
                ? `DAO treasury needs ${priceSocial} SOCIAL to unlock this mood.`
                : 'DAO treasury does not hold enough SOCIAL to unlock this mood.'
            );
          }
          const payloads = buildDaoPremiumMoodProposePayloads({
            moodId,
            currentConfig: current,
            daoAccountId: pageAccountId,
            daoLabel: pageAccountId,
          });
          const batched = await submitProtocolProposals({
            daoAccountId: pageAccountId,
            accountId: signerId,
            wallet,
            payloads,
          });
          const confirmed = await trackTransaction({
            txHashes: batched.txHashes,
            submittedMessage: txToastGovPending.actionSubmitted('Mood unlock'),
            successMessage:
              txToastGovSuccess.actionProposed('Mood unlock'),
            failureMessage: txToastGovError.actionFailed('Mood unlock'),
          });
          if (!confirmed) return null;
          router.refresh();
          return batched.txHashes[0] ?? '';
        }

        const payload = buildDaoPageMoodProposalPayload({
          moodId,
          currentConfig: current,
          daoLabel: pageAccountId,
        });
        const response = await submitProtocolProposal({
          daoAccountId: pageAccountId,
          accountId: signerId,
          wallet,
          payload,
        });
        const confirmed = await trackTransaction({
          txHashes: response.txHashes,
          submittedMessage: txToastGovPending.actionSubmitted('Mood'),
          successMessage:
            txToastGovSuccess.actionProposed('Mood'),
          failureMessage: txToastGovError.actionFailed('Mood'),
        });
        if (!confirmed) return null;
        router.refresh();
        return response.txHashes[0] ?? '';
      } catch (err) {
        if (isWalletUserCancellation(err)) {
          return null;
        }
        setError(formatApplyMoodError(err));
        return null;
      } finally {
        setIsApplying(false);
      }
    },
    [
      canProposeCall,
      getClient,
      getSigningWallet,
      isDao,
      pageAccountId,
      router,
      setMood,
      trackTransaction,
    ]
  );

  return {
    applyMood,
    connect,
    error,
    isApplying: isApplying || isBootstrappingSession,
    isOwner,
    isAccountOwner,
    canProposeCall,
    needsConnect,
    walletAccountId: accountId,
    eligibility,
    eligibilityLoading,
  };
}
