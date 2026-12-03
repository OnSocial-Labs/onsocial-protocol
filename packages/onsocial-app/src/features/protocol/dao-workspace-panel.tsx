'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { OsPageSheet, OsProposalCardList, replaceSheet } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useMatchingDaoFaceEligibility } from '@/contexts/dao-face-eligibility-context';
import {
  useAppWallet,
  WalletConnectedReviewError,
} from '@/contexts/app-wallet-context';
import { useRegisterComposeAction } from '@/contexts/compose-launcher-context';
import {
  rememberCommunityDao,
  resolveKnownBoardForDaoAccount,
} from '@/features/protocol/dao-accounts';
import {
  DaoWorkspaceChromeProvider,
  DaoWorkspaceHeaderSearch,
  DaoWorkspaceHeaderToolbar,
} from '@/features/protocol/dao-workspace-chrome';
import { useDaoPageMood } from '@/features/protocol/use-dao-page-mood';
import { actOnProtocolProposal } from '@/features/protocol/protocol-act';
import {
  actionLabel,
  applyOptimisticFinalize,
  applyOptimisticVote,
  applyProtocolProposalSnapshot,
  isProtocolApplicationSoftExpired,
  isTerminalProtocolProposalStatus,
  mergeProtocolFeedApplications,
  mergeProtocolProposalSnapshot,
  protocolApplicationProposalId,
  resolveLiveProposal,
} from '@/features/protocol/protocol-card-view';
import {
  overlayConfirmedProtocolApplication,
  overlayConfirmedProtocolApplications,
  overlayConfirmedProtocolProposal,
  recordConfirmedProtocolProposal,
} from '@/features/protocol/protocol-proposal-ledger';
import {
  readLastProtocolCreateKind,
  rememberProtocolCreateKind,
  submitProtocolProposal,
  type ProtocolCreateKind,
  type ProtocolProposalPayload,
} from '@/features/protocol/protocol-create';
import { ProtocolActionSheet } from '@/features/protocol/protocol-action-sheet';
import { ProtocolCreateSheet } from '@/features/protocol/protocol-create-sheet';
import { ProtocolDaoInfoSheet } from '@/features/protocol/protocol-dao-info-sheet';
import { ProtocolProposeKindSheet } from '@/features/protocol/protocol-propose-kind-sheet';
import {
  buildProtocolProposalAppId,
  buildProtocolRemovedFromChainApplication,
  countProtocolApplicationsByFamily,
  countProtocolApplicationsByStatus,
  filterProtocolApplications,
  findProtocolApplicationByProposalId,
  getVisibleProtocolBatch,
  hydrateRemovedFromChainPolicySnapshots,
  isProtocolRemovedFromChainPlaceholder,
  proposalDrawerContentReady,
  resolveProposalDrawerBody,
  PROTOCOL_FEED_FAMILY_OPTIONS,
  PROTOCOL_FEED_PAGE_SIZE,
  PROTOCOL_FEED_STATUS_OPTIONS,
  sortProtocolApplicationsForFeed,
  type ProtocolProposalFamily,
  upsertProtocolProposalApplication,
} from '@/features/protocol/protocol-feed-filters';
import {
  liveDaoProposalsSearchParams,
  openDaoSubmittedProposal,
  parseProtocolProposalFamily,
} from '@/features/protocol/protocol-proposal-family';
import {
  fetchProtocolFeed,
  fetchProtocolProposal,
} from '@/features/protocol/protocol-feed-client';
import {
  daoRoleGroupMembers,
  isProtocolDaoGroupMember,
} from '@/features/protocol/protocol-propose-gate';
import { softIndexDaoMemberships } from '@/features/protocol/my-daos-client';
import { rememberOptimisticMyDao } from '@/features/protocol/my-daos-optimistic';
import {
  ensureProtocolProposalEventSource,
  subscribeProtocolProposalUpdates,
} from '@/features/protocol/protocol-proposal-events-client';
import { ProtocolProposalCard } from '@/features/protocol/protocol-proposal-card';
import {
  PROPOSAL_REMOVED_ON_CHAIN_MESSAGE,
  PROPOSAL_STATUS_CHANGED_MESSAGE,
} from '@/features/protocol/protocol-proposal-trust';
import { ProtocolProposalListSkeleton } from '@/features/protocol/protocol-proposal-list-skeleton';
import {
  readLastProtocolPolicyAction,
  rememberProtocolPolicyAction,
  type ProtocolPolicyActionId,
} from '@/features/protocol/protocol-policy';
import { ProtocolSettingsActionSheet } from '@/features/protocol/protocol-settings-action-sheet';
import { ProtocolSettingsSheet } from '@/features/protocol/protocol-settings-sheet';
import { protocolStakeModeVerb } from '@/features/protocol/protocol-stake-amount';
import { ProtocolStakeSheet } from '@/features/protocol/protocol-stake-sheet';
import {
  buildProtocolDelegationPlan,
  prepareProtocolDelegation,
  undelegateProtocolStake,
  withdrawProtocolStake,
} from '@/features/protocol/protocol-staking';
import {
  getProtocolDaoConfig,
  getProtocolGovernanceEligibility,
} from '@/features/protocol/protocol-eligibility';
import type {
  ProtocolApplication,
  ProtocolDaoAction,
  ProtocolDaoPolicy,
} from '@/features/protocol/types';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { emptyCopy } from '@/lib/empty-copy';
import {
  PROTOCOL_FAMILY_PARAM,
  PROTOCOL_PROPOSAL_PARAM,
  PROTOCOL_SEARCH_PARAM,
  PROTOCOL_STATUS_PARAM,
  daoPortfolioPath,
  parseProtocolFeedStatus,
  parseProtocolProposalId,
  parseProtocolSearchQuery,
  type ProtocolFeedStatusFilter,
} from '@/lib/app-routes';
import {
  txToastGovError,
  txToastGovPending,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';
import { replaceBrowserUrl } from '@/lib/sync-browser-url-query';
import {
  bumpDaoWorkspacePrefetch,
  readDaoFeedCache,
  writeDaoFeedCache,
} from '@/lib/dao-workspace-prefetch';
import { invalidateDaoPortfolioFaceCaches } from '@/lib/invalidate-dao-portfolio-face';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
} from '@/lib/wallet-errors';

/** Below page drawer (48) + launcher (60) so dock actions aren’t buried. */
const PROPOSALS_PAGE_Z = 45;
const POST_ACTION_REFRESH_MS = 2_000;
const POST_ACTION_REFRESH_WINDOW_MS = 20_000;
/** Live filter while typing — same cadence as Market. */
const SEARCH_DEBOUNCE_MS = 300;

/** Soft feed often returns a new object with the same facts — keep the ref. */
export function retainProtocolDaoPolicy(
  prev: ProtocolDaoPolicy | null,
  next: ProtocolDaoPolicy | null | undefined
): ProtocolDaoPolicy | null {
  if (next == null) return prev;
  if (prev == null || prev === next) return next;
  try {
    return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
  } catch {
    return next;
  }
}

/** Tool the Manage sheet can ask `DaoWorkspacePanel` to open. */
export type DaoWorkspaceTool = 'propose' | 'stake' | 'settings' | 'info' | null;

function daoVoteButtonLabel(
  action: ProtocolDaoAction,
  proposalStatus: string | null | undefined
): string {
  switch (action) {
    case 'VoteApprove':
      return 'Approve';
    case 'VoteReject':
      return 'Reject';
    case 'VoteRemove':
      return 'Remove';
    case 'Finalize':
      return proposalStatus === 'Failed' ? 'Retry' : 'Finalize';
  }
}

/**
 * Embeddable governance + treasury feed for a single DAO — the Protocol
 * experience, minus the board rail, for use inside DAO portfolios.
 */
