'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { postContentPath, type PostRow } from '@onsocial/sdk';
import { Divider, PulsingDots, replaceSheet } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { useOsInAppPop } from '@/components/providers/os-face-leave-provider';
import { AppStorageSheet } from '@/components/wallet/app-storage-sheet';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  submitPersonalRepost,
  submitPersonalUnrepost,
} from '@/features/home/submit-personal-post';
import {
  useRegisterComposeAction,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { useFeedReplyWriteDock } from '@/hooks/use-feed-reply-write-dock';
import { GUILDS_PAGE_CLASS } from '@/lib/os-chrome-page';
import { seedGuildChannelTitles } from '@/lib/guild-channel-titles';
import { SHEET_Z } from '@/lib/sheet-z';
import { useImmersiveTitleHandoff } from '@/hooks/use-immersive-title-handoff';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { writeDockDraftKey } from '@/lib/os-write-dock';
import { rememberPostTxHash } from '@/lib/post-tx-hash';
import { settleReplyConfirmation } from '@/lib/reply-posted';
import {
  clearWriteDockDraft,
  returnComposerDraft,
  writeDockExpandSeed,
} from '@/lib/os-write-dock-draft';
import { openFeedOriginatedReplyThread } from '@/features/home/feed-reply-open';
import {
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { PostRowSkeleton, postKey } from '@/features/home/post-card';
import {
  GuildFeedFilterList,
  GuildFeedFilterSkeleton,
} from '@/features/guilds/guild-feed-filter-list';
import { postMetaFromText } from '@/features/home/post-mentions';
import { placesMetaFromComposer } from '@/lib/post-place';
import {
  ComposerSheet,
  type ComposerMode,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import type { ComposerBeat } from '@/lib/composer-thread';
import {
  clearComposerThreadDraft,
  composerNewPostDraftKey,
  readComposerThreadDraft,
  writeComposerThreadDraft,
} from '@/lib/composer-thread-draft';
import {
  canPostToGuildSpace,
  canViewerPostInChannel,
  composerGuildSpaces,
  defaultComposerSpace,
  enabledGuildSpaces,
  guildSpaceById,
  guildSpaceFeedChannel,
  guildSpaceMatchesPostChannel,
} from '@/features/guilds/guild-structure';
import { inheritedGuildReplyFeedMeta } from '@/features/guilds/guild-post-feed-meta';
import { FeedThreadBlock } from '@/features/guilds/feed-thread-block';
import { feedBlockEstimatePx } from '@/features/home/feed-block-estimate';
import { useFeedWindow } from '@/features/home/use-feed-window';
import {
  collaborativeJoinNeedsStorage,
  guildMembershipStatusHint,
} from '@/features/guilds/guild-config';
import {
  GuildPageHero,
  GuildPageHeroSkeleton,
  guildPageHeroLook,
} from '@/features/guilds/guild-page-hero';
import { GuildAddMemberSheet } from '@/features/guilds/guild-add-member-sheet';
import { GuildFeedAddRoomSheet } from '@/features/guilds/guild-room-editor';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import {
  buildGuildFacepileIds,
  GuildFacepile,
} from '@/features/guilds/guild-facepile';
import { GuildMembershipConfirmDrawer } from '@/features/guilds/guild-membership-join-button';
import { GuildMemberRequestsSheet } from '@/features/guilds/guild-member-requests-sheet';
import { GuildMembersSheet } from '@/features/guilds/guild-members-sheet';
import { GuildEditSheet } from '@/features/guilds/guild-edit-sheet';
import { GuildFactsSheet } from '@/features/guilds/guild-facts-sheet';
import { GuildRoomsSheet } from '@/features/guilds/guild-rooms-sheet';
import {
  GuildHeroActions,
  guildHeroIconsForViewer,
  guildViewerOwnsShell,
} from '@/features/guilds/guild-hero-actions';
import {
  canConfigureGuild,
  canOpenGuildSettings,
} from '@/features/guilds/guild-settings-actions';
import { GuildSettingsSheet } from '@/features/guilds/guild-settings-sheet';
import { GuildGroupStorageSheet } from '@/features/guilds/guild-group-storage-sheet';
import { GuildProposalsSheet } from '@/features/guilds/guild-proposals-sheet';
import { GuildSpaceWritersSheet } from '@/features/guilds/guild-space-writers-sheet';
import {
  collectRelayTxHashes,
  guildPath,
  guildSheetPath,
  manageSheetFromShare,
  nextManageSheetFromRoute,
  type GuildManageSheetId,
  type GuildShareSheetId,
} from '@/features/guilds/guilds-data';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useUserStorageBalance } from '@/hooks/use-user-storage-balance';
import {
  coalesceFeedThreads,
  type FeedBlockKeyState,
} from '@/lib/feed-threads';
import {
  createGuildFeedHeightSlots,
  guildFeedHeightSlotKey,
  rememberGuildFeedHeightSlot,
  retainFeedWindowHeights,
  setGuildFeedBlockKeys,
} from '@/lib/feed-window-height-retain';
import { useStableFeedBlockKeys } from '@/features/home/use-stable-feed-block-keys';
import {
  HOME_FEED_MEMORY_TRIM_IDLE_MS,
  HOME_FEED_WORKING_SET_POSTS,
  homeFeedMemoryTrimNeedsScrollAnchor,
  planHomeFeedMemoryTrim,
  trimHomeFeedWorkingSetKeepingHead,
} from '@/lib/home-feed-working-set';
import { readAppScrollTop } from '@/lib/app-lenis-registry';
import {
  captureVisibleFeedAnchor,
  restoreFeedAnchor,
  type FeedScrollAnchor,
} from '@/features/home/home-feed-scroll-anchor';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { usePollVotes } from '@/hooks/use-poll-votes';
import { useQuotedPosts } from '@/hooks/use-quoted-posts';
import { withQuotedOriginals, withRepostOriginals } from '@/lib/post-relation';
import {
  applyMediaKindOverride,
  buildOptimisticMediaEntries,
} from '@/lib/post-media';
import { normalizeComposerContentLabels } from '@/lib/post-content-labels';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import type { GuildPageData } from '@/lib/load-guild-page';
import {
  readGroupStatsCreatedAt,
  resolveGuildMemberCount,
} from '@/features/guilds/guild-facts';
import { readGuildMembershipCache } from '@/lib/guild-membership-cache';
import { useGuildMembershipAction } from '@/features/guilds/use-guild-membership-action';
import type { GuildMembershipOutcome } from '@/features/guilds/guild-membership-action';
import {
  GUILD_FEED_LOAD_MORE_ERROR,
  pendingJoinRequest,
  type GuildFeedFilterId,
} from '@/features/guilds/guild-page-data';
import { useGuildPageData } from '@/features/guilds/use-guild-page-data';
import {
  dispatchPersonalQuoteConfirmed,
  dispatchPersonalReplyConfirmed,
  dispatchPersonalReplySendFailed,
} from '@/features/scarces/drop-compose-host';
import { seedScarceEmbedsFromSsr } from '@/features/scarces/scarce-embed-ledger';
import { isDropComposeDraftReady } from '@/features/scarces/drop-compose-draft';
import {
  submitGuildRootPost,
  subscribeGuildPostConfirmed,
} from '@/features/scarces/submit-guild-drop-post';
import { hydrateScarceEmbedsForPosts } from '@/lib/feed-paint-hydrate';
import { postOnsocialX } from '@/features/home/post-link-preview-flag';
import {
  txToastConfirming,
  txToastError,
  txToastInfo,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { useComposeFailure } from '@/hooks/use-compose-failure';
import { withComposeFailures } from '@/lib/compose-failure';

function isGuildManageSheet(
  sheet: string | null | undefined
): sheet is GuildManageSheetId {
  return sheet === 'proposals' || sheet === 'requests' || sheet === 'members';
}

/** Membership the hero and proposals sheet may trust. The indexer hint only fills the gap before chain ACL. */
export function guildKnownMember(input: {
  shellOwner: boolean;
  rosterMember: boolean;
  cachedMember: boolean;
  indexedMemberHint: boolean;
  viewerAccessResolved: boolean;
  viewerIsMember: boolean;
}): boolean {
  return (
    input.shellOwner ||
    input.rosterMember ||
    input.cachedMember ||
    (!input.viewerAccessResolved && input.indexedMemberHint) ||
    (input.viewerAccessResolved && input.viewerIsMember)
  );
}

export function LiveGuildPanel({
  groupId,
  initial = null,
  initialSheet = null,
  initialProposal = null,
}: {
  groupId: string;
  initial?: GuildPageData | null;
  initialSheet?: GuildShareSheetId | null;
  initialProposal?: string | null;
}) {
  const router = useRouter();
  const {
    accountId,
    isConnected,
    isLoading: walletLoading,
    connect,
  } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const [storageSheetOpen, setStorageSheetOpen] = useState(false);
  const [storageRefreshKey, setStorageRefreshKey] = useState(0);
  const userStorage = useUserStorageBalance(
    accountId,
    isConnected,
    storageRefreshKey
  );
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const reportFailure = useComposeFailure();
  const [composerSpaceId, setComposerSpaceId] = useState('general');
  const [feedFilter, setFeedFilter] = useState<{
    groupId: string;
    id: GuildFeedFilterId;
  }>({ groupId, id: 'all' });
  const selectedFeedFilterId =
    feedFilter.groupId === groupId ? feedFilter.id : 'all';
  const setSelectedFeedFilterId = useCallback(
    (id: GuildFeedFilterId) => {
      setFeedFilter({ groupId, id });
    },
    [groupId]
  );
  const {
    loadState,
    error,
    state,
    config,
    viewer,
    shellPreview,
    shellExtrasResolved,
    viewerAccessResolved,
    indexedMemberHint,
    feedPending,
    hasMorePosts,
    loadingMore,
    loadMoreError,
    isFeedRefreshing,
    localPosts,
    setLocalPosts,
    viewerAccess,
    selectedFeedSpace,
    optimisticJoinPending,
    setOptimisticJoinPending,
    refresh,
    refreshFeed,
    loadMoreFeed,
    trimFeedWorkingSet,
    scheduleReconcile,
  } = useGuildPageData({
    groupId,
    initial,
    accountId,
    walletLoading,
    selectedFeedFilterId,
  });
  const newPostDraftKey = composerNewPostDraftKey(groupId);
  const [composer, setComposer] = useState<{
    mode: ComposerMode;
    target: PostRow | null;
    initialText?: string;
    initialFiles?: File[];
    initialHideLinkPreview?: boolean;
    initialBeats?: ComposerBeat[];
  } | null>(null);
  const [modalPending, setModalPending] = useState(false);
  const [manageSheet, setManageSheet] = useState<GuildManageSheetId | null>(
    () => manageSheetFromShare(initialSheet)
  );
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(
    initialSheet === 'settings'
  );
  const [groupStorageSheetOpen, setGroupStorageSheetOpen] = useState(false);
  const [groupStorageRecipient, setGroupStorageRecipient] = useState<
    string | null
  >(null);
  /** ⋮ Add storage nests on Members (z-index) — not Settings handoff. */
  const [groupStorageNested, setGroupStorageNested] = useState(false);
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [roomsSheetOpen, setRoomsSheetOpen] = useState(false);
  const [factsSheetOpen, setFactsSheetOpen] = useState(false);
  /** Nests on Members — not a manageSheet replace. */
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addSpaceOpen, setAddSpaceOpen] = useState(false);
  const [writersTarget, setWritersTarget] = useState<{
    spaceId: string;
    spaceTitle: string;
    canEdit: boolean;
  } | null>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const heroTitleRef = useRef<HTMLHeadingElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lastHydratedFeedKeysRef = useRef('');

  const popInApp = useOsInAppPop();
  // True while the open manage sheet owns the history entry it pushed, so
  // browser Back closes the drawer before leaving the guild. A sheet opened
  // by a cold deep link owns no entry — close replaces onto the guild page.
  const manageSheetPushedRef = useRef(false);
  // Settings handed this sheet off. Set only for proposals and requests,
  // whose open is a push that may still be in flight when the sheet closes.
  const settingsPredecessorRef = useRef(false);
  const pendingSuccessorHrefRef = useRef<string | null>(null);
  const handoffPopListenerRef = useRef<(() => void) | null>(null);
  const handoffTimerRef = useRef<number | null>(null);
  const openManageSheet = useCallback(
    (sheet: GuildManageSheetId | null) => {
      const shareable =
        sheet === 'proposals' || sheet === 'members' || sheet === 'requests'
          ? sheet
          : null;
      if (sheet === null) {
        const face = guildPath(groupId);
        const before = window.location.pathname + window.location.search;
        const hereSheet = new URLSearchParams(window.location.search).get(
          'sheet'
        );
        const successorLanded =
          isGuildManageSheet(hereSheet) ||
          isGuildManageSheet(initialSheet) ||
          (pendingSuccessorHrefRef.current !== null &&
            before === pendingSuccessorHrefRef.current);
        // Only proposals opened from settings. Requests keeps its own close.
        const proposalsFromSettings =
          manageSheet === 'proposals' && settingsPredecessorRef.current;
        const settingsHref = guildSheetPath(groupId, 'settings');
        const hereNow = () => window.location.pathname + window.location.search;
        const restoreSettings = () => {
          setManageSheet(null);
          setSettingsSheetOpen(true);
          router.replace(settingsHref, { scroll: false });
        };
        const detachHandoffPop = () => {
          const listener = handoffPopListenerRef.current;
          if (!listener) return;
          window.removeEventListener('popstate', listener);
          handoffPopListenerRef.current = null;
        };
        if (proposalsFromSettings && !successorLanded) {
          settingsPredecessorRef.current = false;
          manageSheetPushedRef.current = false;
          pendingSuccessorHrefRef.current = null;
          restoreSettings();
          return;
        }
        settingsPredecessorRef.current = false;
        pendingSuccessorHrefRef.current = null;
        setManageSheet(null);
        // Listen before the pop so this close, and not a later history
        // back, is the only pop that can restore settings.
        const onHandoffPop = () => {
          window.removeEventListener('popstate', onHandoffPop);
          if (handoffPopListenerRef.current === onHandoffPop) {
            handoffPopListenerRef.current = null;
          }
          // The uncommitted-settings path is built by hand in the unit test
          // and no browser run reaches it, so reachability is assumed.
          if (hereNow() === face) restoreSettings();
        };
        if (proposalsFromSettings && manageSheetPushedRef.current) {
          handoffPopListenerRef.current = onHandoffPop;
          window.addEventListener('popstate', onHandoffPop, { once: true });
        }
        if (!manageSheetPushedRef.current || !popInApp()) {
          detachHandoffPop();
          manageSheetPushedRef.current = false;
          if (proposalsFromSettings) {
            restoreSettings();
          } else {
            router.replace(face, { scroll: false });
          }
          return;
        }
        manageSheetPushedRef.current = false;
        // The pop can be a no-op (cold open + in-sheet switch left one real
        // entry) — then land on the bare guild path instead of leaving a
        // stale `?sheet=` URL over a closed drawer. Sheet urls differ by
        // search, not pathname, so compare both.
        const timer = window.setTimeout(() => {
          handoffTimerRef.current = null;
          detachHandoffPop();
          if (hereNow() === before) {
            if (proposalsFromSettings) restoreSettings();
            else router.replace(face, { scroll: false });
          }
        }, 400);
        handoffTimerRef.current = timer;
        window.addEventListener(
          'popstate',
          () => {
            window.clearTimeout(timer);
          },
          { once: true }
        );
        return;
      }
      const opening = manageSheet === null;
      setManageSheet(sheet);
      if (shareable && opening) {
        const href = guildSheetPath(groupId, shareable);
        manageSheetPushedRef.current = true;
        pendingSuccessorHrefRef.current = href;
        router.push(href, { scroll: false });
        return;
      }
      // In-sheet switches replace — one history entry per open, not per tab.
      router.replace(
        shareable ? guildSheetPath(groupId, shareable) : guildPath(groupId),
        { scroll: false }
      );
    },
    [groupId, initialSheet, manageSheet, popInApp, router]
  );

  useEffect(() => {
    return () => {
      if (handoffTimerRef.current != null) {
        window.clearTimeout(handoffTimerRef.current);
        handoffTimerRef.current = null;
      }
      const listener = handoffPopListenerRef.current;
      if (!listener) return;
      window.removeEventListener('popstate', listener);
      handoffPopListenerRef.current = null;
    };
  }, []);

  const joinRequestPending = pendingJoinRequest(viewer?.joinRequest ?? null);
  const joinProposalPending = Boolean(viewer?.pendingJoinProposalId);
  const joinPending =
    joinRequestPending || joinProposalPending || optimisticJoinPending;
  const joinCancelReady = joinRequestPending || joinProposalPending;
  const needsCollaborativeStorage = collaborativeJoinNeedsStorage({
    memberDriven: config?.memberDriven ?? false,
    isMember: viewer?.isMember ?? false,
    joinPending,
    availableYocto: userStorage.summary?.availableYocto,
  });
  const canManageGuild = Boolean(
    viewer?.isOwner || viewer?.isAdmin || viewer?.canModerate
  );
  const canConfigure = canConfigureGuild(viewer);
  const canReviewRequests = Boolean(config?.accessGated && canManageGuild);
  const settingsViewer = viewer
    ? {
        ...viewer,
        memberDriven: Boolean(config?.memberDriven),
        canReviewRequests,
      }
    : null;
  const canOpenSettings = canOpenGuildSettings(settingsViewer);
  const canAddMember = canConfigure;

  const settingsRequested = initialSheet === 'settings';
  const settingsAllowed =
    settingsRequested && (!viewerAccessResolved || canOpenSettings);
  const sheetRoute = `${groupId}|${initialSheet ?? ''}|${viewerAccessResolved}|${canOpenSettings}`;
  const [syncedSheetRoute, setSyncedSheetRoute] = useState<string | null>(null);
  if (syncedSheetRoute !== sheetRoute) {
    setSyncedSheetRoute(sheetRoute);
    setManageSheet((current) =>
      nextManageSheetFromRoute(current, initialSheet)
    );
    setSettingsSheetOpen(settingsAllowed);
  }
  const settingsRefused =
    settingsRequested && viewerAccessResolved && !canOpenSettings;
  useEffect(() => {
    if (settingsRefused) router.replace(guildPath(groupId), { scroll: false });
  }, [groupId, router, settingsRefused]);

  const pendingRequestCount = canReviewRequests
    ? (state.moderation?.pendingMemberRequestCount ?? 0)
    : 0;
  const resolvedDisplayName = config
    ? guildDisplayName(config.name, groupId)
    : shellPreview
      ? guildDisplayName(shellPreview.name, groupId)
      : null;
  // Always the real name when known — heading is hidden until elevate (no "Guild" flash).
  const title = resolvedDisplayName ?? 'Guild';
  const feedSpaces = useMemo(
    () => (config ? enabledGuildSpaces(config.structure) : []),
    [config]
  );
  const channelTitleById = useMemo(() => {
    const titles: Record<string, string> = {};
    for (const space of feedSpaces) {
      titles[space.id] = space.title;
      titles[guildSpaceFeedChannel(space)] = space.title;
    }
    return titles;
  }, [feedSpaces]);
  useEffect(() => {
    if (!groupId || Object.keys(channelTitleById).length === 0) return;
    seedGuildChannelTitles(groupId, channelTitleById);
  }, [channelTitleById, groupId]);
  const postableSpaces = useMemo(
    () => (config ? composerGuildSpaces(config.structure, viewerAccess) : []),
    [config, viewerAccess]
  );
  const composerSpace = useMemo(() => {
    if (!config) return null;
    const selected = guildSpaceById(config.structure, composerSpaceId);
    if (selected && canPostToGuildSpace(selected, viewerAccess)) {
      return selected;
    }
    return defaultComposerSpace(config.structure, viewerAccess);
  }, [composerSpaceId, config, viewerAccess]);
  const canPostInChannel = useCallback(
    (channel: string | null | undefined) =>
      config
        ? canViewerPostInChannel(config.structure, channel, viewerAccess)
        : false,
    [config, viewerAccess]
  );
  // Pen only when the open feed room is writable (or All and at least one room is).
  const canCompose = useMemo(() => {
    if (!viewerAccess.isMember || postableSpaces.length === 0) return false;
    if (selectedFeedFilterId === 'all' || !selectedFeedSpace) return true;
    return canPostToGuildSpace(selectedFeedSpace, viewerAccess);
  }, [
    postableSpaces.length,
    selectedFeedFilterId,
    selectedFeedSpace,
    viewerAccess,
  ]);
  const feedPosts = useMemo(() => {
    const indexedKeys = new Set(state.posts.map(postKey));
    const pendingLocal = localPosts.filter(
      (post) =>
        !indexedKeys.has(postKey(post)) &&
        (!selectedFeedSpace ||
          guildSpaceMatchesPostChannel(selectedFeedSpace, post.channel))
    );
    return [...pendingLocal, ...state.posts];
  }, [state.posts, localPosts, selectedFeedSpace]);

  const defaultSpace = config
    ? defaultComposerSpace(config.structure, viewerAccess)
    : null;
  // Feed tab picks the default room for the composer and modal dropdown.
  const feedSpace =
    selectedFeedFilterId !== 'all' && config
      ? guildSpaceById(config.structure, selectedFeedFilterId)
      : null;
  const feedRoomId =
    feedSpace && postableSpaces.some((item) => item.id === feedSpace.id)
      ? feedSpace.id
      : null;
  const [roomSync, setRoomSync] = useState<string | null>(null);
  let nextSpaceId = composerSpaceId;
  if (roomSync !== feedRoomId) {
    setRoomSync(feedRoomId);
    if (feedRoomId) nextSpaceId = feedRoomId;
  }
  if (
    defaultSpace &&
    !postableSpaces.some((space) => space.id === nextSpaceId)
  ) {
    nextSpaceId = defaultSpace.id;
  }
  if (nextSpaceId !== composerSpaceId) setComposerSpaceId(nextSpaceId);
  const feedBlocks = useMemo(() => coalesceFeedThreads(feedPosts), [feedPosts]);
  const [heightSlots] = useState(createGuildFeedHeightSlots);
  const heightSlotKey = guildFeedHeightSlotKey(groupId, selectedFeedFilterId);
  const heightSlot = useMemo(
    () => rememberGuildFeedHeightSlot(heightSlots, heightSlotKey),
    [heightSlots, heightSlotKey]
  );
  const onFeedBlockKeyState = useCallback(
    (state: FeedBlockKeyState[]) => {
      setGuildFeedBlockKeys(heightSlot, state);
    },
    [heightSlot]
  );
  const feedBlockKeys = useStableFeedBlockKeys(feedBlocks, onFeedBlockKeyState);
  const quotedPosts = useQuotedPosts(feedPosts);
  const feedRowEstimates = useMemo(
    () => feedBlocks.map((block) => feedBlockEstimatePx(block, quotedPosts)),
    [feedBlocks, quotedPosts]
  );
  const feedListRef = useRef<HTMLDivElement | null>(null);
  const [trimAnchor, setTrimAnchor] = useState<FeedScrollAnchor | null>(null);
  /*
   * Same windowing + typed block estimates as home PersonalFeedList —
   * media/thread/jacket spacers so scroll-back does not jiggle.
   */
  const {
    windowed: feedWindowed,
    start: feedWindowStart,
    end: feedWindowEnd,
    topSpacer: feedTopSpacer,
    bottomSpacer: feedBottomSpacer,
    registerRow: registerFeedRow,
  } = useFeedWindow({
    keys: feedBlockKeys,
    hostRef: feedListRef,
    sizeCache: heightSlot.cache,
    estimate: feedRowEstimates,
    pinnedKey: trimAnchor?.key ?? null,
  });
  const shellPresentation = resolveAppLoadingPresentation(
    loadState === 'loading'
      ? 'cold'
      : loadState === 'error'
        ? 'error'
        : 'empty',
    { hasPaintedRows: Boolean(config || shellPreview) }
  );
  const feedPresentation = resolveAppLoadingPresentation(
    loadingMore
      ? 'appending'
      : isFeedRefreshing
        ? 'refreshing'
        : feedPending
          ? 'cold'
          : state.feedError
            ? 'error'
            : 'empty',
    { hasPaintedRows: feedPosts.length > 0 }
  );
  const showFeedRefreshing = feedPresentation === 'preserve';
  const showFeedAppendPending = feedPresentation === 'append-pending';
  // Confirmed-ledger facepile: the viewer knows they are a member before the
  // indexer does, so seed the stack with their own avatar until stats catch up.
  const facepileIds = useMemo(
    () =>
      buildGuildFacepileIds(
        state.members.map((member) => member.memberId),
        { viewerId: accountId, viewerIsMember: viewer?.isMember }
      ),
    [accountId, state.members, viewer?.isMember]
  );
  const viewerJoinedAt = useMemo(() => {
    if (!accountId || !viewer?.isMember) return null;
    return (
      state.members.find((member) => member.memberId === accountId)
        ?.blockTimestamp ?? null
    );
  }, [accountId, state.members, viewer?.isMember]);
  const postAuthorIds = useMemo(
    () => [
      ...feedPosts.map((post) => post.accountId),
      ...Object.values(quotedPosts).map((post) => post.accountId),
      ...facepileIds,
    ],
    [feedPosts, quotedPosts, facepileIds]
  );
  const postAuthorProfiles = usePostAuthorProfiles(postAuthorIds);
  seedScarceEmbedsFromSsr(initial?.scarceEmbeds);
  // Engagement / poll for the mounted band only (+1 block pad).
  const nearFeedPosts = useMemo(() => {
    const from = Math.max(0, feedWindowStart - 1);
    const to = Math.min(feedBlocks.length, feedWindowEnd + 1);
    return feedBlocks.slice(from, to).flatMap((block) => block.posts);
  }, [feedBlocks, feedWindowStart, feedWindowEnd]);
  const engagementPosts = useMemo(
    () => withRepostOriginals(nearFeedPosts, quotedPosts),
    [nearFeedPosts, quotedPosts]
  );
  const retainEngagementPosts = useMemo(
    () => withRepostOriginals(feedPosts, quotedPosts),
    [feedPosts, quotedPosts]
  );
  const {
    engagement,
    toggleReaction,
    toggleSave,
    isReactionPending,
    isSavePending,
    isSharePending,
    withSharePending,
    confirmAmplify,
    confirmRepost,
    confirmUnrepost,
  } = usePostEngagement(engagementPosts, {
    initial: initial?.engagement ?? null,
    retainPosts: retainEngagementPosts,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });
  const pollPosts = useMemo(
    () => withQuotedOriginals(engagementPosts, quotedPosts),
    [engagementPosts, quotedPosts]
  );
  const { pollTallyFor, castVote, isPollVotePending } = usePollVotes(
    pollPosts,
    {
      onError: (message) => setTxResult({ type: 'error', msg: message }),
    }
  );
  const castVoteRef = useRef(castVote);
  useLayoutEffect(() => {
    castVoteRef.current = castVote;
  }, [castVote]);
  const handlePollVote = useCallback((post: PostRow, optionIndex: number) => {
    void castVoteRef.current(post, optionIndex);
  }, []);

  // Soft-fill scarce CTAs when the feed changes (space filter / refresh).
  useEffect(() => {
    if (feedPosts.length === 0) return;
    const keys = feedPosts.map(postKey).join('|');
    if (keys === lastHydratedFeedKeysRef.current) return;
    const client = createReadOnlyOnSocialClient();
    let cancelled = false;
    void hydrateScarceEmbedsForPosts(client, feedPosts).then((map) => {
      if (cancelled) return;
      lastHydratedFeedKeysRef.current = keys;
      seedScarceEmbedsFromSsr(map, { notify: true });
    });
    return () => {
      cancelled = true;
    };
  }, [feedPosts]);

  useEffect(() => {
    lastHydratedFeedKeysRef.current = '';
  }, [groupId]);

  useImmersiveTitleHandoff(
    scrollRootRef,
    heroTitleRef,
    loadState === 'ready' || (loadState === 'loading' && Boolean(shellPreview)),
    groupId
  );

  // One sheet grows down to the room row. Measured from layout position;
  // scroll only reads scrollTop. Once the row is covered, the sheet stays
  // until you scroll back up — a later measure must not pull it off.
  useEffect(() => {
    const scrollRoot = scrollRootRef.current;
    const canTrack =
      loadState === 'ready' ||
      (loadState === 'loading' && Boolean(shellPreview));
    if (!scrollRoot || !canTrack) return;

    const screen = scrollRoot.closest<HTMLElement>('.os-app-screen');
    const header = scrollRoot.parentElement?.querySelector<HTMLElement>(
      '.os-app-screen-header'
    );
    let dockStart = 0;
    let approach = 1;
    let covered = false;
    let last = '';

    const measure = () => {
      const rail = scrollRoot.querySelector<HTMLElement>(
        '.guild-feed-filter-pin'
      );
      if (!rail || !header) return;
      const headerBottom = header.getBoundingClientRect().bottom;
      const railTop = rail.getBoundingClientRect().top;
      if (railTop <= headerBottom + 1) return;
      const rootTop = scrollRoot.getBoundingClientRect().top;
      const top = railTop - rootTop + scrollRoot.scrollTop;
      approach = Math.max(rail.offsetHeight, 1);
      dockStart = top - header.offsetHeight - approach;
    };

    const syncRail = () => {
      if (!screen) return;
      const raw = Math.max(
        0,
        Math.min(1, (scrollRoot.scrollTop - dockStart) / approach)
      );
      if (raw >= 1) covered = true;
      if (scrollRoot.scrollTop <= dockStart) covered = false;
      const next = (covered ? 1 : raw).toFixed(3);
      if (next === last) return;
      last = next;
      screen.style.setProperty('--os-rail-reveal', next);
    };

    measure();
    syncRail();
    const observer = new ResizeObserver(() => {
      measure();
      syncRail();
    });
    observer.observe(scrollRoot);
    scrollRoot.addEventListener('scroll', syncRail, { passive: true });
    const onResize = () => {
      measure();
      syncRail();
    };
    window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      scrollRoot.removeEventListener('scroll', syncRail);
      window.removeEventListener('resize', onResize);
      screen?.style.removeProperty('--os-rail-reveal');
    };
  }, [loadState, shellPreview]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled: hasMorePosts && state.posts.length > 0 && !loadMoreError,
    onIntersect: loadMoreFeed,
  });

  // Keyset load-more — near-top tail trim like home. Optimistic local rows
  // sit above the indexed list; keep tail-only trim while they are present.
  // The scroll effect calls this from the scroll handler only.
  const memoryTrimTimerRef = useRef<number | null>(null);
  const maybeTrimFeedMemory = useCallback(() => {
    if (loadingMore || isFeedRefreshing || feedPending) return;
    const current = state.posts;
    if (current.length <= HOME_FEED_WORKING_SET_POSTS) return;
    const root = scrollRootRef.current;
    // react-test-renderer has no HTMLElement global — skip trim there.
    if (typeof HTMLElement === 'undefined' || !(root instanceof HTMLElement)) {
      return;
    }
    let trimmed;
    if (localPosts.length > 0) {
      const keepHead = trimHomeFeedWorkingSetKeepingHead(current);
      if (keepHead.dropped.length === 0) return;
      trimmed = {
        posts: keepHead.posts,
        droppedHead: [] as PostRow[],
        droppedTail: keepHead.dropped,
      };
    } else {
      trimmed = planHomeFeedMemoryTrim({
        posts: current,
        scrollTop: readAppScrollTop(root),
      });
      if (
        trimmed.droppedHead.length === 0 &&
        trimmed.droppedTail.length === 0
      ) {
        return;
      }
    }
    if (homeFeedMemoryTrimNeedsScrollAnchor(trimmed)) {
      setTrimAnchor(captureVisibleFeedAnchor(root));
    }
    const indexedKeys = new Set(trimmed.posts.map(postKey));
    const pendingLocal = localPosts.filter(
      (post) =>
        !indexedKeys.has(postKey(post)) &&
        (!selectedFeedSpace ||
          guildSpaceMatchesPostChannel(selectedFeedSpace, post.channel))
    );
    const [nextKeys] = retainFeedWindowHeights(heightSlot.cache, [
      {
        posts: [...pendingLocal, ...trimmed.posts],
        previous: heightSlot.blockKeys,
      },
    ]);
    setGuildFeedBlockKeys(heightSlot, nextKeys ?? []);
    trimFeedWorkingSet(trimmed.posts);
  }, [
    feedPending,
    heightSlot,
    isFeedRefreshing,
    loadingMore,
    localPosts,
    selectedFeedSpace,
    state.posts,
    trimFeedWorkingSet,
  ]);
  useEffect(() => {
    const node = scrollRootRef.current;
    if (typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) {
      return;
    }
    const onScroll = () => {
      if (memoryTrimTimerRef.current != null) {
        window.clearTimeout(memoryTrimTimerRef.current);
      }
      memoryTrimTimerRef.current = window.setTimeout(() => {
        memoryTrimTimerRef.current = null;
        maybeTrimFeedMemory();
      }, HOME_FEED_MEMORY_TRIM_IDLE_MS);
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      node.removeEventListener('scroll', onScroll);
      if (memoryTrimTimerRef.current != null) {
        window.clearTimeout(memoryTrimTimerRef.current);
        memoryTrimTimerRef.current = null;
      }
    };
  }, [maybeTrimFeedMemory, state.posts.length]);

  useLayoutEffect(() => {
    if (!trimAnchor) return;
    if (restoreFeedAnchor(scrollRootRef.current, trimAnchor)) {
      setTrimAnchor(null);
    }
  }, [state.posts, trimAnchor]);

  // Never show a count the viewer knows is stale (e.g. "0 members" while the
  // member-only Leave action is visible) — trust the confirmed facepile.
  const memberCount =
    resolveGuildMemberCount({
      chainStats: state.stats,
      indexedCount: state.indexedMemberCount,
      rosterFloor: facepileIds.length,
    }) ?? 0;
  const membershipHint = accountId
    ? (readGuildMembershipCache(accountId, groupId) ?? null)
    : null;
  // Leave uses the same owner the members list badges. Hold the slot until
  // that owner and the role view are both in, so the minus cannot paint
  // and then be replaced by the gear.
  const viewerIsShellOwner = guildViewerOwnsShell(accountId, config?.ownerId);
  const shellOwnerKnown = Boolean(config?.ownerId?.trim() && accountId);
  const rosterViewer = accountId
    ? state.members.find((member) =>
        guildViewerOwnsShell(accountId, member.memberId)
      )
    : undefined;
  const knownMember = guildKnownMember({
    shellOwner: viewerIsShellOwner,
    rosterMember: Boolean(rosterViewer),
    cachedMember: Boolean(membershipHint?.isMember),
    indexedMemberHint,
    viewerAccessResolved,
    viewerIsMember: Boolean(viewer?.isMember),
  });
  const proposalsIsMember: boolean | null = knownMember
    ? true
    : viewerAccessResolved
      ? false
      : null;
  const membershipChromePending =
    walletLoading ||
    (isConnected &&
      Boolean(accountId) &&
      knownMember &&
      (!shellOwnerKnown || !viewerAccessResolved));
  const effectiveIsMember = knownMember;
  const effectiveJoinPending = viewerAccessResolved
    ? joinPending
    : Boolean(membershipHint?.joinPending);
  const effectiveIsOwner = shellOwnerKnown
    ? viewerIsShellOwner
    : viewerAccessResolved && Boolean(viewer?.isOwner);
  const effectiveIsBlacklisted = viewerAccessResolved
    ? Boolean(viewer?.isBlacklisted)
    : false;

  const membershipSnapshot = useMemo(
    () => ({
      isMember: effectiveIsMember,
      joinPending: effectiveJoinPending,
      isOwner: effectiveIsOwner,
      isBlacklisted: effectiveIsBlacklisted,
      accessGated: Boolean(config?.accessGated),
      memberDriven: Boolean(config?.memberDriven),
      pendingJoinProposalId: viewer?.pendingJoinProposalId ?? null,
      joinCancelReady,
    }),
    [
      config?.accessGated,
      config?.memberDriven,
      effectiveIsBlacklisted,
      effectiveIsMember,
      effectiveIsOwner,
      effectiveJoinPending,
      joinCancelReady,
      viewer?.pendingJoinProposalId,
    ]
  );

  const handleMembershipConfirmed = useCallback(
    async (outcome: GuildMembershipOutcome) => {
      if (outcome === 'requested' || outcome === 'proposed') {
        setOptimisticJoinPending(true);
      } else if (outcome === 'canceled') {
        setOptimisticJoinPending(false);
      }
      await refresh();
    },
    [refresh, setOptimisticJoinPending]
  );

  const membershipReady =
    viewerAccessResolved ||
    (shellOwnerKnown && knownMember && !viewerIsShellOwner);

  const handleOwnerManage = useCallback(() => {
    openManageSheet('members');
  }, [openManageSheet]);

  const {
    confirmKind,
    actionPending,
    dismissConfirm,
    confirmMembership,
    handleMembershipClick: runMembershipClick,
  } = useGuildMembershipAction({
    groupId,
    snapshot: membershipSnapshot,
    canMutate: Boolean(config) && membershipReady,
    onOwnerManage: handleOwnerManage,
    onConfirmed: handleMembershipConfirmed,
  });

  const handleMembershipClick = () =>
    runMembershipClick({
      needsStorage: needsCollaborativeStorage,
      onNeedsStorage: () => setStorageSheetOpen(true),
      requireResolvedAccess: true,
      viewerAccessResolved: membershipReady,
    });

  const openSettings = () => {
    setSettingsSheetOpen(true);
    router.replace(guildSheetPath(groupId, 'settings'), { scroll: false });
  };

  const openAddMember = () => {
    setAddMemberOpen(true);
  };

  const heroActions = guildHeroIconsForViewer({
    accountId,
    ownerId: config?.ownerId,
    isMember: knownMember,
    chainIsOwner: Boolean(viewer?.isOwner),
    accessResolved: viewerAccessResolved,
    canOpenSettings,
  });

  const openPostComposer = useCallback(() => {
    const draft = readComposerThreadDraft(newPostDraftKey);
    setComposer({
      mode: 'post',
      target: null,
      ...(draft.length > 0 ? { initialBeats: draft } : {}),
    });
  }, [newPostDraftKey]);

  // Launcher pen is the only compose entry — no floating dock duplicate.
  useRegisterComposeAction(canCompose ? openPostComposer : null);

  useEffect(() => {
    return subscribeGuildPostConfirmed(({ groupId: postedGroupId, post }) => {
      if (postedGroupId !== groupId) return;
      setLocalPosts((current) => {
        const key = postKey(post);
        if (current.some((row) => postKey(row) === key)) return current;
        return [post, ...current];
      });
      scheduleReconcile();
    });
  }, [groupId, scheduleReconcile, setLocalPosts]);

  const { openPostThread } = usePostThreadLayer();
  const placeDepth = usePlaceDepth();
  const sendingReplyKeyRef = useRef<string | null>(null);
  const landGuildReply = (reply: PostRow, parent: PostRow) => {
    sendingReplyKeyRef.current = null;
    openFeedOriginatedReplyThread(
      openPostThread,
      parent,
      reply,
      {
        guildId: groupId,
        roomId: selectedFeedFilterId === 'all' ? null : selectedFeedFilterId,
      },
      placeDepth
    );
    scheduleReconcile();
  };
  const sendGuildReply = (reply: PostRow | null, parent: PostRow) => {
    if (reply) {
      sendingReplyKeyRef.current = postKey(reply);
      openFeedOriginatedReplyThread(
        openPostThread,
        parent,
        reply,
        {
          guildId: groupId,
          roomId: selectedFeedFilterId === 'all' ? null : selectedFeedFilterId,
        },
        placeDepth
      );
      return;
    }
    const failed = sendingReplyKeyRef.current;
    sendingReplyKeyRef.current = null;
    if (failed) dispatchPersonalReplySendFailed(failed);
  };

  const startReplyRef = useRef<
    (post: PostRow, opts?: { blockedMessage?: string | null }) => void
  >(() => {});
  const guildWriteRef = useRef({ canPostInChannel, composerSpace });
  useLayoutEffect(() => {
    guildWriteRef.current = { canPostInChannel, composerSpace };
  }, [canPostInChannel, composerSpace]);

  /** Dock enlarge and card expand share one full-composer path. */
  const expandReply = useCallback(
    (target: PostRow, draft?: WriteDockSubmit) => {
      const { canPostInChannel: canPost, composerSpace: space } =
        guildWriteRef.current;
      const channel =
        target.channel ?? (space ? guildSpaceFeedChannel(space) : null);
      if (!canPost(channel)) {
        startReplyRef.current(target, {
          blockedMessage: txToastInfo.guildCannotReplyInRoom,
        });
        return;
      }
      const seed = writeDockExpandSeed(
        writeDockDraftKey('post', postKey(target)),
        {
          text: draft?.text ?? '',
          files: draft?.files ?? [],
          hideLinkPreview: draft?.hideLinkPreview,
        }
      );
      setComposer({
        mode: 'reply',
        target,
        initialText: seed.initialText,
        initialFiles: seed.initialFiles,
        initialHideLinkPreview: seed.initialHideLinkPreview,
      });
    },
    []
  );

  const { startReply, clearReply } = useFeedReplyWriteDock({
    enabled: Boolean(canCompose),
    sheetOpen: Boolean(composer),
    authorNameFor: (accountId) => postAuthorProfiles[accountId]?.displayName,
    onExpand: expandReply,
    onSending: sendGuildReply,
    onConfirmed: landGuildReply,
  });
  useLayoutEffect(() => {
    startReplyRef.current = startReply;
  }, [startReply]);

  const submitFromModal = async (payload: ComposerSubmit) => {
    if (!composer || modalPending) return;
    const { mode, target } = composer;
    const text = payload.text.trim();
    const files = payload.files ?? [];
    const drop =
      mode === 'post' && isDropComposeDraftReady(payload.drop)
        ? payload.drop!
        : null;
    if (!text && !files.length && !drop && !payload.thread?.length) return;
    if (mode !== 'post' && !target) return;

    if (mode !== 'post' && target) {
      const threadChannel = target.channel ?? composerSpace?.id ?? null;
      if (!canPostInChannel(threadChannel)) {
        setTxResult({ type: 'error', msg: txToastInfo.guildCannotReplyInRoom });
        return;
      }
    }

    if (!isConnected || !accountId) {
      await connect();
      return;
    }

    setModalPending(true);
    try {
      const { client } = await getClient();
      if (mode === 'post') {
        if (!composerSpace) return;
        const result = await submitGuildRootPost({
          client,
          accountId,
          groupId,
          space: composerSpace,
          payload,
          trackTransaction,
        });
        const landed = result.optimisticPosts?.length
          ? result.optimisticPosts
          : result.optimisticPost
            ? [result.optimisticPost]
            : [];
        if (landed.length > 0) {
          setLocalPosts((current) => {
            const next = [...current];
            for (const post of landed) {
              if (next.some((row) => postKey(row) === postKey(post))) continue;
              next.unshift(post);
            }
            return next;
          });
          scheduleReconcile();
        }
        if (result.confirmed) {
          clearComposerThreadDraft(newPostDraftKey);
          setComposer(null);
        }
        return result;
      }

      const contentLabels = normalizeComposerContentLabels(payload);
      const newPostId = Date.now().toString();
      const filePayload = files.length ? { files } : {};
      const media = files.length
        ? buildOptimisticMediaEntries(files)
        : undefined;
      const tagPayload = {
        ...postMetaFromText(text),
        ...placesMetaFromComposer(payload.places),
      };
      const ref = {
        author: target!.accountId,
        groupId,
        postId: target!.postId,
      };
      const feedMeta = applyMediaKindOverride(
        inheritedGuildReplyFeedMeta(target!, {
          fallbackChannel: composerSpace
            ? guildSpaceFeedChannel(composerSpace)
            : null,
          fallbackKind: composerSpace?.kind ?? null,
          fallbackAudiences: composerSpace
            ? [composerSpace.audience]
            : undefined,
        }),
        files
      );
      const postX = postOnsocialX({
        hideLinkPreview: payload.hideLinkPreview,
      });
      const postData = {
        text,
        access: 'group' as const,
        groupId,
        timestamp: Date.now(),
        ...tagPayload,
        ...feedMeta,
        ...contentLabels,
        ...filePayload,
        ...(postX ? { x: postX } : {}),
      };
      const response =
        mode === 'quote'
          ? await client.groups.quotePost(groupId, ref, postData, newPostId)
          : await client.groups.replyToPost(groupId, ref, postData, newPostId);

      const confirmed = await withComposeFailures(trackTransaction)({
        txHashes: collectRelayTxHashes(response),
        submittedMessage:
          mode === 'quote'
            ? txToastConfirming.quotingGuildPost
            : txToastConfirming.replying,
        successMessage:
          mode === 'quote'
            ? txToastSuccess.guildQuotePublished
            : txToastSuccess.replyPublished,
        failureMessage:
          mode === 'quote'
            ? txToastError.guildQuoteFailed
            : txToastError.replyFailed,
        ...(mode === 'reply' ? { silentSuccess: true } : {}),
        explorer: false,
      });

      if (confirmed && target) {
        const landed: PostRow = {
          accountId,
          postId: newPostId,
          value: JSON.stringify({
            v: 1,
            text,
            ...tagPayload,
            ...(media ? { media } : {}),
            ...(postX ? { x: postX } : {}),
            ...contentLabels,
          }),
          blockHeight: 0,
          blockTimestamp: Date.now(),
          groupId,
          isGroupContent: true,
          ...(mode === 'quote'
            ? {
                refAuthor: target.accountId,
                refPath: postContentPath(target),
                refType: 'post',
                ...feedMeta,
              }
            : {
                parentAuthor: target.accountId,
                parentPath: postContentPath(target),
                parentType: 'post',
                ...feedMeta,
              }),
        };
        setComposer(null);
        if (mode === 'quote') {
          setLocalPosts((current) => [landed, ...current]);
          scheduleReconcile();
          dispatchPersonalQuoteConfirmed(target);
        } else {
          dispatchPersonalReplyConfirmed({ parent: target, reply: landed });
          clearWriteDockDraft(writeDockDraftKey('post', postKey(target)));
          clearReply();
          rememberPostTxHash(landed, collectRelayTxHashes(response));
          settleReplyConfirmation(
            landed,
            collectRelayTxHashes(response),
            setTxResult
          );
          landGuildReply(landed, target);
        }
      }
    } catch (cause) {
      reportFailure(cause, mode === 'post' ? 'guildPost' : mode);
    } finally {
      setModalPending(false);
    }
  };

  const canShareGuildPost = Boolean(viewer?.isMember && config);
  const engagementRef = useRef(engagement);
  const shareWriteRef = useRef({
    accountId,
    getClient,
    trackTransaction,
    reportFailure,
    withSharePending,
    confirmRepost,
    confirmUnrepost,
    startReply,
    clearReply,
  });
  useLayoutEffect(() => {
    engagementRef.current = engagement;
    shareWriteRef.current = {
      accountId,
      getClient,
      trackTransaction,
      reportFailure,
      withSharePending,
      confirmRepost,
      confirmUnrepost,
      startReply,
      clearReply,
    };
  }, [
    accountId,
    clearReply,
    confirmRepost,
    confirmUnrepost,
    engagement,
    getClient,
    reportFailure,
    startReply,
    trackTransaction,
    withSharePending,
  ]);

  const replyHandler = useMemo(() => {
    if (!canCompose) return undefined;
    return (post: PostRow) => {
      const { canPostInChannel: canPost, composerSpace: space } =
        guildWriteRef.current;
      const channel =
        post.channel ?? (space ? guildSpaceFeedChannel(space) : null);
      if (!canPost(channel)) {
        shareWriteRef.current.startReply(post, {
          blockedMessage: txToastInfo.guildCannotReplyInRoom,
        });
        return;
      }
      shareWriteRef.current.startReply(post);
    };
  }, [canCompose]);
  const quoteHandler = useMemo(() => {
    if (!canShareGuildPost) return undefined;
    return (post: PostRow) => {
      const { canPostInChannel: canPost, composerSpace: space } =
        guildWriteRef.current;
      const channel =
        post.channel ?? (space ? guildSpaceFeedChannel(space) : null);
      if (!canPost(channel)) {
        shareWriteRef.current.startReply(post, {
          blockedMessage: txToastInfo.guildCannotReplyInRoom,
        });
        return;
      }
      shareWriteRef.current.clearReply();
      setComposer({ mode: 'quote', target: post });
    };
  }, [canShareGuildPost]);
  const repostHandler = useMemo(() => {
    if (!canShareGuildPost) return undefined;
    return (post: PostRow) => {
      const { canPostInChannel: canPost, composerSpace: space } =
        guildWriteRef.current;
      const channel =
        post.channel ?? (space ? guildSpaceFeedChannel(space) : null);
      if (!canPost(channel)) {
        shareWriteRef.current.startReply(post, {
          blockedMessage: txToastInfo.guildCannotReplyInRoom,
        });
        return;
      }
      const share = shareWriteRef.current;
      void share.withSharePending(post, async () => {
        const accountId = share.accountId;
        if (!accountId) return;
        try {
          const { client } = await share.getClient();
          const result = await submitPersonalRepost({
            client,
            accountId,
            target: post,
            trackTransaction: share.trackTransaction,
          });
          if (result.confirmed && result.optimisticPost) {
            share.confirmRepost(post, {
              postId: result.optimisticPost.postId,
              groupId: result.optimisticPost.groupId,
            });
          }
        } catch (cause) {
          share.reportFailure(cause, 'repost');
        }
      });
    };
  }, [canShareGuildPost]);
  const undoRepostHandler = useMemo(() => {
    if (!canShareGuildPost) return undefined;
    return (post: PostRow) => {
      const viewerRow = engagementRef.current[postKey(post)];
      const viewerRepostId = viewerRow?.viewerRepostId;
      const share = shareWriteRef.current;
      const accountId = share.accountId;
      if (!accountId || !viewerRepostId) return;
      void share.withSharePending(post, async () => {
        try {
          const { client } = await share.getClient();
          const result = await submitPersonalUnrepost({
            client,
            accountId,
            target: post,
            viewerRepost: {
              postId: viewerRepostId,
              groupId: viewerRow.viewerRepostGroupId,
            },
            trackTransaction: share.trackTransaction,
          });
          if (result.confirmed) share.confirmUnrepost(post);
        } catch (cause) {
          share.reportFailure(cause, 'unrepost');
        }
      });
    };
  }, [canShareGuildPost]);

  const renderFeedFilters = () => (
    <GuildFeedFilterList
      groupId={groupId}
      selectedFeedFilterId={selectedFeedFilterId}
      onSelectFeedFilter={setSelectedFeedFilterId}
      feedSpaces={feedSpaces}
      canAddMember={canAddMember}
      onAddSpace={() => setAddSpaceOpen(true)}
      viewer={viewerAccess}
      onOpenWriters={(space) =>
        setWritersTarget({
          spaceId: space.id,
          spaceTitle: space.title,
          canEdit: canAddMember,
        })
      }
      pinned={
        loadState === 'ready' ||
        (loadState === 'loading' && Boolean(shellPreview))
      }
      scrollHidden={false}
    />
  );

  return (
    <OsAppScreen
      title={title}
      // Hero owns the name; nav title appears when it scrolls under (no morph).
      // Loading stays title-only — no marketing subtitle / raw groupId flash.
      dockBack
      backFallbackHref="/groups"
      immersiveHeader={loadState === 'loading' || loadState === 'ready'}
      scrollRootRef={scrollRootRef}
    >
      {/* One frost sheet — nav, and the room row once that row docks. */}
      <div aria-hidden className="os-chrome-glass" />
      <div className={GUILDS_PAGE_CLASS} suppressHydrationWarning>
        {loadState === 'loading' ? (
          <div
            className="guild-loading"
            data-guild-page-skeleton
            data-guild-loading-presentation={shellPresentation}
            aria-busy="true"
            aria-label="Loading guild"
          >
            {shellPreview ? (
              <GuildPageHero
                groupId={groupId}
                look={guildPageHeroLook(shellPreview)}
                titleRef={heroTitleRef}
              />
            ) : (
              <GuildPageHeroSkeleton />
            )}
            {feedSpaces.length > 0 ? (
              renderFeedFilters()
            ) : (
              <GuildFeedFilterSkeleton />
            )}
            <PostRowSkeleton
              rows={3}
              showChannel={selectedFeedFilterId === 'all'}
            />
          </div>
        ) : null}

        {loadState === 'missing' ? (
          <section className="guild-hero-card">
            <p className="guild-eyebrow">Not found</p>
            <h2>We could not find this guild yet.</h2>
            <p>
              If it was just created, wait a moment and try again. Anyone can
              open this page once the guild is live.
            </p>
            <OsEmptyAction onClick={() => void refresh()}>
              Try again
            </OsEmptyAction>
          </section>
        ) : null}

        {loadState === 'error' ? (
          <section className="guild-state-card is-error">
            <p>{error ?? 'Could not load guild.'}</p>
            <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
          </section>
        ) : null}

        {loadState === 'ready' && config ? (
          <>
            <GuildPageHero
              groupId={groupId}
              look={guildPageHeroLook(config)}
              titleRef={heroTitleRef}
              showFacts
              onOpenFacts={() => setFactsSheetOpen(true)}
              statusHint={guildMembershipStatusHint({
                isBlacklisted: effectiveIsBlacklisted,
                needsStorage: needsCollaborativeStorage,
              })}
              leading={
                <GuildFacepile
                  memberIds={facepileIds}
                  profiles={postAuthorProfiles}
                  memberCount={memberCount}
                  loading={!shellExtrasResolved}
                  onClick={() => {
                    if (!shellExtrasResolved) return;
                    openManageSheet('members');
                  }}
                  disabled={!shellExtrasResolved}
                />
              }
              actions={
                membershipChromePending ? (
                  <span aria-busy="true" aria-label="Loading membership">
                    <span
                      className="standing-row-shimmer guild-hero-membership-shimmer"
                      aria-hidden
                    />
                  </span>
                ) : (
                  <GuildHeroActions
                    showJoin={heroActions.showJoin}
                    showLeave={heroActions.showLeave}
                    showSettings={heroActions.showSettings}
                    joinDisabled={
                      effectiveIsBlacklisted ||
                      (effectiveJoinPending && !joinCancelReady) ||
                      (isConnected &&
                        !viewerAccessResolved &&
                        !effectiveIsMember)
                    }
                    pending={actionPending}
                    requestCount={pendingRequestCount}
                    onJoin={handleMembershipClick}
                    onLeave={handleMembershipClick}
                    onOpenSettings={openSettings}
                  />
                )
              }
            />
            <GuildMembershipConfirmDrawer
              kind={confirmKind}
              guildName={
                config ? guildDisplayName(config.name, groupId) : undefined
              }
              pending={actionPending}
              onConfirm={confirmMembership}
              onCancel={dismissConfirm}
            />

            <section className="guild-section guild-feed-section">
              {renderFeedFilters()}

              {/* Painted rows win over feedPending so the load-more sentinel stays mounted. */}
              {feedPosts.length > 0 ? (
                <div
                  ref={feedListRef}
                  className={`home-feed-list${
                    showFeedRefreshing ? ' is-refreshing' : ''
                  }`}
                  {...(feedWindowed ? { 'data-feed-window': '' } : {})}
                >
                  {state.feedError ? (
                    <OsChromeListAlert
                      message="Guild posts could not refresh from the indexed feed."
                      onRetry={() => void refreshFeed()}
                    />
                  ) : null}
                  {feedWindowed && feedTopSpacer > 0 ? (
                    <div
                      style={{ height: feedTopSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="top"
                    />
                  ) : null}
                  {feedBlocks
                    .slice(feedWindowStart, feedWindowEnd)
                    .map(({ posts }, sliceIndex) => {
                      const blockIndex = feedWindowStart + sliceIndex;
                      const key = feedBlockKeys[blockIndex]!;
                      return (
                        <div
                          key={key}
                          ref={registerFeedRow(key)}
                          className={
                            feedWindowed
                              ? 'home-feed-block home-feed-block--windowed'
                              : 'home-feed-block'
                          }
                          data-feed-key={key}
                        >
                          <Divider
                            variant="item"
                            className={
                              blockIndex > 0
                                ? 'post-row-divider'
                                : 'post-row-divider post-row-divider--leading-hidden'
                            }
                          />
                          <FeedThreadBlock
                            block={posts}
                            blockIndex={blockIndex}
                            groupId={groupId}
                            showChannel={selectedFeedFilterId === 'all'}
                            sheetContext={{
                              guildId: groupId,
                              roomId:
                                selectedFeedFilterId === 'all'
                                  ? null
                                  : selectedFeedFilterId,
                            }}
                            channelTitleById={channelTitleById}
                            postAuthorProfiles={postAuthorProfiles}
                            quotedPosts={quotedPosts}
                            engagement={engagement}
                            isReactionPending={isReactionPending}
                            isSavePending={isSavePending}
                            isSharePending={isSharePending}
                            onToggleReaction={toggleReaction}
                            onToggleSave={toggleSave}
                            onAmplifyConfirmed={confirmAmplify}
                            pollTallyFor={pollTallyFor}
                            isPollVotePending={isPollVotePending}
                            onPollVote={handlePollVote}
                            onReply={replyHandler}
                            onExpandReply={canCompose ? expandReply : undefined}
                            onQuote={quoteHandler}
                            onRepost={repostHandler}
                            onUndoRepost={undoRepostHandler}
                          />
                        </div>
                      );
                    })}
                  {feedWindowed && feedBottomSpacer > 0 ? (
                    <div
                      style={{ height: feedBottomSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="bottom"
                    />
                  ) : null}
                  {loadMoreError ? (
                    <OsChromeListAlert
                      message={GUILD_FEED_LOAD_MORE_ERROR}
                      onRetry={() => loadMoreFeed()}
                    />
                  ) : hasMorePosts || loadingMore ? (
                    <div className="home-feed-load-more">
                      {hasMorePosts ? (
                        <div
                          ref={loadMoreRef}
                          className="home-feed-sentinel"
                          aria-hidden
                        />
                      ) : null}
                      {showFeedAppendPending ? (
                        <div className="list-append-pending">
                          <PulsingDots size="sm" label="Loading more" />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : feedPending ? (
                <PostRowSkeleton
                  rows={3}
                  showChannel={selectedFeedFilterId === 'all'}
                />
              ) : (
                <OsPageBodyAppear>
                  {state.feedError ? (
                    <div className="guild-state-card is-error">
                      <p>Guild posts could not load from the indexed feed.</p>
                      <OsEmptyAction onClick={() => void refresh()}>
                        Retry
                      </OsEmptyAction>
                    </div>
                  ) : (
                    <div className="guild-state-card">
                      {selectedFeedSpace
                        ? `No ${selectedFeedSpace.title.toLowerCase()} posts yet.`
                        : 'No guild posts yet.'}
                      {canCompose ? (
                        <OsEmptyAction onClick={openPostComposer}>
                          Share the first post
                        </OsEmptyAction>
                      ) : null}
                    </div>
                  )}
                </OsPageBodyAppear>
              )}
            </section>
          </>
        ) : null}
      </div>
      {composer ? (
        <ComposerSheet
          open
          mode={composer.mode}
          target={composer.target}
          targetAuthorProfile={
            composer.target
              ? postAuthorProfiles[composer.target.accountId]
              : undefined
          }
          initialText={composer.initialText ?? ''}
          initialFiles={composer.initialFiles}
          initialHideLinkPreview={composer.initialHideLinkPreview}
          initialBeats={composer.initialBeats}
          onModeChange={
            composer.target
              ? (mode) =>
                  setComposer((current) =>
                    current ? { ...current, mode } : current
                  )
              : undefined
          }
          destination={
            composer.mode === 'post' && config && postableSpaces.length > 0
              ? {
                  kind: 'guild' as const,
                  name: guildDisplayName(config.name, groupId),
                  channels: postableSpaces.map((space) => ({
                    id: space.id,
                    title: space.title,
                  })),
                  selectedChannelId: composerSpace?.id ?? postableSpaces[0]!.id,
                  onChannelChange: setComposerSpaceId,
                }
              : undefined
          }
          pending={modalPending}
          destinationError={
            composer.mode === 'post' && !composerSpace
              ? txToastError.composeNoGuildRoom
              : null
          }
          onClose={(draft) => {
            if (modalPending) return;
            if (composer.mode === 'post' && draft?.beats) {
              writeComposerThreadDraft(newPostDraftKey, draft.beats);
            } else if (composer.mode === 'reply' && composer.target && draft) {
              returnComposerDraft(
                writeDockDraftKey('post', postKey(composer.target)),
                draft
              );
            }
            setComposer(null);
          }}
          onSubmit={submitFromModal}
        />
      ) : null}
      {accountId ? (
        <AppStorageSheet
          open={storageSheetOpen}
          accountId={accountId}
          refreshKey={storageRefreshKey}
          onClose={() => setStorageSheetOpen(false)}
          onStorageChanged={() =>
            setStorageRefreshKey((current) => current + 1)
          }
        />
      ) : null}
      <>
        {config && manageSheet === 'requests' ? (
          <GuildMemberRequestsSheet
            open
            groupId={groupId}
            accountId={accountId}
            isMember={viewer?.isMember ?? false}
            memberDriven={config.memberDriven}
            onClose={() => {
              openManageSheet(null);
            }}
            onResolved={() => void refresh()}
          />
        ) : null}
        {config && manageSheet === 'members' ? (
          <>
            <GuildMembersSheet
              open
              groupId={groupId}
              seedMembers={state.members}
              manageContext={{
                viewerAccountId: accountId,
                viewerIsOwner: viewer?.isOwner ?? false,
                viewerIsAdmin: viewer?.isAdmin ?? false,
                memberDriven: config.memberDriven,
              }}
              onClose={() => {
                setAddMemberOpen(false);
                openManageSheet(null);
              }}
              onMembersChanged={() => void refresh()}
              onAddMember={canAddMember ? openAddMember : undefined}
              onAddStorage={(memberId) => {
                setGroupStorageRecipient(memberId);
                setGroupStorageNested(true);
                setGroupStorageSheetOpen(true);
              }}
            />
            <GuildAddMemberSheet
              open={addMemberOpen}
              groupId={groupId}
              memberIds={state.members.map((member) => member.memberId)}
              onClose={() => setAddMemberOpen(false)}
              onAdded={() => void refresh()}
            />
          </>
        ) : null}
        {config && manageSheet === 'proposals' ? (
          <GuildProposalsSheet
            open
            groupId={groupId}
            accountId={accountId}
            isMember={proposalsIsMember}
            memberDriven={config.memberDriven}
            accessGated={config.accessGated}
            focusProposal={initialProposal}
            onClose={() => {
              openManageSheet(null);
            }}
            onOpenRequests={
              viewer?.isMember
                ? () => {
                    replaceSheet();
                    openManageSheet('requests');
                  }
                : undefined
            }
            onResolved={() => void refresh()}
          />
        ) : null}
        {config ? (
          <GuildFactsSheet
            open={factsSheetOpen}
            groupId={groupId}
            guildName={guildDisplayName(config.name, groupId)}
            accessGated={config.accessGated}
            memberDriven={config.memberDriven}
            memberCount={memberCount}
            isMember={viewer?.isMember ?? false}
            isOwner={viewer?.isOwner ?? false}
            isAdmin={viewer?.isAdmin ?? false}
            canModerate={viewer?.canModerate ?? false}
            joinPending={joinPending}
            ownerId={config.ownerId}
            memberJoinedAt={viewerJoinedAt}
            createdAt={readGroupStatsCreatedAt(state.stats)}
            postCount={state.postCount}
            roomCount={feedSpaces.length}
            topics={config.topics}
            onClose={() => setFactsSheetOpen(false)}
            onOpenMembers={() => openManageSheet('members')}
            onHandoffMembers={() => {
              replaceSheet();
              setFactsSheetOpen(false);
              openManageSheet('members');
            }}
          />
        ) : null}
        {canOpenSettings ? (
          <GuildSettingsSheet
            open={settingsSheetOpen}
            guildName={
              config ? guildDisplayName(config.name, groupId) : undefined
            }
            viewer={settingsViewer}
            activeProposalCount={state.moderation?.activeProposalCount ?? 0}
            pendingRequestCount={pendingRequestCount}
            onClose={() => {
              setSettingsSheetOpen(false);
              // Handoff closes Settings while a successor already owns the
              // URL (`?sheet=proposals`). Do not wipe that entry.
              if (
                new URLSearchParams(window.location.search).get('sheet') ===
                'settings'
              ) {
                router.replace(guildPath(groupId), { scroll: false });
              }
            }}
            onHandoff={(id) => {
              replaceSheet();
              setSettingsSheetOpen(false);
              if (id === 'requests' || id === 'proposals') {
                settingsPredecessorRef.current = true;
                openManageSheet(id);
                return;
              }
              settingsPredecessorRef.current = false;
              if (id === 'edit') setEditSheetOpen(true);
              if (id === 'rooms') setRoomsSheetOpen(true);
              if (id === 'storage') {
                setGroupStorageNested(false);
                setGroupStorageRecipient(null);
                setGroupStorageSheetOpen(true);
              }
              // Let the successor sheet paint its cover before the URL swap
              // re-renders the guild shell underneath.
              queueMicrotask(() => {
                router.replace(guildPath(groupId), { scroll: false });
              });
            }}
            onEditGuild={() => setEditSheetOpen(true)}
            onOpenRooms={() => setRoomsSheetOpen(true)}
            onOpenGroupStorage={() => {
              setGroupStorageNested(false);
              setGroupStorageRecipient(null);
              setGroupStorageSheetOpen(true);
            }}
            onOpenProposals={() => openManageSheet('proposals')}
            onOpenRequests={() => openManageSheet('requests')}
          />
        ) : null}
        {canConfigure ? (
          <GuildGroupStorageSheet
            open={groupStorageSheetOpen}
            groupId={groupId}
            guildName={
              config ? guildDisplayName(config.name, groupId) : undefined
            }
            initialRecipient={groupStorageRecipient}
            memberDriven={config ? config.memberDriven : null}
            zIndex={groupStorageNested ? SHEET_Z.nested : undefined}
            onClose={() => {
              setGroupStorageSheetOpen(false);
              setGroupStorageRecipient(null);
              setGroupStorageNested(false);
            }}
          />
        ) : null}
        {canConfigure && config ? (
          <GuildEditSheet
            open={editSheetOpen}
            groupId={groupId}
            initial={config}
            onClose={() => {
              setEditSheetOpen(false);
            }}
            onSaved={() => void refresh()}
          />
        ) : null}
        {canConfigure && config ? (
          <GuildRoomsSheet
            open={roomsSheetOpen}
            groupId={groupId}
            structure={config.structure}
            memberDriven={config.memberDriven}
            onClose={() => {
              setRoomsSheetOpen(false);
            }}
            onSaved={() => void refresh()}
          />
        ) : null}
      </>
      {config ? (
        <GuildFeedAddRoomSheet
          open={addSpaceOpen}
          groupId={groupId}
          memberDriven={config.memberDriven}
          structure={config.structure}
          onClose={() => setAddSpaceOpen(false)}
          onSaved={(space) => {
            void refresh();
            if (space?.postPolicy === 'allowlist') {
              setWritersTarget({
                spaceId: space.id,
                spaceTitle: space.title,
                canEdit: true,
              });
            }
          }}
        />
      ) : null}
      {config ? (
        <GuildSpaceWritersSheet
          open={writersTarget != null}
          groupId={groupId}
          spaceId={writersTarget?.spaceId ?? ''}
          spaceTitle={writersTarget?.spaceTitle ?? ''}
          memberDriven={config.memberDriven}
          canEdit={writersTarget?.canEdit ?? true}
          onClose={() => setWritersTarget(null)}
          onSaved={() => void refresh()}
        />
      ) : null}
    </OsAppScreen>
  );
}
