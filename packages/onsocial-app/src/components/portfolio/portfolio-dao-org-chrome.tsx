'use client';

/**
 * DAO org tools on the person portfolio face — quiet standing-style row + overlays.
 * Replaces the separate `/dao` workspace shell.
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { replaceSheet } from '@onsocial/ui';
import { useProtocolFacePairActiveAccount } from '@/components/portfolio/protocol-face-pair';
import { rememberCommunityDao } from '@/features/protocol/dao-accounts';
import { accountIdsEqual } from '@/lib/account-match';
import type { DaoBranding } from '@/features/protocol/dao-branding';
import { DaoEditSheet } from '@/features/protocol/dao-edit-sheet';
import { DaoBoostSheet } from '@/features/protocol/dao-boost-sheet';
import {
  DAO_OPEN_BOOST_EVENT,
  DAO_OPEN_CLAIM_CONFIRM_EVENT,
  invalidateDaoClaimableSupportReads,
  type DaoOpenBoostDetail,
  type DaoOpenClaimConfirmDetail,
} from '@/features/protocol/dao-council-face-actions';
import {
  DaoManageSheet,
  type DaoManageAction,
} from '@/features/protocol/dao-manage-sheet';
import { DaoMembersSheet } from '@/features/protocol/dao-members-sheet';
import { DaoProposalsSheet } from '@/features/protocol/dao-proposals-sheet';
import { DaoTreasurySheet } from '@/features/protocol/dao-treasury-sheet';
import type { DaoWorkspaceTool } from '@/features/protocol/dao-workspace-panel';
import { DaoWorkspaceToolsHost } from '@/features/protocol/dao-workspace-tools-host';
import {
  DAO_SUBMITTED_PROPOSAL_EVENT,
  clearDaoProposalDeepLink,
  clearDaoProposalsOverlayDeepLink,
  hasDaoProposalsDeepLink,
  liveDaoProposalsSearchParams,
  openDaoSubmittedProposal,
  type DaoSubmittedProposalDetail,
} from '@/features/protocol/protocol-proposal-family';
import { daoPath, PROTOCOL_PROPOSAL_PARAM } from '@/lib/app-routes';
import { useDaoPageCapability } from '@/hooks/use-dao-page-capability';
import { softIndexDaoMemberships } from '@/features/protocol/my-daos-client';
import {
  bumpDaoWorkspacePrefetch,
  invalidateDaoWorkspaceCache,
  scheduleDaoWorkspacePrefetch,
} from '@/lib/dao-workspace-prefetch';
import { invalidateDaoPortfolioFaceCaches } from '@/lib/invalidate-dao-portfolio-face';
import { invalidateBoostPositionReads } from '@/features/boost/use-boost-position';
import { buildDaoClaimSupportProposalPayload } from '@/features/protocol/dao-claim-support';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import { submitProtocolProposal } from '@/features/protocol/protocol-create';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { daoBoostProposeAllowed } from '@/lib/portfolio-dao-entity';
import {
  useAppWalletActions,
  WalletConnectedReviewError,
} from '@/contexts/app-wallet-context';
import { usePortfolioMoodPreview } from '@/contexts/portfolio-mood-preview-context';
import { rememberDaoStandingTarget } from '@/lib/dao-standing-account';
import { seedDaoBrandingCache } from '@/lib/dao-shell-cache';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';
import {
  txToastGovError,
  txToastGovPending,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
} from '@/lib/wallet-errors';

type PortfolioOverlay =
  | 'manage'
  | 'members'
  | 'treasury'
  | 'proposals'
  | 'tools'
  | 'edit'
  | 'publish-social'
  | 'boost'
  | null;

export type PortfolioDaoOrgChromeProps = {
  daoAccountId: string;
  daoName: string;
  initialBranding: DaoBranding | null;
  configName: string | null;
  configPurpose: string | null;
  configMetadata: string;
  /** Landing face reads `?kind=` / `?proposal=`. The sibling face does not. */
  honorDeepLinks?: boolean;
};