export function DaoWorkspacePanel({
  daoAccountId,
  hideTools = false,
  toolsHostOnly = false,
  canPropose = false,
  toolRequest = null,
  onToolRequestHandled,
  onToolsHostClose,
  onToolsHostClosed,
  sheet = null,
}: {
  daoAccountId: string;
  /** When true, hide Propose/Stake/Settings/Info tool chips (Manage sheet owns them). */
  hideTools?: boolean;
  /**
   * Mount tool sheets only (no proposals feed / mood page). Used when Manage
   * opens Propose / Stake / Settings / Info from the portfolio face.
   */
  toolsHostOnly?: boolean;
  /** Viewer may create proposals — dock Propose on the mood page. */
  canPropose?: boolean;
  /** Parent Manage sheet requests opening a tool. */
  toolRequest?: DaoWorkspaceTool;
  onToolRequestHandled?: () => void;
  /** Fired when a tools-host session ends (all tool sheets closed). */
  onToolsHostClose?: () => void;
  /** Fired when the closing tool sheet has finished its exit animation. */
  onToolsHostClosed?: () => void;
  /** Portfolio proposals mood page — search + filter rails live in the header. */
  sheet?: {
    open: boolean;
    onRequestClose: () => void;
    onClosed?: () => void;
    title?: string;
    subtitle?: string;
    closeAriaLabel?: string;
    zIndex?: number;
    className?: string;
    contentClassName?: string;
  } | null;
}) {
  const titleId = useId();
  const pageMood = useDaoPageMood(daoAccountId, Boolean(sheet?.open));
  const searchParams = useSearchParams();
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<ProtocolFeedStatusFilter>(
    () => parseProtocolFeedStatus(searchParams.get(PROTOCOL_STATUS_PARAM))
  );
  const [familyFilter, setFamilyFilter] = useState<ProtocolProposalFamily>(() =>
    parseProtocolProposalFamily(searchParams.get(PROTOCOL_FAMILY_PARAM))
  );
  const [searchQuery, setSearchQuery] = useState(() =>
    parseProtocolSearchQuery(searchParams.get(PROTOCOL_SEARCH_PARAM))
  );
  const [votedOnly, setVotedOnly] = useState(false);
  const [focusedProposalId, setFocusedProposalId] = useState<number | null>(
    () =>
      parseProtocolProposalId(
        typeof window !== 'undefined'
          ? liveDaoProposalsSearchParams().get(PROTOCOL_PROPOSAL_PARAM)
          : searchParams.get(PROTOCOL_PROPOSAL_PARAM)
      )
  );
  const { accountId, isConnected, connect, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const face = useMatchingDaoFaceEligibility(daoAccountId);
  const loadFreshEligibility = useCallback(
    async (signerId: string) => {
      const fromFace = await face?.refresh({ fresh: true });
      if (fromFace) return fromFace;
      return getProtocolGovernanceEligibility(signerId, daoAccountId, {
        fresh: true,
      });
    },
    [daoAccountId, face]
  );

  const cachedFeed = readDaoFeedCache(daoAccountId);
  const [applications, setApplications] = useState<ProtocolApplication[]>(() =>
    overlayConfirmedProtocolApplications(
      daoAccountId,
      cachedFeed?.applications ?? []
    )
  );
  const [daoPolicy, setDaoPolicy] = useState<ProtocolDaoPolicy | null>(
    () => cachedFeed?.daoPolicy ?? null
  );
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(
    () => (cachedFeed ? 'ready' : 'loading')
  );
  const [feedSyncing, setFeedSyncing] = useState(() =>
    Boolean(cachedFeed?.syncing)
  );
  const [configSettled, setConfigSettled] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionAppId, setActionAppId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<ProtocolDaoAction | null>(
    null
  );
  const [confirmedVotePulse, setConfirmedVotePulse] = useState<{
    proposalId: number;
    action: Extract<
      ProtocolDaoAction,
      'VoteApprove' | 'VoteReject' | 'VoteRemove'
    >;
  } | null>(null);
  const [proposeKindOpen, setProposeKindOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<ProtocolCreateKind>(
    () => readLastProtocolCreateKind() ?? 'signal'
  );
  const [stakeOpen, setStakeOpen] = useState(false);
  const [settingsActionOpen, setSettingsActionOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsAction, setSettingsAction] = useState<ProtocolPolicyActionId>(
    () => readLastProtocolPolicyAction(daoAccountId) ?? 'update_vote_policy'
  );
  const [infoOpen, setInfoOpen] = useState(false);
  const [toolsHostSession, setToolsHostSession] = useState(false);
  const [toolSheetExitEpoch, setToolSheetExitEpoch] = useState(0);
  const [createPending, setCreatePending] = useState(false);
  const [stakePending, setStakePending] = useState(false);
  const [settingsPending, setSettingsPending] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [focusHandled, setFocusHandled] = useState<number | null>(null);
  const [searchDraft, setSearchDraft] = useState(searchQuery);
  const [visibleCount, setVisibleCount] = useState(PROTOCOL_FEED_PAGE_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const savedListScrollRef = useRef<number | null>(null);
  const useHeaderChrome = sheet != null && !toolsHostOnly;

  // Set in the replace click, read on that render, cleared after paint so
  // the next dismiss keeps the sheet mounted and plays the close slide.
  const skipExitRef = useRef(false);
  const manageToolsOpenRef = useRef(false);

  const closeAllSheets = useCallback(() => {
    setProposeKindOpen(false);
    setCreateOpen(false);
    setStakeOpen(false);
    setSettingsActionOpen(false);
    setSettingsOpen(false);
    setInfoOpen(false);
  }, []);

  const manageToolsOpen =
    proposeKindOpen ||
    createOpen ||
    stakeOpen ||
    settingsActionOpen ||
    settingsOpen ||
    infoOpen;
  manageToolsOpenRef.current = manageToolsOpen;

  const openReplacing = useCallback(
    (openNext: () => void) => {
      const replacing = manageToolsOpen;
      skipExitRef.current = replacing;
      closeAllSheets();
      if (replacing) replaceSheet();
      openNext();
    },
    [closeAllSheets, manageToolsOpen]
  );

  useEffect(() => {
    skipExitRef.current = false;
  });

  const showTool = (open: boolean) => !skipExitRef.current || open;

  const openProposeFromDock = useCallback(() => {
    openReplacing(() => setProposeKindOpen(true));
  }, [openReplacing]);

  useRegisterComposeAction(
    sheet?.open && !toolsHostOnly && canPropose ? openProposeFromDock : null,
    'propose'
  );

  useEffect(() => {
    setSearchDraft(searchQuery);
  }, [searchQuery]);

  /**
   * Filters follow the live address bar (replaceState does not update Next
   * searchParams). Detail focus is session-owned: card open / raise / dock Back
   * write it; URL is a projection. Cold open + popstate may adopt from URL —
   * searchParams churn must never clear an open detail.
   */
  const syncFiltersFromLiveUrl = useCallback(() => {
    const params = liveDaoProposalsSearchParams();
    setStatusFilter(parseProtocolFeedStatus(params.get(PROTOCOL_STATUS_PARAM)));
    setFamilyFilter(
      parseProtocolProposalFamily(params.get(PROTOCOL_FAMILY_PARAM))
    );
    setSearchQuery(parseProtocolSearchQuery(params.get(PROTOCOL_SEARCH_PARAM)));
  }, []);

  const adoptDetailFromLiveUrl = useCallback(() => {
    const fromUrl = parseProtocolProposalId(
      liveDaoProposalsSearchParams().get(PROTOCOL_PROPOSAL_PARAM)
    );
    if (fromUrl != null) {
      setFocusedProposalId(fromUrl);
    }
  }, []);

  const syncFeedFromLiveUrl = useCallback(() => {
    syncFiltersFromLiveUrl();
    setFocusedProposalId(
      parseProtocolProposalId(
        liveDaoProposalsSearchParams().get(PROTOCOL_PROPOSAL_PARAM)
      )
    );
  }, [syncFiltersFromLiveUrl]);

  useEffect(() => {
    syncFiltersFromLiveUrl();
    adoptDetailFromLiveUrl();
  }, [searchParams, syncFiltersFromLiveUrl, adoptDetailFromLiveUrl]);

  useEffect(() => {
    if (!sheet?.open) return;
    syncFiltersFromLiveUrl();
    adoptDetailFromLiveUrl();
  }, [sheet?.open, syncFiltersFromLiveUrl, adoptDetailFromLiveUrl]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('popstate', syncFeedFromLiveUrl);
    return () => window.removeEventListener('popstate', syncFeedFromLiveUrl);
  }, [syncFeedFromLiveUrl]);

  useEffect(() => {
    queueMicrotask(() => {
      setVisibleCount(PROTOCOL_FEED_PAGE_SIZE);
    });
  }, [daoAccountId, statusFilter, familyFilter, searchQuery, votedOnly]);

  useEffect(() => {
    setVotedOnly(false);
  }, [daoAccountId]);

  const actionApplication = useMemo(
    () => applications.find((row) => row.app_id === actionAppId) ?? null,
    [applications, actionAppId]
  );

  const softExpired = useCallback(
    (application: ProtocolApplication) =>
      isProtocolApplicationSoftExpired(application, daoPolicy, nowMs),
    [daoPolicy, nowMs]
  );

  const statusCounts = useMemo(
    () =>
      countProtocolApplicationsByStatus(applications, {
        isSoftExpired: softExpired,
        searchQuery,
        family: familyFilter,
      }),
    [applications, softExpired, searchQuery, familyFilter]
  );

  const familyCounts = useMemo(
    () =>
      countProtocolApplicationsByFamily(applications, {
        isSoftExpired: softExpired,
        searchQuery,
        status: statusFilter,
      }),
    [applications, softExpired, searchQuery, statusFilter]
  );

  const votedCount = useMemo(
    () =>
      filterProtocolApplications(applications, statusFilter, {
        isSoftExpired: softExpired,
        searchQuery,
        family: familyFilter,
        votedOnly: true,
        accountId,
      }).length,
    [
      applications,
      statusFilter,
      softExpired,
      searchQuery,
      familyFilter,
      accountId,
    ]
  );

  const drawerBody = useMemo(
    () =>
      resolveProposalDrawerBody({
        feedState: loadState,
        syncing: feedSyncing,
        hasPolicy: daoPolicy != null,
        configSettled,
        applications,
        status: statusFilter,
        searchQuery,
        family: familyFilter,
        votedOnly,
        accountId,
        isSoftExpired: softExpired,
      }),
    [
      loadState,
      feedSyncing,
      daoPolicy,
      configSettled,
      applications,
      statusFilter,
      searchQuery,
      familyFilter,
      votedOnly,
      accountId,
      softExpired,
    ]
  );

  const filteredApplications = useMemo(
    () =>
      drawerBody.state === 'ready'
        ? sortProtocolApplicationsForFeed(drawerBody.applications)
        : [],
    [drawerBody]
  );

  const { visibleItems: paintedApplications, hasMore: hasMorePainted } =
    useMemo(
      () => getVisibleProtocolBatch(filteredApplications, visibleCount),
      [filteredApplications, visibleCount]
    );

  const proposalListHostRef = useRef<HTMLDivElement>(null);
  const proposalKeys = useMemo(
    () => paintedApplications.map((application) => String(application.app_id)),
    [paintedApplications]
  );
  const {
    windowed: proposalsWindowed,
    start: proposalsStart,
    end: proposalsEnd,
    topSpacer: proposalsTopSpacer,
    bottomSpacer: proposalsBottomSpacer,
    registerRow: registerProposalRow,
  } = useFeedWindow({
    keys: proposalKeys,
    hostRef: proposalListHostRef,
    anchorQuery: SECONDARY_ANCHOR_QUERY,
    estimate: 240,
  });

  const loadMorePainted = useCallback(() => {
    setVisibleCount((count) =>
      Math.min(count + PROTOCOL_FEED_PAGE_SIZE, filteredApplications.length)
    );
  }, [filteredApplications.length]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreSentinelRef,
    enabled: hasMorePainted && loadState === 'ready',
    onIntersect: loadMorePainted,
    // Same lead as home — paint the next batch before the footer hits the fold.
    rootMargin: '1400px 0px',
  });

  const feedEndSummary =
    !hasMorePainted && filteredApplications.length > PROTOCOL_FEED_PAGE_SIZE
      ? searchQuery.trim()
        ? `All ${filteredApplications.length} ${filteredApplications.length === 1 ? 'result' : 'results'}`
        : `All ${filteredApplications.length} proposals`
      : null;

  const buildDaoHref = useCallback(
    (opts?: {
      status?: ProtocolFeedStatusFilter | null;
      family?: ProtocolProposalFamily | null;
      proposal?: number | null;
      q?: string | null;
    }) =>
      daoPortfolioPath(daoAccountId, {
        status: opts?.status === undefined ? statusFilter : opts.status,
        family: opts?.family === undefined ? familyFilter : opts.family,
        proposal:
          opts?.proposal === undefined ? focusedProposalId : opts.proposal,
        q: opts?.q === undefined ? searchQuery : opts.q,
      }),
    [daoAccountId, statusFilter, familyFilter, focusedProposalId, searchQuery]
  );

  const navigateToProposalDetail = useCallback(
    (proposalId: number) => {
      const scrollRoot = scrollRootRef.current;
      if (scrollRoot) {
        savedListScrollRef.current = scrollRoot.scrollTop;
      }
      setFocusedProposalId(proposalId);
      replaceBrowserUrl(
        daoPortfolioPath(daoAccountId, {
          status: statusFilter,
          family: familyFilter,
          proposal: proposalId,
          q: searchQuery,
        })
      );
    },
    [daoAccountId, statusFilter, familyFilter, searchQuery]
  );

  const clearProposalDetail = useCallback(() => {
    setFocusedProposalId(null);
    replaceBrowserUrl(
      daoPortfolioPath(daoAccountId, {
        status: statusFilter,
        family: familyFilter,
        proposal: null,
        q: searchQuery,
      })
    );
  }, [daoAccountId, statusFilter, familyFilter, searchQuery]);

  const requestCloseSheet = sheet?.onRequestClose;
  const handleSheetBack = useCallback(() => {
    if (focusedProposalId != null) {
      clearProposalDetail();
      return;
    }
    requestCloseSheet?.();
  }, [clearProposalDetail, focusedProposalId, requestCloseSheet]);

  const detailApplication = useMemo(() => {
    if (focusedProposalId == null) return null;
    return findProtocolApplicationByProposalId(applications, focusedProposalId);
  }, [applications, focusedProposalId]);

  const inProposalDetail = focusedProposalId != null;

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (resolveKnownBoardForDaoAccount(daoAccountId) == null) {
      rememberCommunityDao(daoAccountId);
    }
  }, [daoAccountId]);

  useEffect(() => {
    softIndexDaoMemberships(daoAccountId);
  }, [daoAccountId]);

  const loadFeed = useCallback(
    async (opts?: { soft?: boolean }) => {
      let soft = Boolean(opts?.soft);
      const cached = readDaoFeedCache(daoAccountId);
      if (!soft && cached) {
        setApplications((current) =>
          hydrateRemovedFromChainPolicySnapshots(
            overlayConfirmedProtocolApplications(
              daoAccountId,
              mergeProtocolFeedApplications(current, cached.applications)
            ),
            daoAccountId,
            cached.daoPolicy
          )
        );
        setDaoPolicy((prev) => retainProtocolDaoPolicy(prev, cached.daoPolicy));
        setFeedSyncing(Boolean(cached.syncing));
        setLoadState('ready');
        setLoadError(null);
        soft = true;
      } else if (!soft) {
        setLoadState((prev) => (prev === 'ready' ? prev : 'loading'));
      }
      if (!soft) setLoadError(null);
      try {
        const feed = await fetchProtocolFeed(daoAccountId, 'protocol');
        writeDaoFeedCache(daoAccountId, feed);
        setApplications((current) =>
          hydrateRemovedFromChainPolicySnapshots(
            overlayConfirmedProtocolApplications(
              daoAccountId,
              mergeProtocolFeedApplications(current, feed.applications)
            ),
            daoAccountId,
            feed.daoPolicy
          )
        );
        setDaoPolicy((prev) => retainProtocolDaoPolicy(prev, feed.daoPolicy));
        setFeedSyncing(Boolean(feed.syncing));
        setLoadState('ready');

        if (accountId && feed.daoPolicy) {
          const roleNames = (feed.daoPolicy.roles ?? [])
            .filter((role) =>
              daoRoleGroupMembers(role).some(
                (member) =>
                  member.trim().toLowerCase() === accountId.trim().toLowerCase()
              )
            )
            .map((role) => role.name?.trim() ?? '')
            .filter(Boolean);
          if (
            roleNames.length > 0 ||
            isProtocolDaoGroupMember(feed.daoPolicy, accountId)
          ) {
            rememberOptimisticMyDao({
              daoAccountId,
              roleNames: roleNames.length > 0 ? roleNames : ['member'],
            });
          }
        }
      } catch (error) {
        if (!soft) {
          setLoadState('error');
          setLoadError(
            error instanceof Error ? error.message : 'Could not load proposals.'
          );
        }
      }
    },
    [accountId, daoAccountId]
  );

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Policy often lands after a Removed stub — freeze the council before the
  // next paint so 2/2 never flashes as 1/1.
  useEffect(() => {
    if (!daoPolicy?.roles?.length) return;
    setApplications((current) => {
      const next = hydrateRemovedFromChainPolicySnapshots(
        current,
        daoAccountId,
        daoPolicy
      );
      if (next === current) return current;
      const cached = readDaoFeedCache(daoAccountId);
      if (cached) {
        writeDaoFeedCache(daoAccountId, {
          ...cached,
          applications: next,
          daoPolicy: retainProtocolDaoPolicy(cached.daoPolicy, daoPolicy),
        });
      }
      return next;
    });
  }, [daoAccountId, daoPolicy]);

  useEffect(() => {
    let cancelled = false;
    setConfigSettled(false);
    void getProtocolDaoConfig(daoAccountId).finally(() => {
      if (!cancelled) setConfigSettled(true);
    });
    return () => {
      cancelled = true;
    };
  }, [daoAccountId]);

  const drawerContentReady = proposalDrawerContentReady({
    feedState: loadState,
    syncing: feedSyncing,
    hasPolicy: daoPolicy != null,
    configSettled,
  });
  const showColdSkeleton = !drawerContentReady && loadState !== 'error';

  useEffect(() => {
    if (!feedSyncing || loadState !== 'ready') return;
    const timer = window.setInterval(() => {
      void loadFeed({ soft: true });
    }, 1600);
    return () => {
      window.clearInterval(timer);
    };
  }, [feedSyncing, loadFeed, loadState]);

  useEffect(() => {
    queueMicrotask(() => {
      setFocusHandled(null);
    });
  }, [focusedProposalId, daoAccountId]);

  useEffect(() => {
    if (
      loadState !== 'ready' ||
      focusedProposalId == null ||
      focusHandled === focusedProposalId
    ) {
      return;
    }

    const match = findProtocolApplicationByProposalId(
      applications,
      focusedProposalId
    );
    if (!match) {
      // Proposal may be filtered out of "open" / family — widen once.
      if (statusFilter !== 'all' || familyFilter !== 'all') {
        setStatusFilter('all');
        setFamilyFilter('all');
        replaceBrowserUrl(
          daoPortfolioPath(daoAccountId, {
            status: 'all',
            family: 'all',
            proposal: focusedProposalId,
            q: searchQuery,
          })
        );
        return;
      }
      setFocusHandled(focusedProposalId);
      return;
    }

    const paintedIndex = filteredApplications.findIndex(
      (row) => row.app_id === match.app_id
    );
    if (paintedIndex >= 0) {
      setVisibleCount((count) => Math.max(count, paintedIndex + 1));
    }
    setFocusHandled(focusedProposalId);
  }, [
    loadState,
    focusedProposalId,
    focusHandled,
    applications,
    filteredApplications,
    statusFilter,
    familyFilter,
    searchQuery,
    daoAccountId,
  ]);

  const scrolledFocusRef = useRef<number | null>(null);
  useEffect(() => {
    scrolledFocusRef.current = null;
  }, [focusedProposalId, daoAccountId]);

  useEffect(() => {
    if (
      focusedProposalId == null ||
      focusHandled !== focusedProposalId ||
      loadState !== 'ready' ||
      scrolledFocusRef.current === focusedProposalId
    ) {
      return;
    }
    const painted = paintedApplications.some((row) => {
      const id =
        resolveLiveProposal(row)?.id ??
        row.governance_proposal?.proposal_id ??
        null;
      return id === focusedProposalId;
    });
    if (!painted) return;

    scrolledFocusRef.current = focusedProposalId;
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`protocol-proposal-${focusedProposalId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusHandled, focusedProposalId, loadState, paintedApplications]);

  useEffect(() => {
    if (focusedProposalId != null) return;
    const savedScrollTop = savedListScrollRef.current;
    if (savedScrollTop == null) return;
    savedListScrollRef.current = null;
    const scrollRoot = scrollRootRef.current;
    if (!scrollRoot) return;
    const frame = window.requestAnimationFrame(() => {
      scrollRoot.scrollTop = savedScrollTop;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusedProposalId, loadState, paintedApplications.length]);

  const navigateStatus = useCallback(
    (nextStatus: ProtocolFeedStatusFilter) => {
      setStatusFilter(nextStatus);
      replaceBrowserUrl(
        daoPortfolioPath(daoAccountId, {
          status: nextStatus,
          family: familyFilter,
          proposal: focusedProposalId,
          q: searchQuery,
        })
      );
    },
    [daoAccountId, familyFilter, focusedProposalId, searchQuery]
  );

  const toggleVoted = useCallback(() => {
    setVotedOnly((current) => !current);
  }, []);

  const navigateFamily = useCallback(
    (nextFamily: ProtocolProposalFamily) => {
      setFamilyFilter(nextFamily);
      replaceBrowserUrl(
        daoPortfolioPath(daoAccountId, {
          status: statusFilter,
          family: nextFamily,
          proposal: focusedProposalId,
          q: searchQuery,
        })
      );
    },
    [daoAccountId, statusFilter, focusedProposalId, searchQuery]
  );

  const commitSearch = useCallback(
    (nextQuery: string) => {
      const trimmed = nextQuery.trim();
      setSearchQuery(trimmed);
      replaceBrowserUrl(
        daoPortfolioPath(daoAccountId, {
          status: statusFilter,
          family: familyFilter,
          proposal: focusedProposalId,
          q: trimmed || null,
        })
      );
    },
    [daoAccountId, statusFilter, familyFilter, focusedProposalId]
  );

  // Live search — debounce URL + filter commit while typing (Market recipe).
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === searchQuery.trim()) return;
    const delay = trimmed.length === 0 ? 0 : SEARCH_DEBOUNCE_MS;
    const id = window.setTimeout(() => {
      commitSearch(searchDraft);
    }, delay);
    return () => window.clearTimeout(id);
  }, [searchDraft, searchQuery, commitSearch]);

  const mergeProposal = useCallback(
    (
      appId: string,
      nextProposal: NonNullable<ReturnType<typeof resolveLiveProposal>>
    ) => {
      const confirmed = overlayConfirmedProtocolProposal(
        daoAccountId,
        nextProposal
      );
      setApplications((current) => {
        const proposalId = confirmed.id ?? nextProposal.id ?? null;
        const matched = current.some(
          (row) =>
            row.app_id === appId ||
            (proposalId != null &&
              protocolApplicationProposalId(row) === proposalId)
        );
        if (!matched) {
          return overlayConfirmedProtocolApplications(
            daoAccountId,
            upsertProtocolProposalApplication(current, confirmed, daoAccountId)
          );
        }
        return overlayConfirmedProtocolApplications(
          daoAccountId,
          current.map((row) => {
            const rowProposalId = protocolApplicationProposalId(row);
            if (row.app_id !== appId && rowProposalId !== proposalId) {
              return row;
            }
            const gp = row.governance_proposal;
            const previousSnapshot = gp?.snapshot ?? null;
            const mergedSnapshot = mergeProtocolProposalSnapshot(
              resolveLiveProposal(row) ?? previousSnapshot,
              confirmed
            );
            if (!mergedSnapshot) return row;
            return applyProtocolProposalSnapshot(row, mergedSnapshot);
          })
        );
      });
    },
    [daoAccountId]
  );

  const markProposalRemovedFromChain = useCallback(
    (appId: string, proposalId: number) => {
      setApplications((current) => {
        const match =
          current.find((row) => row.app_id === appId) ??
          findProtocolApplicationByProposalId(current, proposalId);
        if (!match) {
          const placeholder = buildProtocolRemovedFromChainApplication(
            proposalId,
            daoAccountId,
            null,
            daoPolicy
          );
          const snapshot = placeholder.governance_proposal?.snapshot;
          if (snapshot) {
            recordConfirmedProtocolProposal(daoAccountId, snapshot);
          }
          return overlayConfirmedProtocolApplications(daoAccountId, [
            placeholder,
            ...current,
          ]);
        }
        // Chain missing (`get_proposal` null) means Sputnik pruned a Removed
        // proposal — even if indexer/HMR already rewound the row to In review.
        if (match.protocol_target_method?.trim().toLowerCase() === 'removed') {
          return current;
        }
        // Prefer locked optimistic ballots over a thin in-memory row so a
        // decisive Remove is not frozen as 1-of-N when the second seat already
        // confirmed locally.
        const prior = overlayConfirmedProtocolApplication(daoAccountId, match);
        const placeholder = buildProtocolRemovedFromChainApplication(
          proposalId,
          daoAccountId,
          prior,
          daoPolicy
        );
        const snapshot = placeholder.governance_proposal?.snapshot;
        if (snapshot) {
          recordConfirmedProtocolProposal(daoAccountId, snapshot);
        }
        const next = overlayConfirmedProtocolApplications(
          daoAccountId,
          current.map((row) =>
            row.app_id === match.app_id ||
            protocolApplicationProposalId(row) === proposalId
              ? placeholder
              : row
          )
        );
        const cached = readDaoFeedCache(daoAccountId);
        if (cached) {
          writeDaoFeedCache(daoAccountId, {
            ...cached,
            applications: next,
          });
        }
        return next;
      });
    },
    [daoAccountId, daoPolicy]
  );

  const refreshProposalLive = useCallback(
    async (appId: string, proposalId: number) => {
      const refreshed = await fetchProtocolProposal({
        daoAccountId,
        proposalId,
        live: true,
      });
      if (refreshed.proposal) {
        mergeProposal(appId, refreshed.proposal);
      } else {
        // Pruned after Remove — lock a placeholder so feed lag cannot rewind.
        markProposalRemovedFromChain(appId, proposalId);
      }
      if (refreshed.daoPolicy) {
        setDaoPolicy((prev) =>
          retainProtocolDaoPolicy(prev, refreshed.daoPolicy)
        );
      }
      return refreshed.proposal;
    },
    [daoAccountId, markProposalRemovedFromChain, mergeProposal]
  );

  /** Live-check open rows once — pruned Removed ids must not stay In review. */
  const detailLiveKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (focusedProposalId == null) {
      detailLiveKeyRef.current = null;
      return;
    }
    const key = `${daoAccountId.trim().toLowerCase()}::${focusedProposalId}`;
    if (detailLiveKeyRef.current === key) return;
    detailLiveKeyRef.current = key;
    void refreshProposalLive(
      buildProtocolProposalAppId(focusedProposalId),
      focusedProposalId
    ).catch(() => {
      // Detail still paints the snapshot. The next open retries.
    });
  }, [daoAccountId, focusedProposalId, refreshProposalLive]);

  const prunedCheckedRef = useRef(new Set<string>());
  useEffect(() => {
    prunedCheckedRef.current = new Set();
  }, [daoAccountId]);

  useEffect(() => {
    if (loadState !== 'ready') return;
    let cancelled = false;
    const candidates = applications
      .filter((row) => {
        const proposalId = protocolApplicationProposalId(row);
        if (proposalId == null) return false;
        const key = `${daoAccountId.trim().toLowerCase()}::${proposalId}`;
        if (prunedCheckedRef.current.has(key)) return false;
        if (isProtocolRemovedFromChainPlaceholder(row)) {
          prunedCheckedRef.current.add(key);
          return false;
        }
        const live = resolveLiveProposal(row);
        return live != null && !isTerminalProtocolProposalStatus(live.status);
      })
      .slice(0, 25);

    void (async () => {
      for (const row of candidates) {
        if (cancelled) return;
        const proposalId = protocolApplicationProposalId(row);
        if (proposalId == null) continue;
        const key = `${daoAccountId.trim().toLowerCase()}::${proposalId}`;
        prunedCheckedRef.current.add(key);
        try {
          const refreshed = await fetchProtocolProposal({
            daoAccountId,
            proposalId,
            live: true,
          });
          if (!refreshed.proposal && !cancelled) {
            markProposalRemovedFromChain(row.app_id, proposalId);
          }
        } catch {
          // Best-effort prune reconcile.
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applications, daoAccountId, loadState, markProposalRemovedFromChain]);

  const portfolioFaceRefreshIdsRef = useRef<Set<number>>(new Set());

  const refreshPortfolioFaceIfApproved = useCallback(
    (
      proposalId: number | null | undefined,
      status: string | null | undefined
    ) => {
      if (proposalId == null || status !== 'Approved') return;
      if (portfolioFaceRefreshIdsRef.current.has(proposalId)) return;
      portfolioFaceRefreshIdsRef.current.add(proposalId);
      invalidateDaoPortfolioFaceCaches(daoAccountId);
      router.refresh();
    },
    [daoAccountId, router]
  );

  const schedulePostActionProposalRefresh = useCallback(
    (appId: string, proposalId: number) => {
      const refreshUntil = Date.now() + POST_ACTION_REFRESH_WINDOW_MS;

      const tick = async () => {
        try {
          const proposal = await refreshProposalLive(appId, proposalId);
          if (proposal) {
            refreshPortfolioFaceIfApproved(proposalId, proposal.status);
            if (isTerminalProtocolProposalStatus(proposal.status)) {
              return;
            }
          }
        } catch {
          // Best-effort live sync after wallet confirm.
        }

        if (Date.now() < refreshUntil) {
          window.setTimeout(() => {
            void tick();
          }, POST_ACTION_REFRESH_MS);
        }
      };

      void tick();
    },
    [refreshPortfolioFaceIfApproved, refreshProposalLive]
  );

  const adoptLiveProposal = useCallback(
    (proposal: NonNullable<ReturnType<typeof resolveLiveProposal>>) => {
      setApplications((current) =>
        upsertProtocolProposalApplication(current, proposal, daoAccountId)
      );
    },
    [daoAccountId]
  );

  const landOnSubmittedProposal = useCallback(
    async (proposalId: number | null) => {
      closeAllSheets();
      if (proposalId == null) {
        openDaoSubmittedProposal(daoAccountId, null);
        bumpDaoWorkspacePrefetch(daoAccountId);
        void loadFeed();
        return;
      }

      setFocusedProposalId(proposalId);
      openDaoSubmittedProposal(daoAccountId, proposalId);

      try {
        const refreshed = await fetchProtocolProposal({
          daoAccountId,
          proposalId,
          live: true,
        });
        if (refreshed.proposal) {
          adoptLiveProposal(refreshed.proposal);
        } else {
          markProposalRemovedFromChain(
            buildProtocolProposalAppId(proposalId),
            proposalId
          );
        }
        if (refreshed.daoPolicy) {
          setDaoPolicy((prev) =>
            retainProtocolDaoPolicy(prev, refreshed.daoPolicy)
          );
        }
      } catch {
        // Best-effort — detail shell can show until feed/indexer catches up.
      }

      bumpDaoWorkspacePrefetch(daoAccountId);
      void loadFeed();
    },
    [
      adoptLiveProposal,
      closeAllSheets,
      daoAccountId,
      loadFeed,
      markProposalRemovedFromChain,
    ]
  );

  useEffect(() => {
    ensureProtocolProposalEventSource(daoAccountId);
    return subscribeProtocolProposalUpdates((proposalId) => {
      void fetchProtocolProposal({
        daoAccountId,
        proposalId,
        live: true,
      })
        .then((refreshed) => {
          if (!refreshed.proposal) {
            setApplications((current) => {
              const match = findProtocolApplicationByProposalId(
                current,
                proposalId
              );
              if (!match || isProtocolRemovedFromChainPlaceholder(match)) {
                return current;
              }
              const prior = overlayConfirmedProtocolApplication(
                daoAccountId,
                match
              );
              const placeholder = buildProtocolRemovedFromChainApplication(
                proposalId,
                daoAccountId,
                prior,
                daoPolicy
              );
              const snapshot = placeholder.governance_proposal?.snapshot;
              if (snapshot) {
                recordConfirmedProtocolProposal(daoAccountId, snapshot);
              }
              return overlayConfirmedProtocolApplications(
                daoAccountId,
                current.map((row) =>
                  row.app_id === match.app_id ? placeholder : row
                )
              );
            });
            return;
          }
          setApplications((current) => {
            const match = findProtocolApplicationByProposalId(
              current,
              proposalId
            );
            if (!match) return current;
            const confirmed = overlayConfirmedProtocolProposal(
              daoAccountId,
              refreshed.proposal!
            );
            return overlayConfirmedProtocolApplications(
              daoAccountId,
              current.map((row) => {
                if (row.app_id !== match.app_id) return row;
                const previousSnapshot =
                  row.governance_proposal?.snapshot ?? null;
                const mergedSnapshot = mergeProtocolProposalSnapshot(
                  resolveLiveProposal(row) ?? previousSnapshot,
                  confirmed
                );
                if (!mergedSnapshot) return row;
                return applyProtocolProposalSnapshot(row, mergedSnapshot);
              })
            );
          });
          if (refreshed.daoPolicy) {
            setDaoPolicy((prev) =>
              retainProtocolDaoPolicy(prev, refreshed.daoPolicy)
            );
          }
          refreshPortfolioFaceIfApproved(
            proposalId,
            overlayConfirmedProtocolProposal(daoAccountId, refreshed.proposal)
              .status
          );
        })
        .catch(() => {
          // Best-effort live patch.
        });
    });
  }, [daoAccountId, daoPolicy, refreshPortfolioFaceIfApproved]);

  const handleAct = useCallback(
    async (action: ProtocolDaoAction) => {
      if (!actionApplication) return;
      const proposal = resolveLiveProposal(actionApplication);
      const proposalId =
        proposal?.id ?? actionApplication.governance_proposal?.proposal_id;
      if (!proposal || proposalId == null) {
        setTxResult({
          type: 'error',
          msg: 'Proposal is missing on-chain data.',
        });
        return;
      }
      if (!isConnected) {
        await connect();
        return;
      }

      const label = actionLabel(action);
      setPendingAction(action);
      try {
        const fresh = await fetchProtocolProposal({
          daoAccountId,
          proposalId,
          live: true,
        });
        if (!fresh.proposal) {
          markProposalRemovedFromChain(actionApplication.app_id, proposalId);
          setTxResult({
            type: 'error',
            msg: PROPOSAL_REMOVED_ON_CHAIN_MESSAGE,
          });
          return;
        }
        if (fresh.proposal.status !== proposal.status) {
          mergeProposal(actionApplication.app_id, fresh.proposal);
          setTxResult({
            type: 'error',
            msg: PROPOSAL_STATUS_CHANGED_MESSAGE,
          });
          return;
        }
        mergeProposal(actionApplication.app_id, fresh.proposal);

        const { accountId: signerId, wallet } = await getSigningWallet();
        const txHashes = await actOnProtocolProposal({
          wallet,
          accountId: signerId,
          daoAccountId,
          proposalId,
          action,
          proposalKind: fresh.proposal.kind,
        });

        const confirmed = await trackTransaction({
          txHashes,
          submittedMessage: txToastGovPending.actionSubmitted(label),
          successMessage: txToastGovSuccess.actionConfirmed(label),
          failureMessage: txToastGovError.actionFailed(label),
        });
        if (!confirmed) return;

        setActionAppId(null);

        const voteChoice =
          action === 'VoteApprove'
            ? ('Approve' as const)
            : action === 'VoteReject'
              ? ('Reject' as const)
              : action === 'VoteRemove'
                ? ('Remove' as const)
                : null;

        if (voteChoice) {
          const live = resolveLiveProposal(actionApplication);
          if (live) {
            const optimistic = applyOptimisticVote(
              live,
              signerId,
              voteChoice,
              daoPolicy
            );
            recordConfirmedProtocolProposal(daoAccountId, optimistic);
            mergeProposal(actionApplication.app_id, optimistic);
          }
          setConfirmedVotePulse({
            proposalId,
            action:
              voteChoice === 'Approve'
                ? 'VoteApprove'
                : voteChoice === 'Reject'
                  ? 'VoteReject'
                  : 'VoteRemove',
          });
          window.setTimeout(() => setConfirmedVotePulse(null), 3000);
          // Stay put — list keeps the pulse on the card; detail is already open.
        } else if (action === 'Finalize') {
          const live = resolveLiveProposal(actionApplication);
          if (live) {
            const optimistic = applyOptimisticFinalize(live, daoPolicy);
            recordConfirmedProtocolProposal(daoAccountId, optimistic);
            mergeProposal(actionApplication.app_id, optimistic);
          }
        }

        try {
          let refreshed = await fetchProtocolProposal({
            daoAccountId,
            proposalId,
            live: true,
          });
          const viewer = signerId.trim().toLowerCase();
          const hasViewerVote = (proposal: typeof refreshed.proposal) =>
            Boolean(
              proposal?.votes &&
                Object.entries(proposal.votes).some(
                  ([id]) => id.trim().toLowerCase() === viewer
                )
            );
          if (
            voteChoice &&
            refreshed.proposal &&
            !hasViewerVote(refreshed.proposal)
          ) {
            await new Promise((resolve) => window.setTimeout(resolve, 900));
            refreshed = await fetchProtocolProposal({
              daoAccountId,
              proposalId,
              live: true,
            });
          }
          if (refreshed.proposal) {
            const overlaid = overlayConfirmedProtocolProposal(
              daoAccountId,
              refreshed.proposal
            );
            mergeProposal(actionApplication.app_id, overlaid);
            refreshPortfolioFaceIfApproved(proposalId, overlaid.status);
          } else if (voteChoice === 'Remove') {
            markProposalRemovedFromChain(actionApplication.app_id, proposalId);
          }
          if (refreshed.daoPolicy) {
            setDaoPolicy((prev) =>
              retainProtocolDaoPolicy(prev, refreshed.daoPolicy)
            );
          }
        } catch {
          // soft refresh best-effort
        }

        schedulePostActionProposalRefresh(actionApplication.app_id, proposalId);

        bumpDaoWorkspacePrefetch(daoAccountId);
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(
              error.accountId,
              daoVoteButtonLabel(action, proposal.status)
            ),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed(label),
          });
        }
      } finally {
        setPendingAction(null);
      }
    },
    [
      actionApplication,
      daoAccountId,
      daoPolicy,
      isConnected,
      connect,
      getSigningWallet,
      markProposalRemovedFromChain,
      mergeProposal,
      refreshPortfolioFaceIfApproved,
      schedulePostActionProposalRefresh,
      trackTransaction,
      setTxResult,
    ]
  );

  const handleCreate = useCallback(
    async (payload: ProtocolProposalPayload) => {
      if (!isConnected) {
        await connect();
        return;
      }
      setCreatePending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const { proposalId, txHashes } = await submitProtocolProposal({
          wallet,
          accountId: signerId,
          daoAccountId,
          payload,
        });
        const confirmed = await trackTransaction({
          txHashes,
          submittedMessage: txToastGovPending.actionSubmitted('Proposal'),
          successMessage: txToastGovSuccess.actionProposed('Proposal'),
          failureMessage: txToastGovError.actionFailed('Proposal'),
        });
        if (!confirmed) return;

        await landOnSubmittedProposal(proposalId);
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(error.accountId, 'Propose'),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed('Proposal'),
          });
        }
      } finally {
        setCreatePending(false);
      }
    },
    [
      daoAccountId,
      isConnected,
      connect,
      getSigningWallet,
      trackTransaction,
      setTxResult,
      landOnSubmittedProposal,
    ]
  );

  const handleSettings = useCallback(
    async (payload: ProtocolProposalPayload) => {
      if (!isConnected) {
        await connect();
        return;
      }
      setSettingsPending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const { proposalId, txHashes } = await submitProtocolProposal({
          wallet,
          accountId: signerId,
          daoAccountId,
          payload,
        });
        const confirmed = await trackTransaction({
          txHashes,
          submittedMessage: txToastGovPending.actionSubmitted('Settings'),
          successMessage: txToastGovSuccess.actionProposed('Settings'),
          failureMessage: txToastGovError.actionFailed('Settings'),
        });
        if (!confirmed) return;

        await landOnSubmittedProposal(proposalId);
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(error.accountId, 'Propose'),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed('Settings'),
          });
        }
      } finally {
        setSettingsPending(false);
      }
    },
    [
      daoAccountId,
      isConnected,
      connect,
      getSigningWallet,
      trackTransaction,
      setTxResult,
      landOnSubmittedProposal,
    ]
  );

  const handleDelegate = useCallback(
    async (amountYocto: string) => {
      if (!isConnected) {
        await connect();
        return;
      }
      setStakePending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const eligibility = await loadFreshEligibility(signerId);
        if (!eligibility.stakingContractId) {
          throw new Error('This DAO has no staking contract.');
        }
        const plan = buildProtocolDelegationPlan(
          eligibility,
          BigInt(amountYocto)
        );
        if (BigInt(plan.depositAmount) > BigInt(eligibility.walletBalance)) {
          throw new Error('Not enough SOCIAL in wallet to deposit.');
        }
        if (
          BigInt(plan.storageDeposit) > 0n &&
          BigInt(plan.storageDeposit) > BigInt(eligibility.nearBalance)
        ) {
          throw new Error('Not enough NEAR for staking storage.');
        }
        const txHashes = await prepareProtocolDelegation({
          wallet,
          accountId: signerId,
          stakingContractId: eligibility.stakingContractId,
          storageDeposit: plan.storageDeposit,
          depositAmount: plan.depositAmount,
          delegateAmount: plan.delegateAmount,
        });
        await trackTransaction({
          txHashes,
          submittedMessage: txToastGovPending.actionSubmitted('delegation'),
          successMessage: txToastGovSuccess.actionConfirmed('delegation'),
          failureMessage: txToastGovError.actionFailed('delegation'),
        });
        setStakeOpen(false);
        void face?.refresh({ fresh: true });
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(
              error.accountId,
              protocolStakeModeVerb('delegate')
            ),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed('delegation'),
          });
        }
      } finally {
        setStakePending(false);
      }
    },
    [
      face,
      isConnected,
      connect,
      getSigningWallet,
      loadFreshEligibility,
      trackTransaction,
      setTxResult,
    ]
  );

  const handleUndelegate = useCallback(
    async (amounts: string[]) => {
      if (!isConnected) {
        await connect();
        return;
      }
      setStakePending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const eligibility = await loadFreshEligibility(signerId);
        if (!eligibility.stakingContractId) {
          throw new Error('This DAO has no staking contract.');
        }
        const txHashes = await undelegateProtocolStake({
          wallet,
          accountId: signerId,
          stakingContractId: eligibility.stakingContractId,
          amounts,
        });
        await trackTransaction({
          txHashes,
          submittedMessage: txToastGovPending.actionSubmitted('undelegation'),
          successMessage: txToastGovSuccess.actionConfirmed('undelegation'),
          failureMessage: txToastGovError.actionFailed('undelegation'),
        });
        setStakeOpen(false);
        void face?.refresh({ fresh: true });
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(
              error.accountId,
              protocolStakeModeVerb('undelegate')
            ),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed('undelegation'),
          });
        }
      } finally {
        setStakePending(false);
      }
    },
    [
      face,
      isConnected,
      connect,
      getSigningWallet,
      loadFreshEligibility,
      trackTransaction,
      setTxResult,
    ]
  );

  const handleWithdraw = useCallback(
    async (amountYocto: string) => {
      if (!isConnected) {
        await connect();
        return;
      }
      setStakePending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const eligibility = await loadFreshEligibility(signerId);
        if (!eligibility.stakingContractId) {
          throw new Error('This DAO has no staking contract.');
        }
        const txHashes = await withdrawProtocolStake({
          wallet,
          accountId: signerId,
          stakingContractId: eligibility.stakingContractId,
          amount: amountYocto,
        });
        await trackTransaction({
          txHashes,
          submittedMessage:
            txToastGovPending.actionSubmitted('stake withdrawal'),
          successMessage: txToastGovSuccess.actionConfirmed('stake withdrawal'),
          failureMessage: txToastGovError.actionFailed('stake withdrawal'),
        });
        setStakeOpen(false);
        void face?.refresh({ fresh: true });
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) {
          setTxResult({
            type: 'info',
            ...walletMismatchInfoMessage(
              error.accountId,
              protocolStakeModeVerb('withdraw')
            ),
          });
        } else if (!isWalletUserCancellation(error)) {
          setTxResult({
            type: 'error',
            msg:
              error instanceof Error
                ? error.message
                : txToastGovError.actionFailed('stake withdrawal'),
          });
        }
      } finally {
        setStakePending(false);
      }
    },
    [
      face,
      isConnected,
      connect,
      getSigningWallet,
      loadFreshEligibility,
      trackTransaction,
      setTxResult,
    ]
  );

  useEffect(() => {
    if (!toolRequest) return;
    const replacing = manageToolsOpenRef.current;
    skipExitRef.current = replacing;
    closeAllSheets();
    if (replacing) replaceSheet();
    if (toolRequest === 'propose') setProposeKindOpen(true);
    else if (toolRequest === 'stake') setStakeOpen(true);
    else if (toolRequest === 'settings') setSettingsActionOpen(true);
    else if (toolRequest === 'info') setInfoOpen(true);
    if (toolsHostOnly) {
      setToolsHostSession(true);
      return;
    }
    onToolRequestHandled?.();
  }, [toolRequest, onToolRequestHandled, closeAllSheets, toolsHostOnly]);

  useEffect(() => {
    if (!toolsHostOnly || !toolsHostSession || manageToolsOpen) return;
    onToolsHostClose?.();
  }, [toolsHostOnly, toolsHostSession, manageToolsOpen, onToolsHostClose]);

  const noteToolSheetClosed = useCallback(() => {
    setToolSheetExitEpoch((epoch) => epoch + 1);
  }, []);

  // Session `open` drops as soon as the tool flag does. The host stays
  // mounted until this sheet's exit `onClosed`, or the drawer vanishes.
  useEffect(() => {
    if (!toolsHostOnly || !toolsHostSession || manageToolsOpen) return;
    if (toolSheetExitEpoch === 0) return;
    onToolsHostClosed?.();
  }, [
    toolsHostOnly,
    toolsHostSession,
    manageToolsOpen,
    toolSheetExitEpoch,
    onToolsHostClosed,
  ]);

  const renderProposalCard = useCallback(
    (
      application: ProtocolApplication,
      opts?: { interactive?: boolean; focused?: boolean }
    ) => {
      const proposalId =
        resolveLiveProposal(application)?.id ??
        application.governance_proposal?.proposal_id ??
        null;
      const shareHref =
        proposalId != null ? buildDaoHref({ proposal: proposalId }) : null;
      const confirmedVoteAction =
        confirmedVotePulse?.proposalId === proposalId
          ? confirmedVotePulse.action
          : null;
      return (
        <ProtocolProposalCard
          key={application.app_id}
          application={application}
          daoPolicy={daoPolicy}
          daoAccountId={daoAccountId}
          accountId={accountId}
          nowMs={nowMs}
          interactive={opts?.interactive ?? true}
          focused={opts?.focused ?? false}
          shareHref={shareHref}
          proposalHref={shareHref}
          confirmedVoteAction={confirmedVoteAction}
          onOpenActions={() => {
            // Vote / Finalize — drawer only. Card body opens detail.
            setActionAppId(application.app_id);
          }}
          onCopyLink={
            shareHref
              ? () => {
                  void navigator.clipboard?.writeText(
                    new URL(shareHref, window.location.origin).toString()
                  );
                }
              : undefined
          }
          onNavigateToProposal={
            proposalId != null
              ? () => navigateToProposalDetail(proposalId)
              : undefined
          }
        />
      );
    },
    [
      accountId,
      buildDaoHref,
      confirmedVotePulse,
      daoAccountId,
      daoPolicy,
      navigateToProposalDetail,
      nowMs,
    ]
  );

  const chromeValue = useMemo(
    () => ({
      scrollRootRef,
      loadState,
      contentReady: drawerContentReady,
      searchDraft,
      setSearchDraft,
      searchQuery,
      commitSearch,
      statusFilter,
      navigateStatus,
      statusCounts,
      familyFilter,
      navigateFamily,
      familyCounts,
      votedOnly,
      votedCount,
      toggleVoted,
      inProposalDetail,
    }),
    [
      loadState,
      drawerContentReady,
      searchDraft,
      searchQuery,
      commitSearch,
      statusFilter,
      navigateStatus,
      statusCounts,
      familyFilter,
      navigateFamily,
      familyCounts,
      votedOnly,
      votedCount,
      toggleVoted,
      inProposalDetail,
    ]
  );

  const toolSheets = (
    <>
      <ProtocolActionSheet
        open={actionAppId != null}
        onClose={() => setActionAppId(null)}
        application={actionApplication}
        daoPolicy={daoPolicy}
        accountId={accountId}
        pendingAction={pendingAction}
        nowMs={nowMs}
        onAct={(action) => {
          void handleAct(action);
        }}
      />

      <>
        {showTool(proposeKindOpen) ? (
          <ProtocolProposeKindSheet
            open={proposeKindOpen}
            onClose={() => {
              setProposeKindOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            daoPolicy={daoPolicy}
            factsReady={drawerContentReady}
            lastKind={createKind}
            onSelectKind={(kind) => {
              rememberProtocolCreateKind(kind);
              setCreateKind(kind);
              openReplacing(() => setCreateOpen(true));
            }}
            onOpenStake={() => {
              openReplacing(() => setStakeOpen(true));
            }}
          />
        ) : null}

        {showTool(createOpen) ? (
          <ProtocolCreateSheet
            open={createOpen}
            onClose={() => {
              setCreateOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            daoPolicy={daoPolicy}
            factsReady={drawerContentReady}
            pending={createPending}
            initialKind={createKind}
            onSubmit={(payload) => {
              void handleCreate(payload);
            }}
            onOpenStake={() => {
              openReplacing(() => setStakeOpen(true));
            }}
            onChangeKind={() => {
              openReplacing(() => setProposeKindOpen(true));
            }}
          />
        ) : null}

        {showTool(stakeOpen) ? (
          <ProtocolStakeSheet
            open={stakeOpen}
            onClose={() => {
              setStakeOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            pending={stakePending}
            onDelegate={(amountYocto) => {
              void handleDelegate(amountYocto);
            }}
            onUndelegate={(amounts) => {
              void handleUndelegate(amounts);
            }}
            onWithdraw={(amountYocto) => {
              void handleWithdraw(amountYocto);
            }}
          />
        ) : null}

        {showTool(settingsActionOpen) ? (
          <ProtocolSettingsActionSheet
            open={settingsActionOpen}
            onClose={() => {
              setSettingsActionOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            daoPolicy={daoPolicy}
            factsReady={drawerContentReady}
            lastAction={settingsAction}
            onSelectAction={(actionId) => {
              rememberProtocolPolicyAction(daoAccountId, actionId);
              setSettingsAction(actionId);
              openReplacing(() => setSettingsOpen(true));
            }}
            onOpenStake={() => {
              openReplacing(() => setStakeOpen(true));
            }}
          />
        ) : null}

        {showTool(settingsOpen) ? (
          <ProtocolSettingsSheet
            open={settingsOpen}
            onClose={() => {
              setSettingsOpen(false);
              setSettingsActionOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            daoPolicy={daoPolicy}
            factsReady={drawerContentReady}
            pending={settingsPending}
            initialAction={settingsAction}
            onSubmit={(payload) => {
              void handleSettings(payload);
            }}
            onOpenStake={() => {
              openReplacing(() => setStakeOpen(true));
            }}
            onChangeAction={() => {
              openReplacing(() => setSettingsActionOpen(true));
            }}
          />
        ) : null}

        {showTool(infoOpen) ? (
          <ProtocolDaoInfoSheet
            open={infoOpen}
            onClose={() => {
              setInfoOpen(false);
            }}
            onClosed={toolsHostOnly ? noteToolSheetClosed : undefined}
            daoAccountId={daoAccountId}
            accountId={accountId}
            daoPolicy={daoPolicy}
            factsReady={drawerContentReady}
            onOpenStake={() => {
              openReplacing(() => setStakeOpen(true));
            }}
            onOpenSettings={() => {
              openReplacing(() => setSettingsActionOpen(true));
            }}
          />
        ) : null}
      </>
    </>
  );

  const workspace = (
    <div className="dao-workspace">
      {!hideTools && drawerContentReady ? (
        <div className="protocol-tools">
          <button
            type="button"
            className="protocol-tool"
            onClick={() => {
              openReplacing(() => setProposeKindOpen(true));
            }}
          >
            Propose
          </button>
          <button
            type="button"
            className="protocol-tool"
            onClick={() => {
              openReplacing(() => setStakeOpen(true));
            }}
          >
            Stake
          </button>
          <button
            type="button"
            className="protocol-tool"
            onClick={() => {
              openReplacing(() => setSettingsActionOpen(true));
            }}
          >
            Settings
          </button>
          <button
            type="button"
            className="protocol-tool"
            onClick={() => {
              openReplacing(() => setInfoOpen(true));
            }}
          >
            Info
          </button>
        </div>
      ) : null}

      {drawerContentReady && !useHeaderChrome && !inProposalDetail ? (
        <label className="protocol-search-field">
          <span className="sr-only">Search proposals</span>
          <input
            type="search"
            value={searchDraft}
            placeholder="Search proposals"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitSearch(searchDraft);
              }
            }}
          />
        </label>
      ) : null}

      {drawerContentReady && !useHeaderChrome && !inProposalDetail ? (
        <div
          className="protocol-status-rail"
          role="tablist"
          aria-label="Proposal status"
        >
          {PROTOCOL_FEED_STATUS_OPTIONS.map((option) => {
            const count = statusCounts[option.id];
            if (option.id !== 'all' && option.id !== 'open' && count === 0) {
              return null;
            }
            const active = statusFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`protocol-board-chip${active ? ' is-active' : ''}`}
                onClick={() => navigateStatus(option.id)}
              >
                {option.label}
                {option.id !== 'all' ? (
                  <span className="protocol-status-count">{count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {drawerContentReady && !useHeaderChrome && !inProposalDetail ? (
        <div
          className="protocol-family-rail"
          role="tablist"
          aria-label="Proposal kind"
        >
          {PROTOCOL_FEED_FAMILY_OPTIONS.map((option) => {
            const count = familyCounts[option.id];
            if (option.id !== 'all' && count === 0) {
              return null;
            }
            const active = familyFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`protocol-board-chip${active ? ' is-active' : ''}`}
                onClick={() => navigateFamily(option.id)}
              >
                {option.label}
                {option.id !== 'all' ? (
                  <span className="protocol-status-count">{count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {drawerContentReady && !useHeaderChrome && !inProposalDetail ? (
        <div role="group" aria-label="Proposals you voted on">
          <button
            type="button"
            aria-pressed={votedOnly}
            className={`protocol-board-chip${votedOnly ? ' is-active' : ''}`}
            onClick={toggleVoted}
          >
            Voted
            <span className="protocol-status-count">{votedCount}</span>
          </button>
        </div>
      ) : null}

      {showColdSkeleton ? (
        <>
          <span className="sr-only" role="status">
            Loading proposals
          </span>
          <ProtocolProposalListSkeleton />
        </>
      ) : null}
      {loadState === 'error' ? (
        <OsPageBodyAppear>
          <div className="protocol-empty">
            <p>{loadError || 'Could not load proposals.'}</p>
            <button
              type="button"
              className="protocol-retry"
              onClick={() => void loadFeed()}
            >
              Retry
            </button>
          </div>
        </OsPageBodyAppear>
      ) : null}
      {drawerContentReady &&
      loadState === 'ready' &&
      applications.length === 0 ? (
        <OsPageBodyAppear>
          <p className="protocol-empty">
            {hideTools ? 'No proposals yet.' : 'No protocol proposals yet.'}
          </p>
        </OsPageBodyAppear>
      ) : null}
      {drawerContentReady &&
      loadState === 'ready' &&
      applications.length > 0 &&
      filteredApplications.length === 0 ? (
        <OsPageBodyAppear>
          <p className="protocol-empty">
            {searchQuery
              ? emptyCopy.noMatches
              : votedOnly
                ? 'No proposals you have voted on.'
                : familyFilter !== 'all'
                  ? `No ${statusFilter === 'all' ? '' : statusFilter === 'open' ? 'open ' : `${statusFilter} `}${PROTOCOL_FEED_FAMILY_OPTIONS.find((o) => o.id === familyFilter)?.label.toLowerCase() ?? familyFilter} proposals.`
                  : statusFilter === 'all'
                    ? 'No proposals.'
                    : `No ${statusFilter === 'open' ? 'open' : statusFilter} proposals.`}
          </p>
        </OsPageBodyAppear>
      ) : null}
      {drawerContentReady && loadState === 'ready' && inProposalDetail ? (
        detailApplication ? (
          <div className="protocol-proposal-detail-shell">
            {renderProposalCard(detailApplication, {
              interactive: false,
              focused: true,
            })}
          </div>
        ) : (
          <OsPageBodyAppear>
            <div className="protocol-empty">
              <p>Proposal not found.</p>
            </div>
          </OsPageBodyAppear>
        )
      ) : null}
      {drawerContentReady &&
      loadState === 'ready' &&
      !inProposalDetail &&
      paintedApplications.length > 0 ? (
        <>
          <div ref={proposalListHostRef}>
            <OsProposalCardList className="protocol-card-list">
              {proposalsWindowed && proposalsTopSpacer > 0 ? (
                <div
                  style={{ height: proposalsTopSpacer }}
                  aria-hidden="true"
                  data-feed-window-spacer="top"
                />
              ) : null}
              {paintedApplications
                .slice(proposalsStart, proposalsEnd)
                .map((application) => (
                  <div
                    key={application.app_id}
                    ref={registerProposalRow(String(application.app_id))}
                    data-secondary-key={String(application.app_id)}
                  >
                    {renderProposalCard(application)}
                  </div>
                ))}
              {proposalsWindowed && proposalsBottomSpacer > 0 ? (
                <div
                  style={{ height: proposalsBottomSpacer }}
                  aria-hidden="true"
                  data-feed-window-spacer="bottom"
                />
              ) : null}
            </OsProposalCardList>
          </div>
          {hasMorePainted || feedEndSummary ? (
            <div className="protocol-feed-load-more">
              {hasMorePainted ? (
                <div
                  ref={loadMoreSentinelRef}
                  className="protocol-feed-sentinel"
                  aria-hidden
                />
              ) : null}
              {feedEndSummary ? (
                <p className="protocol-feed-end">{feedEndSummary}</p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {toolSheets}
    </div>
  );

  const sheetTitle = sheet?.title ?? 'Proposals';
  // Detail: DAO name only — `#id` already lives on the proposal card.
  const detailTitle =
    sheet?.subtitle?.trim() || daoAccountId.trim() || 'Proposal';

  return (
    <DaoWorkspaceChromeProvider value={chromeValue}>
      {toolsHostOnly ? (
        toolSheets
      ) : sheet ? (
        <OsPageSheet
          open={sheet.open}
          onClose={handleSheetBack}
          onClosed={sheet.onClosed}
          surface="page"
          presentation="appear"
          keepDock
          dragDismiss={false}
          zIndex={sheet.zIndex ?? PROPOSALS_PAGE_Z}
          ariaLabelledBy={titleId}
          backdropLabel={sheet.closeAriaLabel ?? 'Back from proposals'}
          moodId={pageMood.moodId ?? undefined}
          moodStyle={pageMood.moodStyle}
          panelClassName={`${sheet.className ?? 'dao-proposals-page'} os-page-chrome-appear`}
          bodyClassName={sheet.contentClassName ?? 'dao-proposals-page-body'}
          header={null}
        >
          <OsAppScreen
            title={inProposalDetail ? detailTitle : sheetTitle}
            glassChrome
            compactChrome
            scrollTuck="search"
            embedded
            // Index: paint dock Back. Detail: leading ‹ + hidden dock claim
            // (masks face Back on keepDock — Messages-style leave without leak).
            dockBack
            dockBackHidden={inProposalDetail}
            onDockBack={handleSheetBack}
            backFallbackHref={daoPortfolioPath(daoAccountId)}
            leading={
              inProposalDetail ? (
                <OsHeaderBack
                  fallbackHref={daoPortfolioPath(daoAccountId)}
                  onBack={handleSheetBack}
                  ariaLabel="Back"
                />
              ) : null
            }
            moodId={pageMood.moodId}
            moodStyle={pageMood.moodStyle}
            scrollRootRef={scrollRootRef}
            heading={
              inProposalDetail ? undefined : <DaoWorkspaceHeaderSearch />
            }
            toolbar={
              drawerContentReady && !inProposalDetail ? (
                <DaoWorkspaceHeaderToolbar />
              ) : undefined
            }
          >
            <span id={titleId} className="sr-only">
              {inProposalDetail ? detailTitle : sheetTitle}
            </span>
            {workspace}
          </OsAppScreen>
        </OsPageSheet>
      ) : (
        workspace
      )}
    </DaoWorkspaceChromeProvider>
  );
}
