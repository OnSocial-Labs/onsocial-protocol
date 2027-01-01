'use client';

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  postContentPath,
  type Paginated,
  type PostRow,
  type PostScarceEmbed,
} from '@onsocial/sdk';
import {
  OnSocialMark,
  OsAppChromePage,
  OsAppChromeToolbarRail,
  PulsingDots,
} from '@onsocial/ui';
import type { PostEngagement } from '@/hooks/use-post-engagement';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { feedColumnSession } from '@/components/providers/feed-column-session';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import { HomeFeedChipBar } from '@/features/home/home-feed-chip-bar';
import { HomeFeedNewPostsChip } from '@/features/home/home-feed-new-posts-chip';
import { HomeFeedPullIndicator } from '@/features/home/home-feed-pull-indicator';
import { useHomeFeedPullRefresh } from '@/features/home/use-home-feed-pull-refresh';
import { useDockAutoHide } from '@/hooks/use-dock-auto-hide';
import {
  useOsInAppBeginPop,
  useOsInAppPop,
  useOsPreviousInAppHref,
} from '@/components/providers/os-face-leave-provider';
import { HomeFeedSortToggle } from '@/features/home/home-feed-sort-toggle';
import { APP_DISCOVER_PATH, APP_HOME_PATH } from '@/lib/app-routes';
import {
  captureVisibleFeedAnchor,
  feedListMutationNeedsScrollAnchor,
  restoreFeedAnchor,
  type FeedScrollAnchor,
} from '@/features/home/home-feed-scroll-anchor';
import {
  canRunHomeFeedReconcile,
  canStartHomeFeedAppend,
} from '@/features/home/home-feed-load-gate';
import { FeedWindowSizeCache } from '@/features/home/feed-window';
import {
  homeFeedHasMore,
  isHomeFeedSocialLens,
  type HomeFeedPageCursor,
} from '@/features/home/home-feed-pulse';
import {
  countVisibleHomeFeedCards,
  homeFeedIncludeForeignReplies,
  homeFeedShowsTimelineChrome,
} from '@/features/home/home-feed-visible';
import {
  fetchHomeFeedPageClient,
  loadFeedPaint,
  loadFocusedFeedPage,
  mergeFeedPosts,
} from '@/features/home/home-feed-page-client';
import {
  shouldAdoptSpeculativeFeedPage,
  shouldRequestSpeculativeFeedPage,
} from '@/features/home/home-feed-speculative';
import {
  readStoredHomeFeedLens,
  resolveHomeFeedLens,
  syncHomeFeedLensCookie,
  writeStoredHomeFeedLens,
  type HomeFeedLens,
} from '@/features/home/home-feed-lens';
import {
  readHomeFeedSort,
  syncHomeFeedSortCookie,
  writeHomeFeedSort,
  type HomeFeedSort,
} from '@/features/home/home-feed-sort';
import { HomeActiveFocusProvider } from '@/features/home/home-active-hashtag';
import { HomeFeedEmpty } from '@/features/home/home-feed-empty';
import {
  homeFeedFocusClearPath,
  homeFeedFocusDiscoverReturnHref,
  homeFeedFocusKey,
  homeFeedFocusPath,
  HOME_HASHTAG_QUERY_KEY,
  HOME_PLACE_QUERY_KEY,
  HOME_TICKER_QUERY_KEY,
  parseHomeFeedFocus,
  type HomeFeedFocus,
} from '@/features/home/home-feed-focus';
import { HomeSavedFeedSheet } from '@/features/home/home-saved-feed-sheet';
import {
  addHomeSavedFeed,
  homeSavedFeedFocus,
  readHomeSavedFeeds,
  removeHomeSavedFeed,
  type HomeSavedFeed,
} from '@/features/home/home-saved-feeds';
import {
  PersonalFeedList,
  insertOptimisticFeedPost,
  shouldPrependOptimisticFeedPost,
} from '@/features/home/personal-feed-list';
import {
  coldLoadReveal,
  HomeFeedReveal,
  nextColdLoadLoading,
  slowRefreshReveal,
} from '@/features/home/home-feed-reveal';
import {
  HOME_FEED_COLD_SKELETON_FRAMES,
  PostRowSkeleton,
  postKey,
} from '@/features/home/post-card';
import { openFeedOriginatedReplyThread } from '@/features/home/feed-reply-open';
import {
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { usePersonalComposer } from '@/features/home/use-personal-composer';
import {
  dispatchPersonalReplySendFailed,
  subscribePersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';
import {
  filterDeletedPersonalPosts,
  subscribePersonalPostDeleted,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { readStoredWalletAccountId } from '@/hooks/use-wallet-storage-hint';
import { readE2eWalletAccountId } from '@/lib/e2e-wallet-account';
import { sortPostsByHot } from '@/lib/amplify-heat';
import { seedScarceEmbedsFromSsr } from '@/features/scarces/scarce-embed-ledger';
import {
  fillEngagementSeedFromFeedRows,
  hydrateScarceEmbedsForPosts,
  loadPostEngagementMap,
} from '@/lib/feed-paint-hydrate';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { rememberOutgoingStandingSources } from '@/lib/viewer-standing-global';
import type { FeedQuoteSeed } from '@/lib/prepare-feed-paint';
import type { PollTally } from '@/lib/poll-votes';
import type { ProtocolDaoMemberships } from '@/lib/protocol-dao-memberships';
import {
  EMPTY_UNSEEN_FEED_SUMMARY,
  feedPostKeySet,
  rememberFeedPostKeys,
  HOME_FEED_NEW_POLL_MS,
  HOME_FEED_NEW_PROBE_SIZE,
  homeFeedNewPostsCountLabel,
  mergeHomeFeedHead,
  mergeHotFeedHead,
  summarizeUnseenFeedPosts,
  unseenFeedSummariesEqual,
  type UnseenFeedSummary,
} from '@/lib/home-feed-new-posts';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';
import {
  getViewerAmplifyEpoch,
  subscribeViewerAmplifyConfirmed,
} from '@/lib/home-feed-amplify-epoch';
import { accountIdsEqual } from '@/lib/account-match';
import { seedPollTallies } from '@/lib/poll-vote-cache';
import {
  clampHomeFeedCursorAfterTrim,
  homeFeedRestoredViewerMismatch,
  homeFeedSessionKey,
  parseHomeFeedSessionKey,
  homeFeedSessionProbeDelayMs,
  shouldKeepPaintedHomeFeedDuringLoad,
  shouldKeepRestoredHomeFeed,
  noteHomeFeedSessionScroll,
  peekHomeFeedSession,
  quotedForPosts,
  recordForPosts,
  writeHomeFeedSession,
} from '@/lib/home-feed-session';
import {
  assignStableFeedBlockKeys,
  coalesceFeedThreads,
  type FeedBlockKeyState,
} from '@/lib/feed-threads';
import { jumpFeedToNewest } from '@/lib/feed-jump-to-newest';
import {
  scheduleThreadIdle,
  warmFeedOpenChunks,
} from '@/lib/thread-first-page';
import { warmAccountChunks } from '@/lib/deferred-chunk';
import {
  reconcileFeedRows,
  selectFeedReconcileTargets,
} from '@/lib/home-feed-reconcile';
import {
  getViewerStandEpoch,
  subscribeViewerStandConfirmed,
} from '@/lib/viewer-standing-global';
import {
  applyListScrollRestore,
  createListScrollMemory,
  listScrollRestoreLanded,
  scrollLineOnLeave,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import { getAppLenis } from '@/lib/app-lenis-registry';
import {
  HOME_FEED_MEMORY_TRIM_IDLE_MS,
  HOME_FEED_WORKING_SET_POSTS,
  homeFeedMemoryTrimNeedsScrollAnchor,
  planHomeFeedMemoryTrim,
  trimHomeFeedWorkingSetKeepingHead,
} from '@/lib/home-feed-working-set';
import { revokeDroppedOptimisticMedia } from '@/lib/post-media';
import { filterHiddenAuthors } from '@/lib/viewer-mute-block-filter';
import {
  isCurrentLoadingRequest,
  resolveAppLoadingPresentation,
} from '@/lib/app-loading-contract';
import {
  getGlobalViewerBlockLedgerVersion,
  subscribeGlobalViewerBlockLedger,
} from '@/lib/viewer-block-global';
import {
  getGlobalViewerMuteLedgerVersion,
  subscribeGlobalViewerMuteLedger,
} from '@/lib/viewer-mute-global';

function HomeFeedLoadMoreFooter({
  loadMoreSentinelRef,
  showSentinel,
  showAppendPending,
}: {
  loadMoreSentinelRef: RefObject<HTMLDivElement | null>;
  showSentinel: boolean;
  showAppendPending: boolean;
}) {
  if (!showSentinel && !showAppendPending) return null;

  return (
    <div className="home-feed-load-more">
      {showSentinel ? (
        <div
          ref={loadMoreSentinelRef}
          className="home-feed-sentinel"
          aria-hidden
        />
      ) : null}
      {showAppendPending ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
    </div>
  );
}

export const HomePagePanel = memo(function HomePagePanel({
  initialPage = null,
  initialSort = 'hot',
  initialEngagement = null,
  initialScarceEmbeds = null,
  initialQuoted = null,
  initialTallies = null,
  initialMemberships = null,
}: {
  initialPage?: Paginated<PostRow> | null;
  initialSort?: HomeFeedSort;
  initialEngagement?: Record<string, PostEngagement> | null;
  initialScarceEmbeds?: Record<string, PostScarceEmbed> | null;
  initialQuoted?: FeedQuoteSeed | null;
  initialTallies?: Record<string, PollTally> | null;
  initialMemberships?: Record<string, ProtocolDaoMemberships> | null;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const popInApp = useOsInAppPop();
  const beginPop = useOsInAppBeginPop();
  const previousInAppHref = useOsPreviousInAppHref();
  const { accountId, isConnected, isLoading: walletLoading } = useAppWallet();
  const knownWalletAccount = useKnownWalletAccount();
  const { openPostThread } = usePostThreadLayer();
  // Place depth lives on the screen shell. Subscribing here re-renders every
  // feed row on the tap that opens a post.
  const placeDepthRef = useRef(0);
  // Memory only — a storage read here would render the list where SSR
  // rendered the shell, a hydration mismatch. Storage joins post-hydration.
  const restoredSessionRef = useRef(
    peekHomeFeedSession(undefined, {
      hydrateStorage: false,
      viewerAccountId: accountId,
      clearOnMismatch: false,
    })
  );
  const restoredSession = restoredSessionRef.current;
  /** Stays true after the restore snapshot is consumed, for the first probe delay. */
  const sessionRestoredRef = useRef(restoredSession != null);
  const sessionRestoreReloadNonceRef = useRef(0);
  const scrollMemoryRef = useRef(
    createListScrollMemory(restoredSession?.scrollTop ?? 0)
  );
  const [feedWindowReady, setFeedWindowReady] = useState(
    () => (restoredSession?.scrollTop ?? 0) <= 2
  );
  // Row heights measured by the feed window — persisted with the session so
  // a restore lands on the same content, not on estimate placeholders.
  const feedWindowCacheRef = useRef<FeedWindowSizeCache | null>(null);
  if (feedWindowCacheRef.current == null) {
    const cache = new FeedWindowSizeCache();
    cache.prime(restoredSession?.blockHeights);
    feedWindowCacheRef.current = cache;
  }
  /** Mirrored from PersonalFeedList — size-cache retain uses the same keys. */
  const feedBlockKeyStateRef = useRef<FeedBlockKeyState[]>([]);
  const memoryTrimTimerRef = useRef<number | null>(null);
  const scheduleMemoryTrimRef = useRef<() => void>(() => {});
  const isLoadingMoreRef = useRef(false);
  const reRankAnchorRef = useRef<FeedScrollAnchor | null>(null);
  const reRankAnchorMissRef = useRef(0);
  /** Frames the session pin stays after windowing turns on. */
  const sessionPinSettleFramesRef = useRef(0);
  const [sessionPinSettleEpoch, setSessionPinSettleEpoch] = useState(0);
  /** Last painted row while Home was on screen. Unmount persist may run after the scroller is gone. */
  const lastFeedAnchorRef = useRef<FeedScrollAnchor | null>(null);
  const includeForeignRepliesRef = useRef(false);
  const stoodWithAccountIdsRef = useRef<Set<string> | undefined>(undefined);
  const serverPainted = initialPage != null;
  const [quotedSeed, setQuotedSeed] = useState<FeedQuoteSeed>(
    () => restoredSession?.quoted ?? initialQuoted ?? {}
  );
  const [pollSeed, setPollSeed] = useState<Record<string, PollTally>>(
    () => restoredSession?.tallies ?? initialTallies ?? {}
  );
  const [daoSeed, setDaoSeed] = useState<
    Record<string, ProtocolDaoMemberships>
  >(() => restoredSession?.memberships ?? initialMemberships ?? {});
  const [engagementSeed, setEngagementSeed] = useState(
    () => restoredSession?.engagement ?? initialEngagement
  );
  const quotedSeedRef = useRef(quotedSeed);
  const pollSeedRef = useRef(pollSeed);
  const daoSeedRef = useRef(daoSeed);
  const engagementSeedRef = useRef(engagementSeed);
  quotedSeedRef.current = quotedSeed;
  pollSeedRef.current = pollSeed;
  daoSeedRef.current = daoSeed;
  engagementSeedRef.current = engagementSeed;
  // Before the list's poll read, so a guest reuses the server's totals.
  useLayoutEffect(() => {
    if (!initialPage || !initialTallies || restoredSessionRef.current) return;
    seedPollTallies(initialPage.items, initialTallies);
  }, [initialPage, initialTallies]);
  const sidePaintSavedRef = useRef(
    serverPainted ||
      (restoredSession?.quoted != null &&
        restoredSession.memberships != null &&
        restoredSession.tallies != null)
  );
  const clientRevealFlight = useRef(0);
  const [posts, setPosts] = useState<PostRow[]>(() =>
    filterDeletedPersonalPosts(
      restoredSession?.posts ?? initialPage?.items ?? []
    )
  );
  const [standingNetworkIds, setStandingNetworkIds] = useState<
    readonly string[] | null
  >(() => restoredSession?.standingNetworkIds ?? null);
  useLayoutEffect(() => {
    if (standingNetworkIds?.length) {
      rememberOutgoingStandingSources(standingNetworkIds);
    }
  }, [standingNetworkIds]);
  const [muteBlockSyncVersion, setMuteBlockSyncVersion] = useState(
    () =>
      getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
  );
  useEffect(() => {
    const bump = () => {
      setMuteBlockSyncVersion(
        getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
      );
    };
    const unsubMute = subscribeGlobalViewerMuteLedger(bump);
    const unsubBlock = subscribeGlobalViewerBlockLedger(bump);
    return () => {
      unsubMute();
      unsubBlock();
    };
  }, []);
  const visiblePosts = useMemo(
    () => filterDeletedPersonalPosts(filterHiddenAuthors(posts)),
    // mute/block ledger version forces re-filter after mute/block confirms
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [posts, muteBlockSyncVersion]
  );
  const [nextOffset, setNextOffset] = useState<number | undefined>(undefined);
  const [nextBeforeBlockHeight, setNextBeforeBlockHeight] = useState<
    number | undefined
  >(
    () =>
      restoredSession?.nextBeforeBlockHeight ??
      initialPage?.nextBeforeBlockHeight
  );
  const [nextBeforeHeat, setNextBeforeHeat] = useState<number | undefined>(
    () => restoredSession?.nextBeforeHeat ?? initialPage?.nextBeforeHeat
  );
  const [nextBeforeEventKey, setNextBeforeEventKey] = useState<
    string | undefined
  >(
    () => restoredSession?.nextBeforeEventKey ?? initialPage?.nextBeforeEventKey
  );
  const [isLoading, setIsLoading] = useState(
    () => restoredSession == null && initialPage == null
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [engagementError, setEngagementError] = useState<string | null>(null);
  const onEngagementError = useCallback((message: string) => {
    setEngagementError(message);
  }, []);
  const [hiddenWalkGaveUp, setHiddenWalkGaveUp] = useState(false);
  const hiddenWalksRef = useRef(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [unseenPosts, setUnseenPosts] = useState<UnseenFeedSummary>(
    EMPTY_UNSEEN_FEED_SUMMARY
  );
  const [lens, setLens] = useState<HomeFeedLens>('global');
  const [lensReady, setLensReady] = useState(false);
  const [sort, setSort] = useState<HomeFeedSort>(initialSort);
  const [ssrBootstrapDone, setSsrBootstrapDone] = useState(
    () => restoredSession != null || initialPage != null
  );
  const sortInitializedRef = useRef(false);
  const sortJumpPendingRef = useRef(false);
  const [savedFeeds, setSavedFeeds] = useState<HomeSavedFeed[]>([]);
  const [savedFeedSheetOpen, setSavedFeedSheetOpen] = useState(false);
  const tagParam = searchParams.get(HOME_HASHTAG_QUERY_KEY);
  const tickerParam = searchParams.get(HOME_TICKER_QUERY_KEY);
  const placeParam = searchParams.get(HOME_PLACE_QUERY_KEY);
  const activeFocus = useMemo(
    () =>
      parseHomeFeedFocus({
        tag: tagParam,
        ticker: tickerParam,
        place: placeParam,
      }),
    [tagParam, tickerParam, placeParam]
  );
  const activeFocusKey = homeFeedFocusKey(activeFocus);
  const savedFocusKeys = useMemo(
    () =>
      new Set(
        savedFeeds.map((feed) => homeFeedFocusKey(homeSavedFeedFocus(feed)))
      ),
    [savedFeeds]
  );

  const scrollRootRef = useRef<HTMLElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadIdRef = useRef(0);
  const appendInFlightRef = useRef(false);
  // State, not a ref: the windowed list pins this row's render for the pass
  // between the re-rank merge and the pre-paint anchor restore.
  const [reRankAnchor, setReRankAnchor] = useState<FeedScrollAnchor | null>(
    () => {
      const key = restoredSession?.scrollAnchorKey?.trim();
      if (!key) return null;
      const top = restoredSession?.scrollAnchorTop;
      // Omit scrollTop. This runs before the saved line is on the scroller,
      // so the row move is the landing (home back-nav), not an intervening scroll.
      const anchor = {
        key,
        top: typeof top === 'number' && Number.isFinite(top) ? top : 0,
      };
      reRankAnchorRef.current = anchor;
      return anchor;
    }
  );

  /** Capture before setPosts; sync the ref so trim / pin see it this frame. */
  const holdFeedScrollAnchor = useCallback(() => {
    const anchor = captureVisibleFeedAnchor(scrollRootRef.current);
    reRankAnchorRef.current = anchor;
    setReRankAnchor(anchor);
    return anchor;
  }, []);
  const standingSourcesRef = useRef<string[] | null>(
    restoredSession?.standingNetworkIds
      ? [...restoredSession.standingNetworkIds]
      : null
  );
  const nextOffsetRef = useRef<number | undefined>(undefined);
  const nextBeforeBlockHeightRef = useRef<number | undefined>(
    restoredSession?.nextBeforeBlockHeight ?? initialPage?.nextBeforeBlockHeight
  );
  const nextBeforeHeatRef = useRef<number | undefined>(
    restoredSession?.nextBeforeHeat ?? initialPage?.nextBeforeHeat
  );
  const nextBeforeEventKeyRef = useRef<string | undefined>(
    restoredSession?.nextBeforeEventKey ?? initialPage?.nextBeforeEventKey
  );

  const applyFeedPageCursor = useCallback((page: Paginated<PostRow>) => {
    // Feed pages never mint nextOffset — clear any restored legacy value.
    setNextOffset(undefined);
    nextOffsetRef.current = undefined;
    setNextBeforeBlockHeight(page.nextBeforeBlockHeight);
    nextBeforeBlockHeightRef.current = page.nextBeforeBlockHeight;
    setNextBeforeHeat(page.nextBeforeHeat);
    nextBeforeHeatRef.current = page.nextBeforeHeat;
    setNextBeforeEventKey(page.nextBeforeEventKey);
    nextBeforeEventKeyRef.current = page.nextBeforeEventKey;
  }, []);

  const clearFeedPageCursor = useCallback(() => {
    setNextOffset(undefined);
    nextOffsetRef.current = undefined;
    setNextBeforeBlockHeight(undefined);
    nextBeforeBlockHeightRef.current = undefined;
    setNextBeforeHeat(undefined);
    nextBeforeHeatRef.current = undefined;
    setNextBeforeEventKey(undefined);
    nextBeforeEventKeyRef.current = undefined;
  }, []);
  const postsLengthRef = useRef(
    restoredSession?.posts.length ?? initialPage?.items.length ?? 0
  );
  const postsRef = useRef<PostRow[]>(
    restoredSession?.posts ?? initialPage?.items ?? []
  );
  const seenPostKeysRef = useRef<Set<string>>(
    feedPostKeySet(restoredSession?.posts ?? initialPage?.items ?? [])
  );
  const newPostsProbeInFlightRef = useRef(false);
  const unseenPostsRef = useRef<UnseenFeedSummary>(EMPTY_UNSEEN_FEED_SUMMARY);
  /** Legacy session field — always 0 after keyset-only cutover. */
  const offsetShiftAppliedRef = useRef(0);
  const isRefreshingRef = useRef(false);
  const isLoadingRef = useRef(restoredSession == null && initialPage == null);
  const ssrBootstrapDoneRef = useRef(
    restoredSession != null || initialPage != null
  );
  /** Skip duplicate global fetch after SSR seed; cleared on lens/sort/focus. */
  const ssrHotGlobalSkipRef = useRef(
    restoredSession == null && initialPage != null
  );
  const ssrHotGlobalReloadNonceRef = useRef(0);
  const feedSessionKeyRef = useRef<string | null>(
    restoredSession?.sessionKey ??
      (initialPage != null
        ? homeFeedSessionKey({
            lens: 'global',
            sort: initialSort,
            focusKey: null,
            accountId: null,
          })
        : null)
  );
  const paintedViewerAccountIdRef = useRef<string | null>(
    restoredSession?.viewerAccountId ?? accountId
  );
  const connectedViewerRef = useRef(accountId);
  connectedViewerRef.current = accountId;

  /** Nothing is saved before the tab's stored list has been read. */
  const sessionRestoreCheckedRef = useRef(restoredSession != null);
  const persistFeedSession = useCallback((options?: { storage?: boolean }) => {
    if (!sessionRestoreCheckedRef.current) return;
    if (scrollMemoryRef.current.pending != null) return;
    const painted = paintedViewerAccountIdRef.current;
    const connected = connectedViewerRef.current;
    if (
      (painted ?? null) !== (connected ?? null) &&
      !(painted && connected && accountIdsEqual(painted, connected))
    ) {
      return;
    }
    const node = scrollRootRef.current;
    const memory = scrollMemoryRef.current;
    const nodeConnected = Boolean(node && node.isConnected);
    const live = nodeConnected ? (node?.scrollTop ?? 0) : 0;
    const lenisTop =
      nodeConnected && node ? (getAppLenis(node)?.scroll ?? 0) : 0;
    const line =
      nodeConnected && memory.pending == null
        ? live
        : memory.userAdjusted
          ? memory.landed
          : scrollLineOnLeave(Math.max(live, lenisTop), memory.landed);
    const liveAnchor =
      nodeConnected && node ? captureVisibleFeedAnchor(node) : null;
    if (liveAnchor) lastFeedAnchorRef.current = liveAnchor;
    const scrollAnchor =
      liveAnchor ?? lastFeedAnchorRef.current ?? reRankAnchorRef.current;
    writeHomeFeedSession({
      sessionKey: feedSessionKeyRef.current,
      posts: postsRef.current,
      nextOffset: nextOffsetRef.current,
      nextBeforeBlockHeight: nextBeforeBlockHeightRef.current,
      nextBeforeHeat: nextBeforeHeatRef.current,
      nextBeforeEventKey: nextBeforeEventKeyRef.current,
      standingNetworkIds: standingSourcesRef.current,
      offsetShiftApplied: offsetShiftAppliedRef.current,
      scrollTop: scrollTopToPersist(memory, line),
      scrollAnchorKey: scrollAnchor?.key ?? null,
      scrollAnchorTop: scrollAnchor?.top,
      standEpoch: getViewerStandEpoch(),
      amplifyEpoch: getViewerAmplifyEpoch(),
      viewerAccountId: paintedViewerAccountIdRef.current,
      blockHeights: feedWindowCacheRef.current?.toJSON(),
      quoted: sidePaintSavedRef.current ? quotedSeedRef.current : undefined,
      tallies: sidePaintSavedRef.current ? pollSeedRef.current : undefined,
      memberships: sidePaintSavedRef.current ? daoSeedRef.current : undefined,
      engagement: sidePaintSavedRef.current
        ? (engagementSeedRef.current ?? undefined)
        : undefined,
      storage: options?.storage !== false,
    });
  }, []);

  const persistFeedSessionToStorage = useCallback(() => {
    persistFeedSession();
  }, [persistFeedSession]);

  // Layout cleanup runs before React detaches the scroller so live scrollTop
  // and the visible row anchor are still readable on leave.
  useLayoutEffect(
    () => () => persistFeedSessionToStorage(),
    [persistFeedSessionToStorage]
  );

  // A refresh or closed tab never runs the unmount cleanup — pagehide does.
  useEffect(() => {
    window.addEventListener('pagehide', persistFeedSessionToStorage);
    return () =>
      window.removeEventListener('pagehide', persistFeedSessionToStorage);
  }, [persistFeedSessionToStorage]);

  /**
   * Hard refresh — hydrate the tab-storage snapshot after the first render
   * (SSR and hydration both show the shell), then swap the list in before
   * paint. The main load effect sees the ref and skips a duplicate fetch.
   */
  useLayoutEffect(() => {
    if (restoredSessionRef.current || walletLoading) return;
    if (sessionRestoreCheckedRef.current) return;
    sessionRestoreCheckedRef.current = true;
    const snap = peekHomeFeedSession(undefined, {
      viewerAccountId: accountId,
    });
    if (!snap) return;
    restoredSessionRef.current = snap;
    feedWindowCacheRef.current?.prime(snap.blockHeights);
    postsRef.current = snap.posts;
    postsLengthRef.current = snap.posts.length;
    seenPostKeysRef.current = feedPostKeySet(snap.posts);
    standingSourcesRef.current = snap.standingNetworkIds
      ? [...snap.standingNetworkIds]
      : null;
    if (standingSourcesRef.current?.length) {
      rememberOutgoingStandingSources(standingSourcesRef.current);
    }
    nextOffsetRef.current = snap.nextOffset;
    nextBeforeBlockHeightRef.current = snap.nextBeforeBlockHeight;
    nextBeforeHeatRef.current = snap.nextBeforeHeat;
    nextBeforeEventKeyRef.current = snap.nextBeforeEventKey;
    offsetShiftAppliedRef.current = snap.offsetShiftApplied;
    feedSessionKeyRef.current = snap.sessionKey;
    paintedViewerAccountIdRef.current =
      snap.viewerAccountId ?? connectedViewerRef.current;
    scrollMemoryRef.current = createListScrollMemory(snap.scrollTop);
    const hydratedAnchorKey = snap.scrollAnchorKey?.trim();
    if (hydratedAnchorKey) {
      const hydratedAnchor: FeedScrollAnchor = {
        key: hydratedAnchorKey,
        top:
          typeof snap.scrollAnchorTop === 'number' &&
          Number.isFinite(snap.scrollAnchorTop)
            ? snap.scrollAnchorTop
            : 0,
      };
      reRankAnchorRef.current = hydratedAnchor;
      setReRankAnchor(hydratedAnchor);
    }
    if (snap.scrollTop > 2) setFeedWindowReady(false);
    ssrBootstrapDoneRef.current = true;
    isLoadingRef.current = false;
    if (
      snap.quoted != null &&
      snap.memberships != null &&
      snap.tallies != null
    ) {
      sidePaintSavedRef.current = true;
      quotedSeedRef.current = snap.quoted;
      pollSeedRef.current = snap.tallies;
      daoSeedRef.current = snap.memberships;
      if (snap.engagement) engagementSeedRef.current = snap.engagement;
      setQuotedSeed(snap.quoted);
      setPollSeed(snap.tallies);
      setDaoSeed(snap.memberships);
      if (snap.engagement) setEngagementSeed(snap.engagement);
    }
    setPosts(filterDeletedPersonalPosts(snap.posts));
    setStandingNetworkIds(
      snap.standingNetworkIds ? [...snap.standingNetworkIds] : null
    );
    setNextOffset(snap.nextOffset);
    setNextBeforeBlockHeight(snap.nextBeforeBlockHeight);
    setNextBeforeHeat(snap.nextBeforeHeat);
    setNextBeforeEventKey(snap.nextBeforeEventKey);
    setSsrBootstrapDone(true);
    setIsLoading(false);
  }, [accountId, walletLoading]);

  // After the storage read above. Memory only, so a cold seed cannot
  // overwrite a saved tab list. Leaving remounts from this copy.
  useLayoutEffect(() => {
    const painted = paintedViewerAccountIdRef.current;
    const connected = connectedViewerRef.current;
    if (
      (painted ?? null) !== (connected ?? null) &&
      !(painted && connected && accountIdsEqual(painted, connected))
    ) {
      return;
    }
    persistFeedSession({ storage: false });
  });

  // Append re-rank captured an anchor just before setPosts; put the row
  // back at its viewport offset before paint so the merge is invisible.
  // Keep for a few frames if the pin has not mounted yet; clear when the
  // key left the working set so idle trim is not stuck forever.
  // Session back-nav seeds this same pin. Land the saved line first —
  // pinning from the top expands the window around that row and the later
  // scroll restore then undoes the pin.
  useLayoutEffect(() => {
    if (!reRankAnchor) {
      reRankAnchorMissRef.current = 0;
      sessionPinSettleFramesRef.current = 0;
      return;
    }
    const node = scrollRootRef.current;
    const memory = scrollMemoryRef.current;
    if (node && memory && !memory.userAdjusted && memory.pending != null) {
      if (!applyListScrollRestore(node, memory.pending)) {
        return;
      }
      memory.pending = null;
      memory.landed = node.scrollTop;
    }
    if (restoreFeedAnchor(node, reRankAnchor)) {
      reRankAnchorMissRef.current = 0;
      if (node && memory) {
        memory.landed = node.scrollTop;
      }
      // Keep the session pin until the window is on. Clearing it here lets
      // the spacer pass move the row before heights settle.
      if (!feedWindowReady) return;
      if (sessionPinSettleFramesRef.current < 12) {
        sessionPinSettleFramesRef.current += 1;
        const epoch = sessionPinSettleFramesRef.current;
        requestAnimationFrame(() => {
          if (sessionPinSettleFramesRef.current !== epoch) return;
          const live = scrollRootRef.current;
          const anchor = reRankAnchorRef.current;
          if (live && anchor) restoreFeedAnchor(live, anchor);
          setSessionPinSettleEpoch(epoch);
        });
        return;
      }
      if (memory) memory.pending = null;
      setReRankAnchor(null);
      return;
    }
    const keyStillPresent = feedBlockKeyStateRef.current.some(
      (entry) => entry.key === reRankAnchor.key
    );
    reRankAnchorMissRef.current += 1;
    if (!keyStillPresent || reRankAnchorMissRef.current > 3) {
      reRankAnchorMissRef.current = 0;
      setReRankAnchor(null);
    }
  }, [feedWindowReady, posts, reRankAnchor, sessionPinSettleEpoch]);

  // Sort replace lands after the window pins the previously visible row.
  // Jump once the new sort is the painted list so that pin cannot keep
  // the old post on screen.
  useLayoutEffect(() => {
    if (!sortJumpPendingRef.current) return;
    const painted = feedSessionKeyRef.current
      ? parseHomeFeedSessionKey(feedSessionKeyRef.current)
      : null;
    if (!painted || painted.sort !== sort) return;
    jumpFeedToNewest(scrollRootRef.current);
    scrollMemoryRef.current = createListScrollMemory(0);
    reRankAnchorRef.current = null;
    setReRankAnchor(null);
    sortJumpPendingRef.current = false;
  }, [posts, sort]);

  useEffect(() => {
    reRankAnchorRef.current = reRankAnchor;
  }, [reRankAnchor]);

  // Drop quote/poll/dao/engagement keys for rows no longer in the model
  // (refresh replace, jump-to-newest tail trim). Load-more only adds keys.
  // Fill engagement gaps from row public counts so speculative / SSR rows
  // never sit in `countsReady=false` while a later batch lands.
  useEffect(() => {
    setQuotedSeed((current) => quotedForPosts(posts, current));
    setPollSeed((current) => recordForPosts(posts, current, postKey) ?? {});
    setDaoSeed(
      (current) =>
        recordForPosts(posts, current, (post) =>
          post.accountId.trim().toLowerCase()
        ) ?? {}
    );
    setEngagementSeed((current) => {
      const trimmed = current
        ? (recordForPosts(posts, current, postKey) ?? {})
        : {};
      return fillEngagementSeedFromFeedRows(trimmed, posts);
    });
  }, [posts]);

  /**
   * Cold open — ask for the feed this browser expects (Pulse for a
   * remembered account) before the wallet finishes restoring. The main load
   * reuses that request only when the settled account, lens, and sort match.
   */
  const earlyFeedRef = useRef<{
    sessionKey: string;
    request: ReturnType<typeof fetchHomeFeedPageClient>;
    reloadNonce: number | null;
  } | null>(null);
  const earlyFeedRequestedRef = useRef(false);
  useLayoutEffect(() => {
    if (earlyFeedRequestedRef.current) return;
    earlyFeedRequestedRef.current = true;
    const expectedAccount = walletLoading
      ? (readE2eWalletAccountId() ?? accountId ?? readStoredWalletAccountId())
      : accountId;
    const expectedLens = readStoredHomeFeedLens(expectedAccount != null);
    const expectedSort = readHomeFeedSort();
    if (expectedAccount) syncHomeFeedLensCookie(expectedLens);
    const expectedKey = homeFeedSessionKey({
      lens: expectedLens,
      sort: expectedSort,
      focusKey: null,
      accountId: expectedAccount,
    });
    if (
      !shouldRequestSpeculativeFeedPage({
        restoredSession: restoredSessionRef.current,
        hasFocus: activeFocus != null,
        seededKey: feedSessionKeyRef.current,
        expectedKey,
      })
    ) {
      return;
    }
    const request = fetchHomeFeedPageClient(
      expectedLens,
      expectedAccount,
      { offset: 0 },
      null,
      expectedSort
    );
    // The main load owns the error surface and retries a failed early read.
    request.catch(() => {});
    earlyFeedRef.current = {
      sessionKey: expectedKey,
      request,
      reloadNonce: null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Warm post + drop sheets as soon as rows exist so the first tap usually
   * hits a cached chunk. Open still awaits (safety; no blank sheet).
   */
  const threadWarmRef = useRef(false);
  useEffect(() => {
    if (threadWarmRef.current || posts.length === 0) return;
    threadWarmRef.current = true;
    warmFeedOpenChunks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts.length > 0]);

  const accountWarmRef = useRef(false);
  const feedOnScreen = lensReady && posts.length > 0;
  useEffect(() => {
    if (accountWarmRef.current || !feedOnScreen || !isConnected) return;
    return scheduleThreadIdle(() => {
      accountWarmRef.current = true;
      warmAccountChunks();
    });
  }, [feedOnScreen, isConnected]);

  useListScrollRestore(scrollRootRef, scrollMemoryRef, visiblePosts.length);

  useLayoutEffect(() => {
    if (feedWindowReady) return;
    let raf = 0;
    let frames = 0;
    const check = () => {
      const node = scrollRootRef.current;
      const pending = scrollMemoryRef.current.pending;
      if (
        !(node instanceof HTMLElement) ||
        pending == null ||
        listScrollRestoreLanded(node, pending)
      ) {
        setFeedWindowReady(true);
        return;
      }
      if (frames++ < 90) {
        raf = requestAnimationFrame(check);
        return;
      }
      setFeedWindowReady(true);
    };
    check();
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [feedWindowReady]);

  useEffect(() => {
    nextOffsetRef.current = nextOffset;
  }, [nextOffset]);

  useEffect(() => {
    nextBeforeBlockHeightRef.current = nextBeforeBlockHeight;
  }, [nextBeforeBlockHeight]);

  useEffect(() => {
    nextBeforeHeatRef.current = nextBeforeHeat;
  }, [nextBeforeHeat]);

  useEffect(() => {
    nextBeforeEventKeyRef.current = nextBeforeEventKey;
  }, [nextBeforeEventKey]);

  useEffect(() => {
    postsLengthRef.current = posts.length;
    postsRef.current = posts;
    rememberFeedPostKeys(seenPostKeysRef.current, posts);
  }, [posts]);

  const prevConnectedViewerRef = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    // The account this page settles on is not a switch. Only rows painted
    // for someone else (a public seed under a signed-in viewer) clear.
    if (walletLoading) return;
    const prev = prevConnectedViewerRef.current;
    prevConnectedViewerRef.current = accountId;
    if (prev === undefined) {
      if (postsLengthRef.current === 0) {
        paintedViewerAccountIdRef.current = accountId;
        return;
      }
      if (
        !homeFeedRestoredViewerMismatch(
          paintedViewerAccountIdRef.current ?? undefined,
          accountId
        )
      ) {
        return;
      }
    } else if (
      (prev ?? null) === (accountId ?? null) ||
      (prev != null && accountId != null && accountIdsEqual(prev, accountId))
    ) {
      return;
    }

    restoredSessionRef.current = null;
    feedSessionKeyRef.current = null;
    paintedViewerAccountIdRef.current = accountId;
    postsRef.current = [];
    postsLengthRef.current = 0;
    seenPostKeysRef.current = new Set();
    standingSourcesRef.current = null;
    setStandingNetworkIds(null);
    offsetShiftAppliedRef.current = 0;
    clearFeedPageCursor();
    ssrBootstrapDoneRef.current = false;
    setSsrBootstrapDone(false);
    ssrHotGlobalSkipRef.current = false;
    setPosts([]);
    setLoadError(null);
    setQuotedSeed({});
    setPollSeed({});
    setDaoSeed({});
    setEngagementSeed(null);
    quotedSeedRef.current = {};
    pollSeedRef.current = {};
    daoSeedRef.current = {};
    engagementSeedRef.current = null;
    sidePaintSavedRef.current = false;
    sessionRestoreReloadNonceRef.current += 1;
    setReloadNonce((value) => value + 1);
    jumpFeedToNewest(scrollRootRef.current);
    scrollMemoryRef.current = createListScrollMemory(0);
    reRankAnchorRef.current = null;
    setReRankAnchor(null);
  }, [accountId, clearFeedPageCursor, walletLoading]);

  useEffect(() => {
    isRefreshingRef.current = isRefreshing;
  }, [isRefreshing]);

  useEffect(() => {
    isLoadingMoreRef.current = isLoadingMore;
  }, [isLoadingMore]);

  useEffect(() => {
    unseenPostsRef.current = unseenPosts;
  }, [unseenPosts]);

  const clearUnseenPosts = useCallback(() => {
    setUnseenPosts(EMPTY_UNSEEN_FEED_SUMMARY);
  }, []);

  const feedScrollTop = useCallback(() => {
    const root = scrollRootRef.current;
    if (!root) return 0;
    const lenisTop = getAppLenis(root)?.scroll ?? 0;
    return Math.max(root.scrollTop, lenisTop);
  }, []);

  /** Head inserts do not move a keyset edge — no offset compensation. */
  const growFeedWindow = useCallback((_insertedCount: number) => {}, []);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  useEffect(() => {
    ssrBootstrapDoneRef.current = ssrBootstrapDone;
  }, [ssrBootstrapDone]);

  // This tab's sort wins over the shared cookie the server seeded from.
  useLayoutEffect(() => {
    if (sortInitializedRef.current) return;
    sortInitializedRef.current = true;
    const storedSort = readHomeFeedSort();
    syncHomeFeedSortCookie(storedSort);
    if (storedSort === initialSort) return;
    setSort(storedSort);
    if (initialPage == null || restoredSessionRef.current) return;
    // Another tab's sort was seeded. Show the skeleton until this one loads.
    postsRef.current = [];
    postsLengthRef.current = 0;
    seenPostKeysRef.current = new Set();
    feedSessionKeyRef.current = null;
    ssrHotGlobalSkipRef.current = false;
    ssrBootstrapDoneRef.current = false;
    isLoadingRef.current = true;
    clearFeedPageCursor();
    setPosts([]);
    setSsrBootstrapDone(false);
    setIsLoading(true);
  }, [clearFeedPageCursor, initialPage, initialSort]);

  useLayoutEffect(() => {
    setLens(readStoredHomeFeedLens(isConnected));
    if (walletLoading) return;
    setLensReady(true);
  }, [isConnected, walletLoading]);

  useEffect(() => {
    setSavedFeeds(readHomeSavedFeeds());
  }, []);

  const activeLens = resolveHomeFeedLens(lens, isConnected);

  const stoodWithAccountIds = useMemo(() => {
    if (activeFocus || !standingNetworkIds?.length) return undefined;
    // Keep Pulse peeks painted through a refresh, including a lens change
    // that has not swapped the rows yet.
    if (!isHomeFeedSocialLens(activeLens) && !isRefreshing) return undefined;
    return new Set(standingNetworkIds);
  }, [activeFocus, activeLens, isRefreshing, standingNetworkIds]);

  const includeForeignReplies = homeFeedIncludeForeignReplies(
    activeLens,
    activeFocus != null
  );
  includeForeignRepliesRef.current = includeForeignReplies;
  stoodWithAccountIdsRef.current = stoodWithAccountIds;
  const visibleCardCount = useMemo(
    () =>
      countVisibleHomeFeedCards(visiblePosts, {
        includeForeignReplies,
        stoodWithAccountIds,
      }),
    [includeForeignReplies, stoodWithAccountIds, visiblePosts]
  );

  const handleSortChange = useCallback((next: HomeFeedSort) => {
    sortJumpPendingRef.current = true;
    setSort(next);
    writeHomeFeedSort(next);
    // The new sort starts at its own head. The window would otherwise pin
    // the row that was on screen and leave that old post in view.
    jumpFeedToNewest(scrollRootRef.current);
    scrollMemoryRef.current = createListScrollMemory(0);
    reRankAnchorRef.current = null;
    setReRankAnchor(null);
  }, []);

  useEffect(() => {
    const fillSidePaint = (items: PostRow[]) => {
      if (items.length === 0 || clientRevealFlight.current !== 0) return;
      const flight = 1;
      clientRevealFlight.current = flight;
      // Quotes / tallies / DAO only — scarce hydrate runs once with engagement
      // soft-fill so the same page is never double-fetched.
      void loadFeedPaint(items).then(
        (paint) => {
          if (clientRevealFlight.current !== flight) return;
          sidePaintSavedRef.current = true;
          setQuotedSeed((current) => ({ ...current, ...paint.quoted }));
          setPollSeed((current) => ({ ...current, ...paint.tallies }));
          setDaoSeed((current) => ({ ...current, ...paint.memberships }));
        },
        () => {
          // Quotes, tallies, and marks fill when they can. The list stays.
        }
      );
    };
    const releaseColdLoad = (items: PostRow[]) => {
      const decision = coldLoadReveal({
        serverPainted,
        settleStarted: clientRevealFlight.current !== 0,
      });
      isRefreshingRef.current = false;
      setIsRefreshing(false);
      const loadingNow = nextColdLoadLoading(isLoadingRef.current, decision);
      if (loadingNow !== isLoadingRef.current) {
        isLoadingRef.current = loadingNow;
        setIsLoading(loadingNow);
      }
      // The server paint and a saved snapshot already have quotes, tallies,
      // and marks. A second read would land on the visible rows and move them.
      if (!serverPainted && !sidePaintSavedRef.current) fillSidePaint(items);
    };
    const focus = parseHomeFeedFocus({
      tag: tagParam,
      ticker: tickerParam,
      place: placeParam,
    });

    if (walletLoading || !lensReady) return;

    const sessionKey = homeFeedSessionKey({
      lens: activeLens,
      sort,
      focusKey: homeFeedFocusKey(focus),
      accountId,
    });
    const restored = restoredSessionRef.current;
    // A stand confirmed after the snapshot was written makes its standing
    // sources stale — social lenses re-resolve instead of adopting it.
    const restoredStandStale =
      isHomeFeedSocialLens(activeLens) &&
      (restored?.standEpoch ?? 0) !== getViewerStandEpoch();
    // A boost after the snapshot was written makes Hot order stale — soft
    // refetch merges the new head while scroll stays put.
    const restoredAmplifyStale =
      sort === 'hot' &&
      (restored?.amplifyEpoch ?? 0) !== getViewerAmplifyEpoch();
    if (
      restored &&
      shouldKeepRestoredHomeFeed({
        restoredKey: restored.sessionKey,
        sessionKey,
        paintedKey: feedSessionKeyRef.current,
        restoredCount: restored.posts.length,
        paintedCount: postsLengthRef.current,
        reloadNonce,
        restoreReloadNonce: sessionRestoreReloadNonceRef.current,
        standStale: restoredStandStale,
        amplifyStale: restoredAmplifyStale,
        viewerAccountId: accountId,
        restoredViewerAccountId: restored.viewerAccountId,
      })
    ) {
      standingSourcesRef.current = restored.standingNetworkIds
        ? [...restored.standingNetworkIds]
        : null;
      if (standingSourcesRef.current?.length) {
        rememberOutgoingStandingSources(standingSourcesRef.current);
      }
      setStandingNetworkIds(standingSourcesRef.current);
      feedSessionKeyRef.current = sessionKey;
      paintedViewerAccountIdRef.current = restored.viewerAccountId ?? accountId;
      setSsrBootstrapDone(true);
      ssrBootstrapDoneRef.current = true;
      // One restore only. Leaving this snapshot armed makes a later return
      // to the same sort skip the fetch and keep the previous list.
      restoredSessionRef.current = null;
      // Keep the restored paint, then refresh the head in the background.
      ssrHotGlobalSkipRef.current = false;
    } else {
      restoredSessionRef.current = null;
    }

    const early = earlyFeedRef.current;
    const earlyFeed =
      early &&
      shouldAdoptSpeculativeFeedPage({
        earlyKey: early.sessionKey,
        sessionKey,
        hasFocus: focus != null,
      }) &&
      (early.reloadNonce == null || early.reloadNonce === reloadNonce)
        ? early
        : null;
    if (earlyFeed) earlyFeed.reloadNonce = reloadNonce;
    else earlyFeedRef.current = null;

    // The seeded global page for this sort is already on screen.
    if (
      focus ||
      activeLens !== 'global' ||
      feedSessionKeyRef.current !== sessionKey
    ) {
      ssrHotGlobalSkipRef.current = false;
    }

    if (ssrHotGlobalSkipRef.current) {
      if (reloadNonce === ssrHotGlobalReloadNonceRef.current) {
        earlyFeedRef.current = null;
        releaseColdLoad(postsRef.current);
        return;
      }
      // Explicit reload (amplify reconcile, pull) may refresh once.
      ssrHotGlobalReloadNonceRef.current = reloadNonce;
    }

    const loadId = ++loadIdRef.current;
    appendInFlightRef.current = false;
    const previousStandingSources = standingSourcesRef.current;
    const previousNextOffset = nextOffsetRef.current;
    const previousBefore = nextBeforeBlockHeightRef.current;
    const previousBeforeHeat = nextBeforeHeatRef.current;
    const previousBeforeKey = nextBeforeEventKeyRef.current;
    hiddenWalksRef.current = 0;
    setHiddenWalkGaveUp(false);
    setLoadError(null);
    clearUnseenPosts();

    const mergeHead =
      feedSessionKeyRef.current === sessionKey && postsLengthRef.current > 0;
    if (!mergeHead) {
      offsetShiftAppliedRef.current = 0;
    }

    const keepPrevious = shouldKeepPaintedHomeFeedDuringLoad({
      paintedKey: feedSessionKeyRef.current,
      sessionKey,
      paintedCount: postsLengthRef.current,
      paintedViewerAccountId: paintedViewerAccountIdRef.current,
      viewerAccountId: accountId,
    });
    if (!keepPrevious && postsLengthRef.current > 0) {
      setPosts([]);
      postsRef.current = [];
      postsLengthRef.current = 0;
      feedSessionKeyRef.current = null;
    }
    if (keepPrevious) {
      const refresh = slowRefreshReveal();
      isRefreshingRef.current = refresh.refreshing;
      isLoadingRef.current = refresh.loading;
      setIsRefreshing(refresh.refreshing);
      setIsLoading(refresh.loading);
    } else {
      standingSourcesRef.current = null;
      setStandingNetworkIds(null);
      isLoadingRef.current = true;
      isRefreshingRef.current = false;
      setIsLoading(true);
      setIsRefreshing(false);
      clearFeedPageCursor();
    }
    setIsLoadingMore(false);

    void (async () => {
      try {
        const fetchHead = () =>
          fetchHomeFeedPageClient(
            activeLens,
            accountId,
            { offset: 0 },
            null,
            sort
          );
        const result = focus
          ? {
              page: await loadFocusedFeedPage(focus, { offset: 0 }, { sort }),
              standingSources: null as string[] | null,
            }
          : await (earlyFeed
              ? earlyFeed.request.catch(fetchHead)
              : fetchHead());

        if (!isCurrentLoadingRequest(loadIdRef.current, loadId)) return;
        earlyFeedRef.current = null;

        const standingArriving =
          Boolean(result.standingSources?.length) &&
          !standingSourcesRef.current?.length;
        if (standingArriving && postsLengthRef.current > 0) {
          // Standing peeks attach under painted blocks — hold before paint.
          holdFeedScrollAnchor();
        }
        standingSourcesRef.current = result.standingSources;
        if (result.standingSources?.length) {
          rememberOutgoingStandingSources(result.standingSources);
        }
        setStandingNetworkIds(result.standingSources);
        const items = result.page.items;
        let insertedCount = 0;
        if (mergeHead && postsLengthRef.current > 0) {
          // Keep the visible card glued while Hot reorders or Recent prepends.
          holdFeedScrollAnchor();
        }
        // Rows + public count seed first. Quotes/tallies/DAO and the full
        // engagement map (amplify gaps) soft-fill — never block setPosts.
        setPosts((current) => {
          if (mergeHead && current.length > 0) {
            const merged =
              sort === 'hot'
                ? mergeHotFeedHead(current, items)
                : mergeHomeFeedHead(current, items);
            insertedCount = merged.insertedCount;
            revokeDroppedOptimisticMedia(current, merged.posts);
            return merged.posts;
          }
          revokeDroppedOptimisticMedia(current, items);
          return items;
        });
        setEngagementSeed((current) =>
          fillEngagementSeedFromFeedRows(current, items)
        );
        feedSessionKeyRef.current = sessionKey;
        paintedViewerAccountIdRef.current = accountId;
        if (mergeHead) {
          growFeedWindow(insertedCount);
        } else {
          applyFeedPageCursor(result.page);
        }
        setSsrBootstrapDone(true);
        ssrBootstrapDoneRef.current = true;
        fillSidePaint(items);
        {
          const sessionAtSoftFill = feedSessionKeyRef.current;
          const softClient = createReadOnlyOnSocialClient();
          void Promise.all([
            loadPostEngagementMap(softClient, items, {
              viewer: accountId,
            }),
            hydrateScarceEmbedsForPosts(softClient, items),
          ]).then(
            ([engagement, scarce]) => {
              if (feedSessionKeyRef.current !== sessionAtSoftFill) return;
              setEngagementSeed((current) => ({
                ...(current ?? {}),
                ...engagement,
              }));
              seedScarceEmbedsFromSsr(scarce, { notify: true });
            },
            () => {}
          );
        }
      } catch {
        if (!isCurrentLoadingRequest(loadIdRef.current, loadId)) return;
        earlyFeedRef.current = null;
        setLoadError('Could not load feed.');
        if (keepPrevious) {
          standingSourcesRef.current = previousStandingSources;
          setStandingNetworkIds(previousStandingSources);
          setNextOffset(previousNextOffset);
          nextOffsetRef.current = previousNextOffset;
          setNextBeforeBlockHeight(previousBefore);
          nextBeforeBlockHeightRef.current = previousBefore;
          setNextBeforeHeat(previousBeforeHeat);
          nextBeforeHeatRef.current = previousBeforeHeat;
          setNextBeforeEventKey(previousBeforeKey);
          nextBeforeEventKeyRef.current = previousBeforeKey;
        } else {
          setPosts([]);
          clearFeedPageCursor();
        }
      } finally {
        if (isCurrentLoadingRequest(loadIdRef.current, loadId)) {
          isLoadingRef.current = false;
          isRefreshingRef.current = false;
          setIsLoading(false);
          setIsRefreshing(false);
          setIsLoadingMore(false);
        }
      }
    })();

    return () => {
      loadIdRef.current += 1;
    };
  }, [
    accountId,
    activeFocusKey,
    activeLens,
    applyFeedPageCursor,
    clearFeedPageCursor,
    clearUnseenPosts,
    holdFeedScrollAnchor,
    serverPainted,
    lensReady,
    reloadNonce,
    sort,
    tagParam,
    tickerParam,
    placeParam,
    walletLoading,
    growFeedWindow,
  ]);

  const loadMore = useCallback(() => {
    // Never race a full load / soft refresh — a load-more here would bump
    // loadIdRef, cancel the refresh, and append onto a stale list.
    if (
      !canStartHomeFeedAppend({
        appendInFlight: appendInFlightRef.current,
        isLoading: isLoadingRef.current,
        isRefreshing: isRefreshingRef.current,
      })
    ) {
      return;
    }
    const beforeHeight = nextBeforeBlockHeightRef.current;
    const beforeHeat = nextBeforeHeatRef.current;
    const beforeKey = nextBeforeEventKeyRef.current?.trim();
    // Keyset-complete only — never offset load-more (page-1 replay risk).
    if (
      beforeHeight === undefined ||
      !beforeKey ||
      (sort === 'hot' && beforeHeat === undefined)
    ) {
      return;
    }

    const focus = parseHomeFeedFocus({
      tag: tagParam,
      ticker: tickerParam,
      place: placeParam,
    });

    const cursor: HomeFeedPageCursor = {
      beforeBlockHeight: beforeHeight,
      beforeEventHeight: beforeHeight,
      beforeEventHeat: beforeHeat,
      beforeEventKey: beforeKey,
    };

    const loadId = ++loadIdRef.current;
    appendInFlightRef.current = true;
    setIsLoadingMore(true);
    setLoadError(null);

    void (async () => {
      try {
        const result = focus
          ? {
              page: await loadFocusedFeedPage(focus, cursor, { sort }),
              standingSources: standingSourcesRef.current,
            }
          : await fetchHomeFeedPageClient(
              activeLens,
              accountId,
              cursor,
              standingSourcesRef.current,
              sort
            );

        if (!isCurrentLoadingRequest(loadIdRef.current, loadId)) return;

        if (result.standingSources) {
          const standingArriving =
            Boolean(result.standingSources.length) &&
            !standingSourcesRef.current?.length;
          if (standingArriving && postsLengthRef.current > 0) {
            holdFeedScrollAnchor();
          }
          standingSourcesRef.current = result.standingSources;
          if (result.standingSources.length) {
            rememberOutgoingStandingSources(result.standingSources);
          }
          setStandingNetworkIds(result.standingSources);
        }

        if (postsLengthRef.current > 0) {
          // Append can join an orphan into its parent (or Focus Hot re-rank).
          // Hold so coalesce height growth does not move the reader.
          holdFeedScrollAnchor();
        }
        const appended = result.page.items;
        // Keep the accumulated list on append — sync head trim orphans
        // scroll-up. Idle memory trim bounds the JS working set after
        // scroll settles; DOM windowing already bounds render.
        setPosts((current) => {
          const merged = mergeFeedPosts(current, appended);
          return focus != null && sort === 'hot'
            ? sortPostsByHot(merged)
            : merged;
        });
        setEngagementSeed((current) =>
          fillEngagementSeedFromFeedRows(current, appended)
        );
        applyFeedPageCursor(result.page);
        const sessionAtSoftFill = feedSessionKeyRef.current;
        const appendClient = createReadOnlyOnSocialClient();
        void Promise.all([
          loadFeedPaint(appended),
          loadPostEngagementMap(appendClient, appended, {
            viewer: accountId,
          }),
          hydrateScarceEmbedsForPosts(appendClient, appended),
        ]).then(
          ([appendedPaint, appendedEngagement, appendedScarce]) => {
            if (feedSessionKeyRef.current !== sessionAtSoftFill) return;
            sidePaintSavedRef.current = true;
            setQuotedSeed((current) => ({
              ...current,
              ...appendedPaint.quoted,
            }));
            setPollSeed((current) => ({
              ...current,
              ...appendedPaint.tallies,
            }));
            setDaoSeed((current) => ({
              ...current,
              ...appendedPaint.memberships,
            }));
            setEngagementSeed((current) => ({
              ...(current ?? {}),
              ...appendedEngagement,
            }));
            seedScarceEmbedsFromSsr(appendedScarce, { notify: true });
          },
          () => {}
        );
      } catch {
        // Keep the current list; restore the keyset so Retry can append again.
        if (isCurrentLoadingRequest(loadIdRef.current, loadId)) {
          nextBeforeBlockHeightRef.current = beforeHeight;
          setNextBeforeBlockHeight(beforeHeight);
          nextBeforeHeatRef.current = beforeHeat;
          setNextBeforeHeat(beforeHeat);
          nextBeforeEventKeyRef.current = beforeKey;
          setNextBeforeEventKey(beforeKey);
          const painted = countVisibleHomeFeedCards(
            filterHiddenAuthors(postsRef.current),
            {
              includeForeignReplies: homeFeedIncludeForeignReplies(
                activeLens,
                focus != null
              ),
            }
          );
          if (painted === 0) {
            setLoadError('Could not load feed.');
          } else {
            setLoadError('Could not load more posts.');
          }
        }
      } finally {
        if (isCurrentLoadingRequest(loadIdRef.current, loadId)) {
          setIsLoadingMore(false);
          appendInFlightRef.current = false;
          // Idle trim after append settles — never sync-trim inside setPosts.
          scheduleMemoryTrimRef.current();
        }
      }
    })();
  }, [
    accountId,
    activeLens,
    applyFeedPageCursor,
    holdFeedScrollAnchor,
    sort,
    tagParam,
    tickerParam,
    placeParam,
  ]);

  const hasMore = homeFeedHasMore({
    nextBeforeBlockHeight,
    nextBeforeEventKey,
    nextBeforeHeat,
  });
  const showLoadMoreSentinel = hasMore && visibleCardCount > 0;
  const walkingHiddenPage =
    visibleCardCount === 0 && hasMore && !loadError && !hiddenWalkGaveUp;

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled:
      showLoadMoreSentinel && !isLoading && !isLoadingMore && !isRefreshing,
    onIntersect: loadMore,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  useEffect(() => {
    if (
      !walkingHiddenPage ||
      isLoading ||
      isRefreshing ||
      isLoadingMore ||
      loadError
    ) {
      return;
    }
    if (hiddenWalksRef.current >= 4) {
      setHiddenWalkGaveUp(true);
      return;
    }
    hiddenWalksRef.current += 1;
    loadMore();
  }, [
    isLoading,
    isLoadingMore,
    isRefreshing,
    loadError,
    loadMore,
    walkingHiddenPage,
  ]);

  const clearFocusSearch = useCallback(() => {
    const discoverHref = homeFeedFocusDiscoverReturnHref(previousInAppHref());
    // Discover tab URLs are native history entries. router.back() can skip
    // them, so Clear steps the address bar onto the Discover place that opened.
    if (discoverHref && beginPop()) {
      window.history.back();
      return;
    }
    if (discoverHref && popInApp()) return;
    router.replace(homeFeedFocusClearPath(), { scroll: false });
  }, [beginPop, popInApp, previousInAppHref, router]);

  const handleLensChange = useCallback(
    (next: HomeFeedLens) => {
      const resolved = resolveHomeFeedLens(next, isConnected);
      setLens(resolved);
      writeStoredHomeFeedLens(resolved);
      router.replace(homeFeedFocusClearPath(), { scroll: false });
    },
    [isConnected, router]
  );

  const handleCommitFocus = useCallback(
    (focus: HomeFeedFocus) => {
      router.replace(homeFeedFocusPath(focus), { scroll: false });
    },
    [router]
  );

  const handleAddSavedFeed = useCallback(
    (focus: HomeFeedFocus) => {
      setSavedFeeds(addHomeSavedFeed(focus));
      handleCommitFocus(focus);
    },
    [handleCommitFocus]
  );

  const handleSelectSavedFeed = useCallback(
    (feed: HomeSavedFeed) => {
      handleCommitFocus(homeSavedFeedFocus(feed));
    },
    [handleCommitFocus]
  );

  const handleRemoveSavedFeed = useCallback(
    (id: string) => {
      const removed = savedFeeds.find((feed) => feed.id === id);
      setSavedFeeds(removeHomeSavedFeed(id));
      if (
        removed &&
        activeFocusKey &&
        homeFeedFocusKey(homeSavedFeedFocus(removed)) === activeFocusKey
      ) {
        clearFocusSearch();
      }
    },
    [activeFocusKey, clearFocusSearch, savedFeeds]
  );

  const retryLoad = useCallback(() => {
    setReloadNonce((value) => value + 1);
  }, []);

  const retainFeedWindowHeights = useCallback((kept: readonly PostRow[]) => {
    const blocks = coalesceFeedThreads([...kept], {
      includeForeignReplies: includeForeignRepliesRef.current,
      stoodWithAccountIds: stoodWithAccountIdsRef.current,
    });
    const assigned = assignStableFeedBlockKeys(
      blocks,
      feedBlockKeyStateRef.current
    );
    feedBlockKeyStateRef.current = assigned.state;
    feedWindowCacheRef.current?.retain(assigned.keys);
  }, []);

  /** Clamp cursors, revoke media, retain heights after any working-set cut. */
  const commitTrimmedWorkingSet = useCallback(
    (kept: PostRow[], current: PostRow[]): PostRow[] => {
      if (kept.length === current.length) return current;
      revokeDroppedOptimisticMedia(current, kept);
      const clamped = clampHomeFeedCursorAfterTrim({
        posts: kept,
        nextOffset: nextOffsetRef.current,
        nextBeforeBlockHeight: nextBeforeBlockHeightRef.current,
        nextBeforeHeat: nextBeforeHeatRef.current,
        nextBeforeEventKey: nextBeforeEventKeyRef.current,
        offsetShiftApplied: offsetShiftAppliedRef.current,
      });
      nextOffsetRef.current = clamped.nextOffset;
      setNextOffset(clamped.nextOffset);
      nextBeforeBlockHeightRef.current = clamped.nextBeforeBlockHeight;
      setNextBeforeBlockHeight(clamped.nextBeforeBlockHeight);
      nextBeforeHeatRef.current = clamped.nextBeforeHeat;
      setNextBeforeHeat(clamped.nextBeforeHeat);
      nextBeforeEventKeyRef.current = clamped.nextBeforeEventKey;
      setNextBeforeEventKey(clamped.nextBeforeEventKey);
      offsetShiftAppliedRef.current = clamped.offsetShiftApplied;
      retainFeedWindowHeights(kept);
      return kept;
    },
    [retainFeedWindowHeights]
  );

  const trimFarBelowAfterJump = useCallback(() => {
    setPosts((current) => {
      const { posts: kept } = trimHomeFeedWorkingSetKeepingHead(current);
      return commitTrimmedWorkingSet(kept, current);
    });
  }, [commitTrimmedWorkingSet]);

  const maybeTrimFeedMemory = useCallback(() => {
    if (
      isLoadingRef.current ||
      isRefreshingRef.current ||
      appendInFlightRef.current ||
      isLoadingMoreRef.current ||
      reRankAnchorRef.current
    ) {
      return;
    }
    const current = postsRef.current;
    if (current.length <= HOME_FEED_WORKING_SET_POSTS) return;
    const trimmed = planHomeFeedMemoryTrim({
      posts: current,
      scrollTop: feedScrollTop(),
    });
    if (trimmed.droppedHead.length === 0 && trimmed.droppedTail.length === 0) {
      return;
    }
    // Head drop shifts document flow — pin the visible row for one restore.
    // Tail-only cuts leave scroll alone.
    if (homeFeedMemoryTrimNeedsScrollAnchor(trimmed)) {
      holdFeedScrollAnchor();
    }
    setPosts((live) => {
      // Append / refresh won the race — leave their list alone.
      if (live !== current) return live;
      return commitTrimmedWorkingSet(trimmed.posts, live);
    });
  }, [commitTrimmedWorkingSet, feedScrollTop, holdFeedScrollAnchor]);

  const scheduleMemoryTrim = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (memoryTrimTimerRef.current != null) {
      window.clearTimeout(memoryTrimTimerRef.current);
    }
    memoryTrimTimerRef.current = window.setTimeout(() => {
      memoryTrimTimerRef.current = null;
      maybeTrimFeedMemory();
    }, HOME_FEED_MEMORY_TRIM_IDLE_MS);
  }, [maybeTrimFeedMemory]);
  scheduleMemoryTrimRef.current = scheduleMemoryTrim;

  const onBlockKeyState = useCallback((state: FeedBlockKeyState[]) => {
    feedBlockKeyStateRef.current = state;
  }, []);

  useEffect(() => {
    const node = scrollRootRef.current;
    if (!(node instanceof HTMLElement)) return;
    // Lenis animates scrollTop with untrusted events — still note the line
    // and schedule idle trim. Catch-up / re-rank guards live inside trim.
    const onScroll = () => {
      noteHomeFeedSessionScroll(node.scrollTop);
      const anchor = captureVisibleFeedAnchor(node);
      if (anchor) lastFeedAnchorRef.current = anchor;
      scheduleMemoryTrim();
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      node.removeEventListener('scroll', onScroll);
      if (memoryTrimTimerRef.current != null) {
        window.clearTimeout(memoryTrimTimerRef.current);
        memoryTrimTimerRef.current = null;
      }
    };
  }, [posts.length, scheduleMemoryTrim]);

  const applyNewPosts = useCallback(() => {
    clearUnseenPosts();
    // Hold load-more before the jump so an append cannot cancel the head reload.
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    jumpFeedToNewest(scrollRootRef.current);
    // Reload merges the live head; trim far-below first so the underlay sheds
    // weight before the soft refresh paints.
    trimFarBelowAfterJump();
    setReloadNonce((value) => value + 1);
  }, [clearUnseenPosts, trimFarBelowAfterJump]);

  const probeNewPosts = useCallback(async () => {
    const focus = parseHomeFeedFocus({
      tag: tagParam,
      ticker: tickerParam,
      place: placeParam,
    });
    if (
      !lensReady ||
      walletLoading ||
      !homeFeedShowsTimelineChrome(activeLens, focus != null) ||
      isLoadingRef.current ||
      isRefreshingRef.current ||
      newPostsProbeInFlightRef.current ||
      postsLengthRef.current === 0 ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }

    newPostsProbeInFlightRef.current = true;

    try {
      // Always probe chronological head so “new” means newer content, not Hot churn.
      const result = focus
        ? {
            page: await loadFocusedFeedPage(
              focus,
              { offset: 0 },
              {
                limit: HOME_FEED_NEW_PROBE_SIZE,
              }
            ),
          }
        : await fetchHomeFeedPageClient(
            activeLens,
            accountId,
            { offset: 0 },
            standingSourcesRef.current,
            'recent',
            HOME_FEED_NEW_PROBE_SIZE,
            { fillVisible: false }
          );

      if (
        isLoadingRef.current ||
        isRefreshingRef.current ||
        postsLengthRef.current === 0
      ) {
        return;
      }

      const summary = summarizeUnseenFeedPosts(
        result.page.items,
        seenPostKeysRef.current,
        {
          includeForeignReplies: Boolean(focus),
          viewerAccountId: accountId,
          stoodWithAccountIds: focus ? undefined : stoodWithAccountIds,
        }
      );
      // A probe with no news must not re-render the feed — keep the prior
      // state object when the summary is unchanged.
      setUnseenPosts((prev) =>
        unseenFeedSummariesEqual(prev, summary) ? prev : summary
      );

      // The head probe only sees new posts — reconcile edits/deletions of
      // rows already on screen. Runs inside the try: a failed state query
      // must never remove rows.
      const reconcileTargets = selectFeedReconcileTargets(postsRef.current);
      if (
        reconcileTargets.length > 0 &&
        canRunHomeFeedReconcile({
          isLoading: isLoadingRef.current,
          isRefreshing: isRefreshingRef.current,
          postCount: postsLengthRef.current,
        })
      ) {
        const reader = createReadOnlyOnSocialClient();
        const freshRows = await reader.query.feed.statesByIds(reconcileTargets);
        if (
          canRunHomeFeedReconcile({
            isLoading: isLoadingRef.current,
            isRefreshing: isRefreshingRef.current,
            postCount: postsLengthRef.current,
          })
        ) {
          const { next, removedKeys, updatedKeys } = reconcileFeedRows(
            postsRef.current,
            freshRows,
            reconcileTargets
          );
          // The posts-effect sync resyncs postsRef/length/seen keys.
          if (feedListMutationNeedsScrollAnchor({ removedKeys, updatedKeys })) {
            holdFeedScrollAnchor();
            setPosts(next);
          }
        }
      }
    } catch {
      // Quiet — pill is best-effort; list stays as-is.
    } finally {
      newPostsProbeInFlightRef.current = false;
    }
  }, [
    accountId,
    activeLens,
    holdFeedScrollAnchor,
    lensReady,
    stoodWithAccountIds,
    tagParam,
    tickerParam,
    placeParam,
    walletLoading,
  ]);

  useEffect(() => {
    if (!lensReady || walletLoading) return;

    const tick = () => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      const root = scrollRootRef.current;
      if (root?.closest('[data-feed-session="covered"]')) return;
      void probeNewPosts();
    };

    const warmupId = window.setTimeout(
      tick,
      homeFeedSessionProbeDelayMs(sessionRestoredRef.current)
    );
    const intervalId = window.setInterval(tick, HOME_FEED_NEW_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(warmupId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [lensReady, probeNewPosts, walletLoading]);

  const destinationLabel = useMemo(() => {
    const dest = accountId ?? knownWalletAccount;
    return dest ? `@${dest} · Public` : 'Public';
  }, [accountId, knownWalletAccount]);

  const sendingReplyKeyRef = useRef<string | null>(null);
  const onReplySending = useCallback(
    (reply: PostRow | null, parent: PostRow) => {
      if (reply) {
        sendingReplyKeyRef.current = postKey(reply);
        openFeedOriginatedReplyThread(
          openPostThread,
          parent,
          reply,
          null,
          placeDepthRef.current
        );
        return;
      }
      const failed = sendingReplyKeyRef.current;
      sendingReplyKeyRef.current = null;
      if (failed) dispatchPersonalReplySendFailed(failed);
    },
    [openPostThread]
  );

  const onConfirmed = useCallback(
    (post: PostRow, parent?: PostRow | null) => {
      // Feed-list reply — open the thread with green focus; Back restores
      // underlay scroll. Do not yank the timeline to top (new roots only).
      if (parent) {
        sendingReplyKeyRef.current = null;
        openFeedOriginatedReplyThread(
          openPostThread,
          parent,
          post,
          null,
          placeDepthRef.current
        );
        return;
      }
      if (!shouldPrependOptimisticFeedPost(post)) return;
      clearUnseenPosts();
      let grown = 0;
      setPosts((current) => {
        const next = insertOptimisticFeedPost(current, post, parent);
        grown = next.length - current.length;
        return next;
      });
      // One new card at the head — not raw rows (reply + parent is still 1).
      if (grown > 0) growFeedWindow(1);
      // A covered sheet owns the gesture — do not ease the parked underlay
      // through every virtual band (that is what made long sessions sluggish).
      const root = scrollRootRef.current;
      if (root?.closest('[data-feed-session="covered"]')) return;
      jumpFeedToNewest(root);
    },
    [clearUnseenPosts, growFeedWindow, openPostThread]
  );

  const onUnreposted = useCallback(
    (target: PostRow) => {
      if (!accountId) return;
      const targetPath = postContentPath(target);
      setPosts((current) =>
        current.filter(
          (row) =>
            !(
              row.accountId === accountId &&
              row.refType === 'repost' &&
              row.refPath === targetPath
            )
        )
      );
    },
    [accountId]
  );

  // Reply open goes through composer / feed-dock onConfirmed only — not the
  // global reply event (that would re-open when an already-open thread replies).
  useEffect(() => subscribePersonalPostConfirmed(onConfirmed), [onConfirmed]);
  useEffect(() => {
    const stopDeleted = subscribePersonalPostDeleted((post) => {
      setPosts((current) =>
        current.filter(
          (row) =>
            !(row.accountId === post.accountId && row.postId === post.postId)
        )
      );
    });
    const stopFailed = subscribePersonalPostDeleteFailed((post) => {
      setPosts((current) => insertOptimisticFeedPost(current, post));
    });
    return () => {
      stopDeleted();
      stopFailed();
    };
  }, []);

  // Composer owns the path subscription. HomeFeed must not: opening a post
  // changes the URL, and a redraw here remeasures every mounted fold.
  const composerApiRef = useRef<HomeFeedComposerApi | null>(null);
  const replyHandler = useCallback((post: PostRow) => {
    composerApiRef.current?.openReply(post);
  }, []);
  const openFullReply = useCallback(
    (
      post: PostRow,
      draft?: Parameters<HomeFeedComposerApi['openFullReply']>[1]
    ) => {
      composerApiRef.current?.openFullReply(post, draft);
    },
    []
  );
  const quoteHandler = useMemo(
    () =>
      isConnected
        ? (post: PostRow) => {
            composerApiRef.current?.openQuote(post);
          }
        : undefined,
    [isConnected]
  );
  const repostHandler = useMemo(
    () =>
      isConnected
        ? (post: PostRow) => composerApiRef.current?.openRepost(post)
        : undefined,
    [isConnected]
  );
  const undoRepostHandler = useMemo(
    () =>
      isConnected
        ? (
            post: PostRow,
            viewerRepost: { postId: string; groupId?: string | null }
          ) => composerApiRef.current?.openUndoRepost(post, viewerRepost)
        : undefined,
    [isConnected]
  );

  // A stand confirmed anywhere in the tab re-resolves social-lens sources.
  useEffect(() => {
    if (!isHomeFeedSocialLens(activeLens)) return;
    return subscribeViewerStandConfirmed(() => {
      setReloadNonce((value) => value + 1);
    });
  }, [activeLens]);

  // Boost confirmed — soft-refresh Hot under a stable scroll (no catch-up chip).
  useEffect(() => {
    return subscribeViewerAmplifyConfirmed(() => {
      if (sort !== 'hot') return;
      setReloadNonce((value) => value + 1);
    });
  }, [sort]);

  const hasPaintedRows = visibleCardCount > 0;
  const loadingPresentation = isLoadingMore
    ? resolveAppLoadingPresentation('appending', { hasPaintedRows })
    : isLoading
      ? resolveAppLoadingPresentation('cold', { hasPaintedRows })
      : isRefreshing
        ? resolveAppLoadingPresentation('refreshing', { hasPaintedRows })
        : null;
  const errorPresentation = loadError
    ? resolveAppLoadingPresentation('error', { hasPaintedRows })
    : null;
  const showColdSkeleton =
    loadingPresentation === 'skeleton' ||
    (walkingHiddenPage && !isRefreshing && !isLoading);
  const showAppendPending = loadingPresentation === 'append-pending';
  const showEmpty =
    !isLoading &&
    !isRefreshing &&
    !isLoadingMore &&
    !loadError &&
    visibleCardCount === 0 &&
    (!hasMore || hiddenWalkGaveUp);
  const showFeed = visibleCardCount > 0;
  const pullRefresh = useHomeFeedPullRefresh({
    scrollRootRef,
    refreshing: isRefreshing,
    loading: isLoading,
    loadingMore: isLoadingMore,
    hasRows: showFeed,
    onRefresh: retryLoad,
  });
  const newPostsCountLabel = homeFeedNewPostsCountLabel(unseenPosts.count);
  const showNewPostsPill =
    Boolean(newPostsCountLabel) && showFeed && !isRefreshing && !isLoading;
  const toolbarHidden = useDockAutoHide(false, scrollRootRef);
  return (
    <HomeActiveFocusProvider focus={activeFocus}>
      <HomeFeedPlaceScreen
        placeDepthRef={placeDepthRef}
        title="Home"
        compactChrome
        glassChrome
        scrollRootRef={scrollRootRef}
        leading={null}
        toolbar={
          <OsAppChromeToolbarRail
            hidden={toolbarHidden}
            className="home-feed-compact-chrome"
          >
            <Link
              href={APP_DISCOVER_PATH}
              className="home-feed-discover-link"
              aria-label="Discover"
              title="Discover"
              scroll={false}
            >
              <OnSocialMark className="home-feed-discover-mark" aria-hidden />
            </Link>
            <HomeFeedChipBar
              lens={activeLens}
              onLensChange={handleLensChange}
              standingAvailable={isConnected}
              savedFeeds={savedFeeds}
              activeFocus={activeFocus}
              onSelectSavedFeed={handleSelectSavedFeed}
              onRemoveSavedFeed={handleRemoveSavedFeed}
              onClearFocus={clearFocusSearch}
              onNewFeed={() => setSavedFeedSheetOpen(true)}
            />
            {homeFeedShowsTimelineChrome(activeLens, activeFocus != null) ? (
              <HomeFeedSortToggle sort={sort} onSortChange={handleSortChange} />
            ) : null}
          </OsAppChromeToolbarRail>
        }
      >
        <OsAppChromePage className="home-feed">
          {loadError ? (
            errorPresentation === 'overlay' ? (
              <OsChromeListAlert message={loadError} onRetry={retryLoad} />
            ) : (
              <ListLoadError message={loadError} onRetry={retryLoad} />
            )
          ) : null}
          {engagementError ? (
            <OsChromeListAlert message={engagementError} />
          ) : null}

          <HomeFeedReveal
            showSkeleton={showColdSkeleton && !showFeed}
            skeleton={
              <PostRowSkeleton
                rows={4}
                frames={HOME_FEED_COLD_SKELETON_FRAMES}
              />
            }
          >
            {showEmpty ? (
              <OsPageBodyAppear>
                <HomeFeedEmpty
                  lens={activeLens}
                  focus={activeFocus}
                  isConnected={isConnected}
                />
              </OsPageBodyAppear>
            ) : showFeed ? (
              <>
                <PersonalFeedList
                  posts={visiblePosts}
                  includeForeignReplies={includeForeignReplies}
                  stoodWithAccountIds={stoodWithAccountIds}
                  showGuildAttribution
                  className={`home-feed-list${isRefreshing ? ' is-refreshing' : ''}${showNewPostsPill ? ' has-new-posts-chip' : ''}`}
                  initialEngagement={engagementSeed}
                  initialScarceEmbeds={initialScarceEmbeds}
                  quotedSeed={quotedSeed}
                  pollSeed={pollSeed}
                  daoMemberships={daoSeed}
                  windowSizeCache={feedWindowCacheRef.current}
                  pinnedFeedKey={reRankAnchor?.key ?? null}
                  windowingEnabled={feedWindowReady}
                  onBlockKeyState={onBlockKeyState}
                  onReply={replyHandler}
                  onExpandReply={openFullReply}
                  onQuote={quoteHandler}
                  onRepost={repostHandler}
                  onUndoRepost={undoRepostHandler}
                  onEngagementError={onEngagementError}
                />
                <HomeFeedLoadMoreFooter
                  loadMoreSentinelRef={loadMoreRef}
                  showSentinel={showLoadMoreSentinel}
                  showAppendPending={showAppendPending}
                />
              </>
            ) : null}
          </HomeFeedReveal>

          <HomeFeedComposerHost
            apiRef={composerApiRef}
            registerPen={Boolean(knownWalletAccount)}
            destinationLabel={destinationLabel}
            onConfirmed={onConfirmed}
            onReplySending={onReplySending}
            onUnreposted={onUnreposted}
          />
        </OsAppChromePage>

        <HomeFeedPullIndicator subscribe={pullRefresh.subscribe} />

        {showNewPostsPill ? (
          <HomeFeedNewPostsChip summary={unseenPosts} onClick={applyNewPosts} />
        ) : null}
      </HomeFeedPlaceScreen>

      <HomeSavedFeedSheet
        open={savedFeedSheetOpen}
        onClose={() => setSavedFeedSheetOpen(false)}
        onAddFocus={handleAddSavedFeed}
        existingFocusKeys={savedFocusKeys}
      />
    </HomeActiveFocusProvider>
  );
});

type HomeFeedComposerApi = Pick<
  ReturnType<typeof usePersonalComposer>,
  'openReply' | 'openFullReply' | 'openQuote' | 'openRepost' | 'openUndoRepost'
>;

/** Path and composer state stay here so a post open does not redraw Home. */
function HomeFeedComposerHost({
  apiRef,
  registerPen,
  destinationLabel,
  onConfirmed,
  onReplySending,
  onUnreposted,
}: {
  apiRef: RefObject<HomeFeedComposerApi | null>;
  registerPen: boolean;
  destinationLabel: string;
  onConfirmed: (post: PostRow, parent?: PostRow | null) => void;
  onReplySending: (reply: PostRow | null, target: PostRow) => void;
  onUnreposted: (target: PostRow) => void;
}) {
  const pathname = usePathname();
  const api = usePersonalComposer({
    registerPen,
    replyDockEnabled: pathname === APP_HOME_PATH,
    destinationLabel,
    onConfirmed,
    onReplySending,
    onUnreposted,
  });
  apiRef.current = api;
  return api.sheet;
}

/** Owns cover depth so HomeFeed does not redraw the list when a post opens. */
function HomeFeedPlaceScreen({
  placeDepthRef,
  children,
  ...screen
}: {
  placeDepthRef: RefObject<number>;
  children: ReactNode;
  title: string;
  compactChrome?: boolean;
  glassChrome?: boolean;
  scrollRootRef?: RefObject<HTMLElement | null>;
  leading?: ReactNode | null;
  toolbar?: ReactNode;
}) {
  const placeDepth = usePlaceDepth();
  placeDepthRef.current = placeDepth;
  const columnSession = feedColumnSession(placeDepth);
  return (
    <OsAppScreen {...screen} feedSession={columnSession}>
      <HomeFeedStableBody>{children}</HomeFeedStableBody>
    </OsAppScreen>
  );
}

/** Covering the column must not redraw the feed that is already painted. */
const HomeFeedStableBody = memo(function HomeFeedStableBody({
  children,
}: {
  children: ReactNode;
}) {
  return children;
});