function PortfolioDaoOrgChromeInner({
  daoAccountId,
  daoName,
  initialBranding,
  configName,
  configPurpose,
  configMetadata,
  honorDeepLinks = true,
}: PortfolioDaoOrgChromeProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const activePairAccount = useProtocolFacePairActiveAccount();
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const {
    registerDaoStakeRequest,
    unregisterDaoStakeRequest,
    requestOpenMoodSheet,
  } = usePortfolioMoodPreview();
  const [overlay, setOverlay] = useState<PortfolioOverlay>(() =>
    honorDeepLinks && hasDaoProposalsDeepLink(searchParams) ? 'proposals' : null
  );
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const [toolRequest, setToolRequest] = useState<DaoWorkspaceTool>(null);
  const {
    canPropose,
    isLoading: councilAccessPending,
    eligibility: liveEligibility,
    hasStakeProposePath,
    stakePathReady,
  } = useDaoPageCapability(daoAccountId, true);
  const [claimableYocto, setClaimableYocto] = useState<bigint | null>(null);
  const [claimPending, setClaimPending] = useState(false);
  const [claimConfirmOpen, setClaimConfirmOpen] = useState(false);
  const daoAccountIdRef = useRef(daoAccountId);
  daoAccountIdRef.current = daoAccountId;

  const title = initialBranding?.name?.trim() || daoName;

  useEffect(() => {
    if (initialBranding) {
      seedDaoBrandingCache(daoAccountId, initialBranding);
    }
  }, [initialBranding, daoAccountId]);

  useEffect(() => {
    rememberDaoStandingTarget(daoAccountId);
    if (initialBranding?.kind === 'community') {
      rememberCommunityDao(daoAccountId);
    }
  }, [initialBranding?.kind, daoAccountId]);

  useEffect(() => {
    softIndexDaoMemberships(daoAccountId);
    return scheduleDaoWorkspacePrefetch(daoAccountId);
  }, [daoAccountId]);

  // Leaving this face (pager swipe / kind tab) must drop its drawers — the
  // portal host moves with the settled face, so an open sheet would keep the
  // previous DAO's data over the next face. Match Proposals X-close side
  // effects so Approved ChangeConfig still refreshes without a hard reload.
  useEffect(() => {
    if (activePairAccount == null) return;
    if (accountIdsEqual(activePairAccount, daoAccountId)) return;
    const leavingProposals = overlay === 'proposals';
    setOverlay(null);
    setToolRequest(null);
    setClaimConfirmOpen(false);
    if (!leavingProposals) return;
    clearDaoProposalsOverlayDeepLink(daoAccountId);
    void router.replace(daoPath(daoAccountId), { scroll: false });
    invalidateDaoPortfolioFaceCaches(daoAccountId);
    invalidateBoostPositionReads(daoAccountId);
    invalidateDaoClaimableSupportReads(daoAccountId);
    router.refresh();
  }, [activePairAccount, daoAccountId, overlay, router]);

  // Prefer the live address bar — replaceState clears queries without updating
  // Next searchParams, which previously re-opened Proposals after dismiss.
  useEffect(() => {
    if (!honorDeepLinks) return;
    if (!hasDaoProposalsDeepLink(liveDaoProposalsSearchParams())) return;
    queueMicrotask(() => {
      setOverlay((current) => (current == null ? 'proposals' : current));
    });
  }, [honorDeepLinks, searchParams]);

  useEffect(() => {
    if (!honorDeepLinks) return;
    const proposal = liveDaoProposalsSearchParams()
      .get(PROTOCOL_PROPOSAL_PARAM)
      ?.trim();
    if (!proposal) return;
    queueMicrotask(() => setOverlay('proposals'));
  }, [honorDeepLinks, searchParams]);

  useEffect(() => {
    const onSubmitted = (event: Event) => {
      const detail = (event as CustomEvent<DaoSubmittedProposalDetail>).detail;
      if (
        detail?.daoAccountId?.trim().toLowerCase() !==
        daoAccountId.trim().toLowerCase()
      ) {
        return;
      }
      setClaimConfirmOpen(false);
      setOverlay('proposals');
    };
    window.addEventListener(DAO_SUBMITTED_PROPOSAL_EVENT, onSubmitted);
    return () => {
      window.removeEventListener(DAO_SUBMITTED_PROPOSAL_EVENT, onSubmitted);
    };
  }, [daoAccountId]);

  const canEdit = Boolean(liveEligibility?.canChangeConfig);
  const canProposeCall = Boolean(liveEligibility?.canProposeCall);
  const canBoostPropose = daoBoostProposeAllowed(daoAccountId);

  const refreshClaimableSupport = useCallback(
    async (options: { fresh?: boolean } = {}) => {
      try {
        const next = await fetchProfileSupportBalanceYocto(
          daoAccountId,
          options
        );
        setClaimableYocto(next);
        return next;
      } catch {
        setClaimableYocto(0n);
        return 0n;
      }
    },
    [daoAccountId]
  );

  useEffect(() => {
    if (!canProposeCall) {
      setClaimableYocto(null);
      return;
    }
    let cancelled = false;
    void fetchProfileSupportBalanceYocto(daoAccountId, { fresh: true })
      .then((next) => {
        if (!cancelled) setClaimableYocto(next);
      })
      .catch(() => {
        if (!cancelled) setClaimableYocto(0n);
      });
    return () => {
      cancelled = true;
    };
  }, [canProposeCall, daoAccountId]);

  const openStakeFromFace = useCallback(() => {
    setOverlay('tools');
    setToolRequest('stake');
  }, []);

  useEffect(() => {
    registerDaoStakeRequest(openStakeFromFace);
    return () => unregisterDaoStakeRequest();
  }, [openStakeFromFace, registerDaoStakeRequest, unregisterDaoStakeRequest]);

  const claimSupportLabel =
    canProposeCall && claimableYocto != null && claimableYocto > 0n
      ? formatSocialCompact(claimableYocto.toString())
      : null;

  /** Treasury passes its live pot; Manage refetches so confirm never uses a stale mount value. */
  const openClaimConfirm = useCallback(
    async (amount?: bigint) => {
      setOverlay(null);
      if (amount != null && amount > 0n) {
        setClaimableYocto(amount);
        setClaimConfirmOpen(true);
        return;
      }
      const forDao = daoAccountId;
      const next = await refreshClaimableSupport({ fresh: true });
      // Soft-switch can leave this face while the refetch is in flight.
      if (daoAccountIdRef.current !== forDao) return;
      if (next <= 0n) {
        setTxResult({
          type: 'info',
          msg: 'No unclaimed Support to collect.',
        });
        return;
      }
      setClaimConfirmOpen(true);
    },
    [daoAccountId, refreshClaimableSupport, setTxResult]
  );

  useEffect(() => {
    const onOpenClaim = (event: Event) => {
      const detail = (event as CustomEvent<DaoOpenClaimConfirmDetail>).detail;
      if (
        detail?.daoAccountId?.trim().toLowerCase() !==
        daoAccountId.trim().toLowerCase()
      ) {
        return;
      }
      const amount =
        detail.amountYocto != null && detail.amountYocto !== ''
          ? BigInt(detail.amountYocto)
          : undefined;
      void openClaimConfirm(amount);
    };
    const onOpenBoost = (event: Event) => {
      const detail = (event as CustomEvent<DaoOpenBoostDetail>).detail;
      if (
        detail?.daoAccountId?.trim().toLowerCase() !==
        daoAccountId.trim().toLowerCase()
      ) {
        return;
      }
      if (!daoBoostProposeAllowed(daoAccountId)) return;
      setOverlay('boost');
    };
    window.addEventListener(DAO_OPEN_CLAIM_CONFIRM_EVENT, onOpenClaim);
    window.addEventListener(DAO_OPEN_BOOST_EVENT, onOpenBoost);
    return () => {
      window.removeEventListener(DAO_OPEN_CLAIM_CONFIRM_EVENT, onOpenClaim);
      window.removeEventListener(DAO_OPEN_BOOST_EVENT, onOpenBoost);
    };
  }, [daoAccountId, openClaimConfirm]);

  const openSubmittedProposal = useCallback(
    (proposalId: number | null) => {
      bumpDaoWorkspacePrefetch(daoAccountId);
      openDaoSubmittedProposal(daoAccountId, proposalId);
      setClaimConfirmOpen(false);
      setOverlay('proposals');
    },
    [daoAccountId]
  );

  const handleProposed = useCallback(
    (proposalId: number | null) => {
      openSubmittedProposal(proposalId);
    },
    [openSubmittedProposal]
  );

  const handleClaimSupport = useCallback(async () => {
    if (claimPending) return;
    if (!claimableYocto || claimableYocto <= 0n) {
      setClaimConfirmOpen(false);
      setTxResult({
        type: 'info',
        msg: 'No unclaimed Support to collect.',
      });
      return;
    }
    setClaimPending(true);
    try {
      const { accountId: signerId, wallet } = await getSigningWallet();
      const amountLabel = formatSocialCompact(claimableYocto.toString());
      const payload = buildDaoClaimSupportProposalPayload({
        daoLabel: title,
        amountLabel,
      });
      const response = await submitProtocolProposal({
        daoAccountId,
        accountId: signerId,
        wallet,
        payload,
      });
      const confirmed = await trackTransaction({
        txHashes: response.txHashes,
        submittedMessage: txToastGovPending.actionSubmitted('Claim'),
        successMessage: txToastGovSuccess.actionProposed('Claim'),
        failureMessage: txToastGovError.actionFailed('Claim'),
      });
      if (confirmed) {
        // Pot stays until approve+execute. openSubmittedProposal bumps workspace
        // cache; refetch claimable so the gift cue stays honest without a hard refresh.
        void refreshClaimableSupport({ fresh: true });
        setClaimConfirmOpen(false);
        openSubmittedProposal(response.proposalId);
      }
    } catch (cause) {
      if (cause instanceof WalletConnectedReviewError) {
        setTxResult({
          type: 'info',
          ...walletMismatchInfoMessage(cause.accountId, 'Propose'),
        });
      } else if (!isWalletUserCancellation(cause)) {
        setTxResult({
          type: 'error',
          msg:
            cause instanceof Error
              ? cause.message
              : txToastGovError.actionFailed('Claim'),
        });
      }
    } finally {
      setClaimPending(false);
    }
  }, [
    claimPending,
    claimableYocto,
    daoAccountId,
    getSigningWallet,
    setTxResult,
    title,
    trackTransaction,
    openSubmittedProposal,
    refreshClaimableSupport,
  ]);

  const handleToolsHostClose = useCallback(() => {
    setToolRequest(null);
    setOverlay((current) => {
      if (current !== 'tools') return current;
      if (typeof window !== 'undefined') {
        const proposal = new URLSearchParams(window.location.search).get(
          PROTOCOL_PROPOSAL_PARAM
        );
        if (proposal?.trim()) return 'proposals';
      }
      return null;
    });
  }, []);

  const handleManageAction = useCallback(
    (action: DaoManageAction) => {
      replaceSheet();
      if (action === 'edit') {
        setOverlay('edit');
        return;
      }
      if (action === 'publish-social') {
        setOverlay('publish-social');
        return;
      }
      if (action === 'propose-mood') {
        setOverlay(null);
        requestOpenMoodSheet();
        return;
      }
      if (action === 'claim-support') {
        void openClaimConfirm();
        return;
      }
      if (action === 'boost') {
        if (!canBoostPropose) return;
        setOverlay('boost');
        return;
      }
      setOverlay('tools');
      setToolRequest(action as DaoWorkspaceTool);
    },
    [canBoostPropose, openClaimConfirm, requestOpenMoodSheet]
  );

  const tools = [
    { id: 'proposals' as const, label: 'Proposals' },
    { id: 'members' as const, label: 'Members' },
    { id: 'treasury' as const, label: 'Treasury' },
    { id: 'manage' as const, label: 'Manage' },
  ];

  const openDaoTool = useCallback(
    (toolId: (typeof tools)[number]['id']) => {
      setOverlay((current) => {
        if (current === toolId) return null;
        if (toolId === 'proposals') {
          // Face entry always opens the feed — shared `?proposal=` must not stick.
          clearDaoProposalDeepLink(daoAccountId);
        }
        return toolId;
      });
    },
    [daoAccountId]
  );

  return (
    <>
      <nav className="portfolio-dao-tools-inline" aria-label="DAO tools">
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="portfolio-dao-tools-link"
            aria-expanded={overlay === tool.id}
            onClick={() => openDaoTool(tool.id)}
          >
            {tool.label}
          </button>
        ))}
      </nav>

      <DaoManageSheet
        open={overlay === 'manage'}
        daoName={title}
        canEdit={canEdit}
        canPropose={canPropose}
        canProposeCall={canProposeCall}
        canBoostPropose={canBoostPropose}
        showStake={hasStakeProposePath}
        stakePathReady={stakePathReady}
        claimSupportLabel={claimSupportLabel}
        councilAccessPending={councilAccessPending}
        onClose={() =>
          setOverlay((current) => (current === 'manage' ? null : current))
        }
        onAction={handleManageAction}
      />

      <DaoProposeConfirmSheet
        open={claimConfirmOpen}
        title="Propose claim support?"
        body={
          claimSupportLabel
            ? `Submit a proposal to collect ${claimSupportLabel} from the Support pot into the DAO wallet.`
            : 'Submit a proposal to collect Support into the DAO wallet.'
        }
        eligibility={liveEligibility}
        eligibilityLoading={councilAccessPending}
        canPropose={canProposeCall}
        deniedDetail="Needs call permission on this DAO."
        pending={claimPending}
        proposeLabel="Propose"
        onDiscard={() => setClaimConfirmOpen(false)}
        onPropose={() => {
          void handleClaimSupport();
        }}
        onStake={() => {
          setClaimConfirmOpen(false);
          openStakeFromFace();
        }}
      />

      <DaoProposalsSheet
        open={overlay === 'proposals'}
        daoAccountId={daoAccountId}
        daoName={title}
        canPropose={canPropose}
        onClose={() => {
          // Strip all feed queries in the address bar immediately so live
          // deep-link effects cannot reopen while the sheet exits.
          clearDaoProposalsOverlayDeepLink(daoAccountId);
          setOverlay((current) => (current === 'proposals' ? null : current));
        }}
        onClosed={() => {
          // Sync Next to the live bar — a raise may have replaced
          // `?proposal=N` after onClose cleared queries; never force a bare
          // face path over that land.
          const liveHref =
            typeof window !== 'undefined'
              ? `${window.location.pathname}${window.location.search}`
              : daoPath(daoAccountId);
          void router.replace(liveHref || daoPath(daoAccountId), {
            scroll: false,
          });
          if (
            overlayRef.current === 'proposals' ||
            hasDaoProposalsDeepLink(liveDaoProposalsSearchParams())
          ) {
            return;
          }
          invalidateDaoPortfolioFaceCaches(daoAccountId);
          invalidateDaoWorkspaceCache(daoAccountId);
          invalidateBoostPositionReads(daoAccountId);
          invalidateDaoClaimableSupportReads(daoAccountId);
          if (canProposeCall) {
            void refreshClaimableSupport({ fresh: true });
          }
          router.refresh();
        }}
      />

      <DaoWorkspaceToolsHost
        open={overlay === 'tools'}
        daoAccountId={daoAccountId}
        toolRequest={overlay === 'tools' ? toolRequest : null}
        onClose={handleToolsHostClose}
      />

      <DaoMembersSheet
        open={overlay === 'members'}
        daoAccountId={daoAccountId}
        daoName={title}
        onRequestStake={openStakeFromFace}
        onClose={() =>
          setOverlay((current) => (current === 'members' ? null : current))
        }
      />

      <DaoTreasurySheet
        open={overlay === 'treasury'}
        daoAccountId={daoAccountId}
        daoName={title}
        canProposeClaim={canProposeCall}
        onProposeClaim={(supportYocto) => {
          void openClaimConfirm(supportYocto);
        }}
        onClose={() =>
          setOverlay((current) => (current === 'treasury' ? null : current))
        }
      />

      {initialBranding ? (
        <DaoEditSheet
          open={overlay === 'edit'}
          daoAccountId={daoAccountId}
          branding={initialBranding}
          mode="config"
          configName={configName ?? initialBranding.name}
          configPurpose={configPurpose ?? initialBranding.purpose ?? ''}
          configMetadata={configMetadata}
          onClose={() =>
            setOverlay((current) => (current === 'edit' ? null : current))
          }
          onProposed={handleProposed}
        />
      ) : null}

      {initialBranding ? (
        <DaoEditSheet
          open={overlay === 'publish-social'}
          daoAccountId={daoAccountId}
          branding={initialBranding}
          mode="social"
          configName={configName ?? initialBranding.name}
          configPurpose={configPurpose ?? initialBranding.purpose ?? ''}
          configMetadata={configMetadata}
          onClose={() =>
            setOverlay((current) =>
              current === 'publish-social' ? null : current
            )
          }
          onProposed={handleProposed}
        />
      ) : null}

      {canBoostPropose ? (
        <DaoBoostSheet
          open={overlay === 'boost'}
          daoAccountId={daoAccountId}
          daoName={title}
          eligibility={liveEligibility}
          eligibilityLoading={councilAccessPending}
          onClose={() =>
            setOverlay((current) => (current === 'boost' ? null : current))
          }
          onRequestStake={openStakeFromFace}
          onProposed={handleProposed}
        />
      ) : null}
    </>
  );
}

/** Suspense boundary for `useSearchParams` deep-links. */
export function PortfolioDaoOrgChrome(props: PortfolioDaoOrgChromeProps) {
  return (
    <Suspense
      fallback={
        <nav className="portfolio-dao-tools-inline" aria-hidden>
          <span className="portfolio-dao-tools-link">Proposals</span>
          <span className="portfolio-dao-tools-link">Members</span>
          <span className="portfolio-dao-tools-link">Treasury</span>
          <span className="portfolio-dao-tools-link">Manage</span>
        </nav>
      }
    >
      <PortfolioDaoOrgChromeInner {...props} />
    </Suspense>
  );
}
