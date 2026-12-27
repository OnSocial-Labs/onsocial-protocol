'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { postContentPath, type PostRow } from '@onsocial/sdk';
import { Divider } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  submitPersonalRepost,
  submitPersonalUnrepost,
} from '@/features/home/submit-personal-post';
import {
  useFocusWriteDock,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import { useReplyWriteDock } from '@/hooks/use-reply-write-dock';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import {
  writeDockDraftKey,
  WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
  writeDockReplyPreview,
  writeDockReplySpokenName,
} from '@/lib/os-write-dock';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { emptyCopy } from '@/lib/empty-copy';
import { GUILDS_PAGE_CLASS } from '@/lib/os-chrome-page';
import {
  guildChannelTitlesForGroup,
  seedGuildChannelTitles,
} from '@/lib/guild-channel-titles';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  clearWriteDockDraft,
  writeDockDraftFromComposer,
  writeDockExpandSeed,
  writeWriteDockDraft,
} from '@/lib/os-write-dock-draft';
import { postKey } from '@/features/home/post-card';
import { ResolvedFeedPostCard } from '@/features/home/resolved-feed-post-card';
import {
  PostRowSkeleton,
  PostThreadPageSkeleton,
} from '@/features/home/post-skeleton';
import { ThreadRail } from '@/features/home/thread-rail';
import { ThreadDiscoverPeek } from '@/features/home/thread-discover-peek';
import { ThreadRepliesSortButton } from '@/features/home/thread-replies-sort';
import { ThreadReplyLoadMoreFooter } from '@/features/home/thread-reply-load-more-footer';
import { ThreadViewQuotesRow } from '@/features/home/thread-view-quotes-row';
import { ThreadFoldLink } from '@/features/home/thread-fold-button';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import {
  catchUpAudienceSource,
  catchUpChipVisible,
  catchUpMentionAccountIds,
  catchUpRootTextLength,
  catchUpTextBearingReplyCount,
  citeNeedsPaging,
  expandRepliesToTarget,
  THREAD_CITE_PAGE_SIZE,
} from '@/features/home/thread-catch-up';
import {
  ThreadCatchUpChip,
  ThreadCatchUpHeaderSlot,
  ThreadCatchUpPanel,
  useThreadCatchUp,
} from '@/features/home/thread-catch-up-panel';
import { postMetaFromText } from '@/features/home/post-mentions';
import { placesMetaFromComposer } from '@/lib/post-place';
import { isOpenThreadReplyParent } from '@/features/home/feed-reply-open';
import {
  dispatchPersonalQuoteConfirmed,
  subscribePersonalReplyConfirmed,
} from '@/features/scarces/drop-compose-host';
import { seedScarceEmbedsFromSsr } from '@/features/scarces/scarce-embed-ledger';
import {
  ComposerSheet,
  type ComposerMode,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import {
  canViewerPostInChannel,
  guildSpaceFeedChannel,
} from '@/features/guilds/guild-structure';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import {
  inheritedGuildReplyFeedMeta,
  parseGuildPostAudiences,
} from '@/features/guilds/guild-post-feed-meta';
import {
  collectRelayTxHashes,
  guildPath,
  guildPostPath,
} from '@/features/guilds/guilds-data';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  seedPostAuthorProfilesFromFeed,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { usePollVotes } from '@/hooks/use-poll-votes';
import { useThreadLandAppear } from '@/hooks/use-land-opened-post';
import { invalidateThreadOpenCaches } from '@/lib/thread-first-page';
import {
  graftConfirmedReply,
  paintedReplyPosts,
  patchThreadCachesAfterConfirmedReply,
  threadHasConfirmedReply,
  withConfirmedLocalReplyRows,
} from '@/lib/thread-confirmed-reply';
import {
  threadControlPresenceClass,
  threadCoverReady,
  threadTailReplySkeletonRows,
} from '@/lib/thread-open';
import { useThreadFocusReply } from '@/hooks/use-thread-focus-reply';
import {
  asAncestorChainState,
  useAncestorChain,
  useQuotedPosts,
} from '@/hooks/use-quoted-posts';
import { collectRelationTargetAccountIds } from '@/lib/post-relation';
import {
  catchUpThreadRef,
  catchUpThreadRefReady,
  foldedCiteFocusHref,
  parentPostRefFromReply,
} from '@/lib/discover-moving';
import {
  appendThreadFocusReply,
  postQuotesPath,
  postThreadPath,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';
import {
  resolveThreadShareRow,
  resolveThreadShareTotals,
  threadShareRowHref,
} from '@/lib/thread-share-row';
import {
  sortThreadReplyRows,
  type ThreadReplySort,
} from '@/lib/thread-reply-sort';
import {
  GUILD_THREAD_LOAD_ERROR,
  guildThreadMissingCopy,
  useGuildThreadData,
} from '@/features/guilds/use-guild-thread-data';
import {
  buildReplyRows,
  foldedReplyForFocus,
  leafThreadNode,
  threadReplyRowKey,
  threadRootContinued,
  withoutIndexedPosts,
} from '@/lib/thread-display';
import { threadReplyRowEstimatePx } from '@/features/home/feed-block-estimate';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { useThreadReplyMemoryTrim } from '@/features/home/use-thread-reply-memory-trim';
import { THREAD_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { threadWindowSizeCache } from '@/lib/thread-window-heights';
import { resolveThreadFoldLabel } from '@/lib/thread-fold-label';
import {
  applyMediaKindOverride,
  buildOptimisticMediaEntries,
  readPostMediaUnmuteIndex,
} from '@/lib/post-media';
import {
  normalizeComposerContentLabels,
  type PostContentLabels,
} from '@/lib/post-content-labels';
import {
  txToastConfirming,
  txToastError,
  txToastInfo,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { playPostFocusVideo } from '@/hooks/use-post-list-video';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { SHEET_Z, postLayerOverlayZ } from '@/lib/sheet-z';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import type { PostEngagementMap } from '@/lib/feed-paint-hydrate';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import {
  isFeedRowSeed,
  isSolidThreadRootSeed,
  threadRootRevisionLabel,
} from '@/lib/row-seed-root';

interface LiveGuildPostPanelProps {
  groupId: string;
  author: string;
  postId: string;
  initial?: GuildPostPageData | null;
  /** Sheet over a feed. The sheet already supplies the Post header. */
  embedded?: boolean;
  /**
   * Media-face reply drawer — root media already fills the film above; keep
   * the card chrome without a second jacket.
   */
  hideRootMedia?: boolean;
  /** False while the sheet is parked under a profile. */
  replyDockEnabled?: boolean;
  /** Covered trail sheet — freeze land/scroll for identity back. */
  parked?: boolean;
  /** Pin the opened post under the header. Off for media-band embeds. */
  landSeat?: boolean;
  /** Muted guild name above the author. Off when this guild is already the screen. */
  showGuildLine?: boolean;
  /** Room line on the opened post. Off inside one room. */
  showChannel?: boolean;
  /** Passed to posts opened from this thread. */
  sheetContext?: ThreadSheetContext | null;
  /** Sheet appear waits until the opened post is on screen. */
  onThreadPainted?: () => void;
}

export function LiveGuildPostPanel({
  groupId,
  author,
  postId,
  initial = null,
  embedded = false,
  hideRootMedia = false,
  replyDockEnabled = true,
  parked = false,
  landSeat = true,
  showGuildLine = true,
  showChannel: showRoom = true,
  sheetContext = null,
  onThreadPainted,
}: LiveGuildPostPanelProps) {
  seedScarceEmbedsFromSsr(initial?.scarceEmbeds);
  if (initial?.root) seedPostAuthorProfilesFromFeed([initial.root]);
  const {
    accountId,
    isConnected,
    isLoading: walletLoading,
    connect,
  } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const { safeMode } = useViewerSafeMode();
  const router = useRouter();
  const searchParams = useSearchParams();
  const ownerZ = usePostLayerOwnerZ();
  const mediaUnmuted = searchParams.get('media') === 'unmute';
  const mediaResumeIndex = readPostMediaUnmuteIndex(searchParams);
  /** Sticky: opened with `?reply=` — pin the reply under-header, not the OP. */
  const [replyFocusLand] = useState(() => {
    if (typeof window !== 'undefined') {
      return Boolean(
        new URLSearchParams(window.location.search).get(
          THREAD_FOCUS_REPLY_QUERY
        )
      );
    }
    return Boolean(searchParams.get(THREAD_FOCUS_REPLY_QUERY));
  });
  /*
   * The hook writes session snapshots after fetches; it reads the live
   * engagement map through this ref so cached counts match what painted.
   */
  const engagementLatestRef = useRef<PostEngagementMap | null>(null);
  const {
    loadState,
    error,
    softListAlert,
    setSoftListAlert,
    rootRevision,
    repliesResolved,
    shareTailReady,
    seededEngagement,
    conversation,
    setConversation,
    replyTree,
    setReplyTree,
    localReplies,
    setLocalReplies,
    localQuotes,
    setLocalQuotes,
    guildStructure,
    guildName,
    viewerAccess,
    viewerAccessResolved,
    hasMoreReplies,
    setHasMoreReplies,
    hasMoreRepliesRef,
    paginatedRef,
    loadingMore,
    loadMoreError,
    rootPath,
    refresh,
    loadMore,
    scheduleReconcile,
  } = useGuildThreadData({
    groupId,
    author,
    postId,
    initial,
    accountId,
    walletLoading,
    engagementLatestRef,
  });
  const [modalTarget, setModalTarget] = useState<PostRow | null>(null);
  const [modalMode, setModalMode] = useState<ComposerMode>('quote');
  const [modalSeed, setModalSeed] = useState<{ text: string; files: File[] }>({
    text: '',
    files: [],
  });
  const [dockTarget, setDockTarget] = useState<PostRow | null>(null);
  const [modalPending, setModalPending] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [replySort, setReplySort] = useState<ThreadReplySort>('relevant');
  const [online, setOnline] = useState(true);
  const channelTitleById = useMemo(() => {
    const titles: Record<string, string> = {
      ...guildChannelTitlesForGroup(groupId),
    };
    if (!guildStructure) return titles;
    for (const space of guildStructure.spaces) {
      titles[space.id] = space.title;
      titles[guildSpaceFeedChannel(space)] = space.title;
    }
    return titles;
  }, [groupId, guildStructure]);
  useEffect(() => {
    if (!guildStructure || Object.keys(channelTitleById).length === 0) return;
    seedGuildChannelTitles(groupId, channelTitleById);
  }, [channelTitleById, groupId, guildStructure]);
  // Author's thread + folded branches; chain-confirmed locals splice under
  // their parent (nested) or append (root) until the fold model shows them.
  const replyRows = useMemo(() => {
    const rows = buildReplyRows(replyTree, conversation.root?.accountId);
    return withConfirmedLocalReplyRows(
      rows,
      localReplies,
      paintedReplyPosts(rows),
      rootPath
    );
  }, [replyTree, conversation.root, localReplies, rootPath]);
  const replyFocusKey = useMemo(
    () =>
      replyRows
        .flatMap((row) => (row.kind === 'post' ? [postKey(row.post)] : []))
        .join('\n'),
    [replyRows]
  );
  // Fold labels flag the thread author as the notable name in mixed folds.
  const foldNotableIds = useMemo(() => {
    const rootAuthorId = conversation.root?.accountId;
    return rootAuthorId ? new Set([rootAuthorId]) : undefined;
  }, [conversation.root?.accountId]);
  const revealReplyRowRef = useRef<(key: string) => boolean>(() => false);
  const resolveFocusRowKeyRef = useRef<(postId: string) => string | null>(
    () => null
  );
  const resolveFoldedFocusPostRef = useRef<(postId: string) => PostRow | null>(
    () => null
  );
  const openFoldedFocusRef = useRef<(post: PostRow) => boolean>(() => false);
  const { openPostThread } = usePostThreadLayer();
  // Quotes read newest-first — your fresh quote leads the list.
  const quotes = useMemo(
    () => [
      ...withoutIndexedPosts(localQuotes, conversation.quotes),
      ...conversation.quotes,
    ],
    [conversation.quotes, localQuotes]
  );
  const replyPosts = useMemo(
    () => replyRows.flatMap((row) => (row.kind === 'post' ? [row.post] : [])),
    [replyRows]
  );
  const threadPosts = useMemo(
    () => [
      ...(conversation.root ? [conversation.root] : []),
      ...replyPosts,
      ...quotes,
    ],
    [conversation.root, replyPosts, quotes]
  );
  // Full ancestor chain up to the conversation root, oldest first.
  const parentPath = conversation.root?.parentPath;
  const { ancestors: ancestorChain, ready: ancestorsReady } =
    asAncestorChainState(useAncestorChain(parentPath));
  const hasParent = Boolean(parentPath);
  const hasAncestorRows = ancestorChain.length > 0;
  const openedPostRef = useRef<HTMLDivElement>(null);
  const threadHostRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLElement | null>(null);
  const replyLoadMoreRef = useRef<HTMLDivElement | null>(null);
  // Trending needs every reply score; Relevant / Recent only the mounted band.
  const replyEngagementBandRef = useRef<ReadonlySet<string> | null>(null);
  const [replyEngagementBandEpoch, setReplyEngagementBandEpoch] = useState(0);
  const engagementPosts = useMemo(() => {
    const pinned = [
      ...ancestorChain,
      ...(conversation.root ? [conversation.root] : []),
    ];
    if (replySort === 'trending') {
      return [...pinned, ...replyPosts];
    }
    const band = replyEngagementBandRef.current;
    if (band == null) return [...pinned, ...replyPosts];
    return [...pinned, ...replyPosts.filter((post) => band.has(postKey(post)))];
  }, [
    ancestorChain,
    conversation.root,
    replyPosts,
    replySort,
    replyEngagementBandEpoch,
  ]);
  const quotedPostSources = useMemo(
    () => [...threadPosts, ...ancestorChain],
    [threadPosts, ancestorChain]
  );
  const quotedPosts = useQuotedPosts(quotedPostSources);
  const postAuthorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const post of threadPosts) ids.add(post.accountId);
    for (const post of Object.values(quotedPosts)) ids.add(post.accountId);
    for (const post of ancestorChain) ids.add(post.accountId);
    for (const targetId of collectRelationTargetAccountIds(threadPosts)) {
      ids.add(targetId);
    }
    for (const targetId of collectRelationTargetAccountIds(ancestorChain)) {
      ids.add(targetId);
    }
    return Array.from(ids);
  }, [threadPosts, quotedPosts, ancestorChain]);
  const postAuthorProfiles = usePostAuthorProfiles(postAuthorIds);
  const retainEngagementPosts = useMemo(
    () => [
      ...ancestorChain,
      ...(conversation.root ? [conversation.root] : []),
      ...replyPosts,
    ],
    [ancestorChain, conversation.root, replyPosts]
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
    initial: seededEngagement,
    retainPosts: retainEngagementPosts,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });
  engagementLatestRef.current = engagement;
  const { pollTallyFor, castVote, isPollVotePending } = usePollVotes(
    engagementPosts,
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

  // Quote count comes from engagement. Local quotes only raise it until then.
  const rootEngagement = conversation.root
    ? engagement[postKey(conversation.root)]
    : undefined;
  const { quoteTotal, repostTotal } = resolveThreadShareTotals({
    quoteCount: rootEngagement?.quoteCount,
    repostCount: rootEngagement?.repostCount,
    localQuotes: quotes.length,
  });
  const shareRow = resolveThreadShareRow(quoteTotal, repostTotal);
  const replySkeletonRows = threadTailReplySkeletonRows(
    repliesResolved,
    conversation.root?.replyCount
  );
  const rootEngagementKey = conversation.root
    ? postKey(conversation.root)
    : null;
  const emptyTailReady =
    shareTailReady &&
    (rootEngagementKey == null ||
      Boolean(
        seededEngagement?.[rootEngagementKey] || engagement[rootEngagementKey]
      ));
  /*
   * Feed-row open already showed the OP — land and lift the cover with that
   * seed. Thin Talked about shells wait for a solid root. Permalink / SSR
   * still wait for the first reply page.
   */
  const rootFromFeed = isFeedRowSeed(initial);
  const solidRoot = isSolidThreadRootSeed(conversation.root);
  const rootReadyForPaint =
    loadState === 'missing' ||
    loadState === 'error' ||
    solidRoot ||
    (!rootFromFeed && Boolean(conversation.root));
  const feedRootReady = rootFromFeed && solidRoot;
  const { landSettled, releaseSeatGuard } = useThreadLandAppear({
    openedPostRef,
    postId: conversation.root?.postId,
    hasParent,
    ancestorsReady,
    loadReady:
      loadState === 'ready' || loadState === 'missing' || loadState === 'error',
    hasRoot: rootReadyForPaint,
    pinKey: conversation.root?.postId ?? '',
    parked,
    // Focus opens pin the reply under-header; skip OP pin so it cannot fight.
    landSeat: landSeat && !replyFocusLand,
    seatGuard: landSeat && !replyFocusLand,
    tailReady: feedRootReady || repliesResolved,
    onThreadPainted,
  });
  // After under-header land — release seat guard before focus scroll.
  // Reply-focus opens wait for a solid OP so soft-fill does not shift the seat.
  const threadFocus = useThreadFocusReply(
    (loadState === 'ready' || loadState === 'missing') &&
      landSettled &&
      (!replyFocusLand || rootReadyForPaint),
    replyFocusKey,
    {
      resolveFocusRowKey: (postId) => resolveFocusRowKeyRef.current(postId),
      revealRow: (key) => revealReplyRowRef.current(key),
      releaseLandSeatGuard: releaseSeatGuard,
      resolveFoldedFocusPost: (postId) =>
        resolveFoldedFocusPostRef.current(postId),
      openFoldedFocus: (post) => openFoldedFocusRef.current(post),
    }
  );
  const permalinkReady = threadCoverReady({
    loadState,
    hasRoot: rootReadyForPaint,
    repliesResolved,
    rootFromFeed: feedRootReady,
  });
  const textBearingReplyCount = catchUpTextBearingReplyCount(replyPosts);
  const rootTextLength = catchUpRootTextLength(conversation.root?.value);
  const ancestorTop = useMemo(() => {
    const top = ancestorChain[0];
    if (!top) return null;
    return { author: top.accountId, postId: top.postId };
  }, [ancestorChain]);
  const catchUpRef = useMemo(
    () => catchUpThreadRef(conversation.root, { author, postId }, ancestorTop),
    [conversation.root, author, postId, ancestorTop]
  );
  const catchUpReady = catchUpThreadRefReady(conversation.root, {
    ancestorsReady,
    hasAncestorTop: Boolean(ancestorTop),
  });
  const catchUpAudiencePost = useMemo(
    () => catchUpAudienceSource(conversation.root, ancestorChain),
    [conversation.root, ancestorChain]
  );
  const showCatchUp =
    catchUpReady &&
    catchUpChipVisible({
      mediaDrawer: hideRootMedia,
      ready: permalinkReady && loadState === 'ready',
      post: catchUpAudiencePost,
      textBearingReplyCount,
      rootTextLength,
      guildMember: viewerAccessResolved && viewerAccess.isMember,
    });
  const catchUp = useThreadCatchUp({
    author: catchUpRef.author,
    postId: catchUpRef.postId,
    enabled: showCatchUp,
    viewerAccountId: accountId,
    onOpen: releaseSeatGuard,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });
  const catchUpAuthorIds = useMemo(() => {
    if (!catchUp.open) return [];
    const authors = catchUp.bullets.map((bullet) => bullet.author);
    const mentioned = catchUpMentionAccountIds(
      catchUp.bullets.map((bullet) => bullet.text)
    );
    return [...new Set([...authors, ...mentioned])];
  }, [catchUp.open, catchUp.bullets]);
  const catchUpProfiles = usePostAuthorProfiles(catchUpAuthorIds);
  const [citeNote, setCiteNote] = useState<
    'unavailable' | 'unreachable' | 'error' | null
  >(null);
  const [pendingReplyId, setPendingReplyId] = useState<string | null>(null);
  const lastCiteRef = useRef<{ replyId: string; author: string } | null>(null);
  const sortedReplyRows = useMemo(
    () => sortThreadReplyRows(replyRows, replySort, engagement),
    [replyRows, replySort, engagement]
  );

  /*
   * Reply windowing — same integration as the personal thread panel: past
   * the row threshold, far rows collapse into spacers; the deep-link focus
   * target stays pinned mounted while its retry loop looks for it.
   */
  const replyRowKeys = useMemo(
    () => sortedReplyRows.map(threadReplyRowKey),
    [sortedReplyRows]
  );
  const replyRowEstimates = useMemo(
    () =>
      sortedReplyRows.map((row) => threadReplyRowEstimatePx(row, quotedPosts)),
    [sortedReplyRows, quotedPosts]
  );
  const replyStackRef = useRef<HTMLDivElement | null>(null);
  const focusPinKey = useMemo(() => {
    const pending = threadFocus.pendingPostId;
    if (!pending) return null;
    for (let index = 0; index < sortedReplyRows.length; index += 1) {
      const row = sortedReplyRows[index]!;
      if (row.kind === 'post' && row.post.postId === pending) {
        return replyRowKeys[index]!;
      }
    }
    return null;
  }, [sortedReplyRows, replyRowKeys, threadFocus.pendingPostId]);
  const replySizeCache = useMemo(
    () => threadWindowSizeCache(rootPath),
    [rootPath]
  );
  useEffect(() => {
    if (replySort !== 'trending') return;
    if (replyEngagementBandRef.current == null) return;
    replyEngagementBandRef.current = null;
    setReplyEngagementBandEpoch((value) => value + 1);
  }, [replySort]);
  useEffect(() => {
    if (replySort !== 'trending') return;
    if (replyEngagementBandRef.current == null) return;
    replyEngagementBandRef.current = null;
    setReplyEngagementBandEpoch((value) => value + 1);
  }, [replySort]);
  const onReplyWindowRangeChange = useCallback(
    (range: { start: number; end: number }) => {
      if (replySort === 'trending') {
        if (replyEngagementBandRef.current != null) {
          replyEngagementBandRef.current = null;
          setReplyEngagementBandEpoch((value) => value + 1);
        }
        return;
      }
      const from = Math.max(0, range.start - 1);
      const to = Math.min(replyRowKeys.length, range.end + 1);
      const next = new Set<string>();
      for (let index = from; index < to; index += 1) {
        const key = replyRowKeys[index];
        if (key) next.add(key);
      }
      const prev = replyEngagementBandRef.current;
      if (
        prev &&
        prev.size === next.size &&
        [...next].every((key) => prev.has(key))
      ) {
        return;
      }
      replyEngagementBandRef.current = next;
      setReplyEngagementBandEpoch((value) => value + 1);
    },
    [replyRowKeys, replySort]
  );
  const {
    windowed: replyWindowed,
    start: replyWindowStart,
    end: replyWindowEnd,
    topSpacer: replyTopSpacer,
    bottomSpacer: replyBottomSpacer,
    registerRow: registerReplyRow,
    revealRow: revealReplyRow,
  } = useFeedWindow({
    keys: replyRowKeys,
    hostRef: replyStackRef,
    sizeCache: replySizeCache,
    pinnedKey: focusPinKey,
    anchorQuery: THREAD_ANCHOR_QUERY,
    estimate: replyRowEstimates,
    onRangeChange: onReplyWindowRangeChange,
  });
  revealReplyRowRef.current = revealReplyRow;
  resolveFocusRowKeyRef.current = (pendingId: string) => {
    if (conversation.root?.postId === pendingId) {
      return postKey(conversation.root);
    }
    for (let index = 0; index < sortedReplyRows.length; index += 1) {
      const row = sortedReplyRows[index]!;
      if (row.kind === 'post' && row.post.postId === pendingId) {
        return replyRowKeys[index]!;
      }
    }
    return null;
  };
  resolveFoldedFocusPostRef.current = (pendingId: string) =>
    foldedReplyForFocus(sortedReplyRows, pendingId);
  openFoldedFocusRef.current = (post: PostRow) => {
    const withGroup = { ...post, groupId: post.groupId ?? groupId };
    const href = foldedCiteFocusHref(withGroup, postId);
    const parent = parentPostRefFromReply(withGroup);
    const seedSelf = !parent || parent.postId === postId;
    const painted =
      parent && !seedSelf
        ? sortedReplyRows.find(
            (row) => row.kind === 'post' && row.post.postId === parent.postId
          )
        : null;
    const root = seedSelf
      ? post
      : painted?.kind === 'post'
        ? painted.post
        : null;
    if (openPostThread({ href, root, context: sheetContext })) return true;
    router.push(href);
    return true;
  };

  useEffect(() => {
    if (!mediaUnmuted) return;
    playPostFocusVideo(mediaResumeIndex);
  }, [mediaUnmuted, mediaResumeIndex, conversation.root?.postId]);

  const threadChannel = conversation.root?.channel;
  const canPostInChannel = useCallback(
    (channel: string | null | undefined) =>
      guildStructure
        ? canViewerPostInChannel(guildStructure, channel, viewerAccess)
        : false,
    [guildStructure, viewerAccess]
  );
  const canPostInThread = canPostInChannel(threadChannel);
  /* Structure and ACL arrive after the sheet paints. Until then a signed-in
     reply still opens the dock; a resolved denial hides it. */
  const postAccessReady = Boolean(guildStructure) && viewerAccessResolved;

  const performSubmit = async (
    target: PostRow,
    mode: ComposerMode,
    text: string,
    files: File[] = [],
    contentLabels: PostContentLabels = {},
    places?: string[]
  ): Promise<{ confirmed: boolean; newPostId: string }> => {
    const newPostId = Date.now().toString();
    const { client } = await getClient();
    const ref = {
      author: target.accountId,
      groupId,
      postId: target.postId,
    };
    const feedMeta = applyMediaKindOverride(
      inheritedGuildReplyFeedMeta(target, {
        fallbackChannel: threadChannel,
        fallbackKind: conversation.root?.kind ?? null,
        fallbackAudiences: conversation.root
          ? parseGuildPostAudiences(conversation.root.audiences)
          : undefined,
      }),
      files
    );
    const tagPayload = {
      ...postMetaFromText(text),
      ...placesMetaFromComposer(places),
    };
    const postData = {
      text,
      access: 'group' as const,
      groupId,
      timestamp: Date.now(),
      ...tagPayload,
      ...feedMeta,
      ...contentLabels,
      ...(files.length ? { files } : {}),
    };
    const response =
      mode === 'quote'
        ? await client.groups.quotePost(groupId, ref, postData, newPostId)
        : await client.groups.replyToPost(groupId, ref, postData, newPostId);
    const confirmed = await trackTransaction({
      txHashes: collectRelayTxHashes(response),
      submittedMessage:
        mode === 'quote'
          ? txToastConfirming.quotingGuildPost
          : txToastConfirming.postingToGuild,
      successMessage:
        mode === 'quote'
          ? txToastSuccess.guildQuotePublished
          : txToastSuccess.guildPostPublished,
      failureMessage:
        mode === 'quote'
          ? txToastError.guildQuoteFailed
          : txToastError.guildPostFailed,
    });
    return { confirmed, newPostId };
  };

  const insertConfirmedRootChild = (
    mode: ComposerMode,
    text: string,
    newPostId: string,
    files: File[] = [],
    contentLabels: PostContentLabels = {},
    places?: string[],
    /** Reply parent — root or nested target. */
    parent: PostRow | null = conversation.root
  ) => {
    if (!accountId) return;
    const feedMeta = applyMediaKindOverride(
      conversation.root ? inheritedGuildReplyFeedMeta(conversation.root) : {},
      files
    );
    const tagPayload = {
      ...postMetaFromText(text),
      ...placesMetaFromComposer(places),
    };
    const media = files.length ? buildOptimisticMediaEntries(files) : undefined;
    const parentPath = parent
      ? postContentPath(parent).trim() || rootPath
      : rootPath;
    const parentAuthor = parent?.accountId ?? author;
    // Chain-confirmed; show immediately while the indexer catches up.
    const confirmedRow: PostRow = {
      accountId,
      postId: newPostId,
      value: JSON.stringify({
        v: 1,
        text,
        ...tagPayload,
        ...(media ? { media } : {}),
        ...contentLabels,
      }),
      blockHeight: 0,
      blockTimestamp: Date.now(),
      groupId,
      ...feedMeta,
      ...(mode === 'quote'
        ? { refAuthor: author, refPath: rootPath, refType: 'post' }
        : {
            parentAuthor,
            parentPath,
            parentType: 'post',
          }),
    };
    if (mode === 'quote') {
      setLocalQuotes((current) => [...current, confirmedRow]);
      invalidateThreadOpenCaches(rootPath);
      scheduleReconcile();
      return;
    }
    insertConfirmedReply(confirmedRow);
  };

  const insertConfirmedReply = (optimisticPost: PostRow) => {
    const key = postKey(optimisticPost);
    // Sync presence — do not trust setState updater side effects for focus.
    const alreadyLocal = localReplies.some((row) => postKey(row) === key);
    const alreadyTree = threadHasConfirmedReply(replyTree, optimisticPost);
    const inserted = !alreadyLocal || !alreadyTree;
    if (!alreadyLocal) {
      setLocalReplies((current) =>
        current.some((row) => postKey(row) === key)
          ? current
          : [...current, optimisticPost]
      );
    }
    if (!alreadyTree) {
      setReplyTree((current) =>
        graftConfirmedReply(current, optimisticPost, rootPath)
      );
    }
    // Compose seat — keep above the dock. Deep-link / cite use underHeader.
    if (inserted) {
      threadFocus.requestFocus(optimisticPost, 'compose');
    }
    patchThreadCachesAfterConfirmedReply({
      rootPath,
      reply: optimisticPost,
      kind: 'guild',
    });
    scheduleReconcile();
  };
  const insertConfirmedReplyRef = useRef(insertConfirmedReply);
  insertConfirmedReplyRef.current = insertConfirmedReply;

  useEffect(() => {
    const root = conversation.root;
    if (!root) return;
    return subscribePersonalReplyConfirmed(({ parent, reply }) => {
      if (!isOpenThreadReplyParent(root, parent)) return;
      insertConfirmedReplyRef.current(reply);
    });
  }, [conversation.root]);

  const openComposerModal = useCallback(
    (mode: ComposerMode) => (target: PostRow) => {
      setModalMode(mode);
      setModalError(null);
      setModalTarget(target);
    },
    []
  );

  const submitFromModal = async (payload: ComposerSubmit) => {
    const target = modalTarget;
    const text = payload.text.trim();
    const files = payload.files ?? [];
    const contentLabels = normalizeComposerContentLabels(payload);
    if (!target || modalPending || (!text && !files.length)) return;

    const channel = target.channel ?? threadChannel;
    if (!canPostInChannel(channel)) {
      setModalError(txToastInfo.guildCannotReplyInRoom);
      return;
    }

    if (!isConnected || !accountId) {
      await connect();
      return;
    }

    setModalError(null);
    setModalPending(true);
    try {
      const { confirmed, newPostId } = await performSubmit(
        target,
        modalMode,
        text,
        files,
        contentLabels,
        payload.places
      );
      if (confirmed) {
        if (modalMode === 'quote') {
          insertConfirmedRootChild(
            'quote',
            text,
            newPostId,
            files,
            contentLabels,
            payload.places
          );
          dispatchPersonalQuoteConfirmed(target);
        } else {
          insertConfirmedRootChild(
            'reply',
            text,
            newPostId,
            files,
            contentLabels,
            payload.places,
            target
          );
          clearWriteDockDraft(writeDockDraftKey('post', postKey(target)));
        }
        setModalTarget(null);
        setModalSeed({ text: '', files: [] });
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setModalError(
        cause instanceof Error
          ? cause.message
          : modalMode === 'quote'
            ? 'Could not quote this post.'
            : 'Could not reply to this post.'
      );
    } finally {
      setModalPending(false);
    }
  };

  const focusWriteDock = useFocusWriteDock();
  const [dockBlockedMessage, setDockBlockedMessage] = useState<string | null>(
    null
  );
  /** Join / room → locked dock in place (Join CTA stays on the guild page). */
  const gateGuildWrite = useCallback(
    (channel: string | null | undefined): 'ok' | 'join' | 'room' => {
      if (!accountId || !postAccessReady) return 'ok';
      if (canPostInChannel(channel)) return 'ok';
      if (!viewerAccess.isMember) return 'join';
      return 'room';
    },
    [accountId, canPostInChannel, postAccessReady, viewerAccess.isMember]
  );
  const denyGuildWrite = useCallback(
    (post: PostRow, gate: 'join' | 'room') => {
      setDockBlockedMessage(
        gate === 'join'
          ? txToastInfo.guildJoinToReply
          : txToastInfo.guildCannotReplyInRoom
      );
      setDockTarget(post);
      focusWriteDock();
    },
    [focusWriteDock]
  );
  const threadDraftKey = conversation.root
    ? writeDockDraftKey('post', postKey(conversation.root))
    : undefined;
  const threadWriteRef = useRef({
    threadChannel,
    threadDraftKey,
    gateGuildWrite,
    denyGuildWrite,
    focusWriteDock,
    openComposerModal,
    accountId,
    getClient,
    trackTransaction,
    withSharePending,
    confirmRepost,
    confirmUnrepost,
  });
  useLayoutEffect(() => {
    threadWriteRef.current = {
      threadChannel,
      threadDraftKey,
      gateGuildWrite,
      denyGuildWrite,
      focusWriteDock,
      openComposerModal,
      accountId,
      getClient,
      trackTransaction,
      withSharePending,
      confirmRepost,
      confirmUnrepost,
    };
  }, [
    accountId,
    confirmRepost,
    confirmUnrepost,
    denyGuildWrite,
    focusWriteDock,
    gateGuildWrite,
    getClient,
    openComposerModal,
    threadChannel,
    threadDraftKey,
    trackTransaction,
    withSharePending,
  ]);

  const replyHandler = useCallback((post: PostRow) => {
    const write = threadWriteRef.current;
    const channel = post.channel ?? write.threadChannel;
    const gate = write.gateGuildWrite(channel);
    if (gate !== 'ok') {
      write.denyGuildWrite(post, gate);
      return;
    }
    setDockBlockedMessage(null);
    setDockTarget(post);
    write.focusWriteDock();
  }, []);
  const quoteHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const write = threadWriteRef.current;
      const channel = post.channel ?? write.threadChannel;
      const gate = write.gateGuildWrite(channel);
      if (gate !== 'ok') {
        write.denyGuildWrite(post, gate);
        return;
      }
      setDockBlockedMessage(null);
      setModalSeed({ text: '', files: [] });
      write.openComposerModal('quote')(post);
    };
  }, [canPostInThread]);
  const expandReply = useCallback((post: PostRow, payload: WriteDockSubmit) => {
    const write = threadWriteRef.current;
    const channel = post.channel ?? write.threadChannel;
    const gate = write.gateGuildWrite(channel);
    if (gate !== 'ok') {
      write.denyGuildWrite(post, gate);
      return;
    }
    setDockBlockedMessage(null);
    const draftKey =
      write.threadDraftKey ?? writeDockDraftKey('post', postKey(post));
    const seed = writeDockExpandSeed(draftKey, payload);
    setModalSeed({ text: seed.initialText, files: seed.initialFiles });
    write.openComposerModal('reply')(post);
  }, []);
  const repostHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const write = threadWriteRef.current;
      const channel = post.channel ?? write.threadChannel;
      const gate = write.gateGuildWrite(channel);
      if (gate !== 'ok') {
        write.denyGuildWrite(post, gate);
        return;
      }
      void write.withSharePending(post, async () => {
        const accountId = write.accountId;
        if (!accountId) return;
        try {
          const { client } = await write.getClient();
          const result = await submitPersonalRepost({
            client,
            accountId,
            target: post,
            trackTransaction: write.trackTransaction,
          });
          if (result.confirmed && result.optimisticPost) {
            write.confirmRepost(post, {
              postId: result.optimisticPost.postId,
              groupId: result.optimisticPost.groupId,
            });
          }
        } catch {
          // toast via trackTransaction
        }
      });
    };
  }, [canPostInThread]);
  const undoRepostHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const viewer = engagementLatestRef.current?.[postKey(post)];
      const viewerRepostId = viewer?.viewerRepostId;
      const write = threadWriteRef.current;
      const accountId = write.accountId;
      if (!accountId || !viewerRepostId || !viewer) return;
      void write.withSharePending(post, async () => {
        try {
          const { client } = await write.getClient();
          const result = await submitPersonalUnrepost({
            client,
            accountId,
            target: post,
            viewerRepost: {
              postId: viewerRepostId,
              groupId: viewer.viewerRepostGroupId,
            },
            trackTransaction: write.trackTransaction,
          });
          if (result.confirmed) write.confirmUnrepost(post);
        } catch {
          // toast via trackTransaction
        }
      });
    };
  }, [canPostInThread]);

  const hrefForPost = (target: PostRow) =>
    guildPostPath(target.groupId ?? groupId, target.accountId, target.postId);

  const nestMenuZ = embedded ? SHEET_Z.confirm : undefined;
  const root = conversation.root;
  const writeTarget = dockTarget ?? root;
  const nestedDockReply = Boolean(
    root && writeTarget && postKey(writeTarget) !== postKey(root)
  );
  const writeName = writeTarget
    ? writeDockReplySpokenName(
        writeTarget.accountId,
        postAuthorProfiles[writeTarget.accountId]?.displayName
      )
    : '';
  const writePreview =
    nestedDockReply && writeTarget
      ? writeDockReplyPreview(writeTarget.value, 96, safeMode)
      : '';
  const clearDockReply = () => {
    setDockBlockedMessage(null);
    setDockTarget(null);
  };
  const writeAbove =
    nestedDockReply && writeName ? (
      <OsWriteDockReplyChip
        label={writeName}
        preview={writePreview || null}
        onCancel={clearDockReply}
      />
    ) : null;
  useReplyWriteDock({
    target: writeTarget,
    enabled:
      replyDockEnabled &&
      Boolean(root) &&
      (Boolean(dockBlockedMessage) ||
        !accountId ||
        !postAccessReady ||
        canPostInThread),
    disabled: Boolean(modalTarget),
    blockedMessage: dockBlockedMessage,
    placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
    above: writeAbove,
    onClearReply:
      nestedDockReply || dockBlockedMessage ? clearDockReply : undefined,
    revision: writeTarget
      ? `${postKey(writeTarget)}:${dockBlockedMessage ? 'blocked' : 'open'}`
      : '',
    draftKey: dockBlockedMessage ? undefined : threadDraftKey,
    onExpand:
      writeTarget && !dockBlockedMessage
        ? (payload) => expandReply(writeTarget, payload)
        : undefined,
    onConfirmed: (reply) => {
      insertConfirmedReply(reply);
      clearDockReply();
    },
  });

  const rootContinued = threadRootContinued(
    conversation.root?.accountId,
    sortedReplyRows
  );

  const replyListRows: ReactNode[] = [];
  for (let index = replyWindowStart; index < replyWindowEnd; index += 1) {
    const row = sortedReplyRows[index];
    if (!row) continue;
    if (row.kind === 'more') {
      const foldLabel =
        resolveThreadFoldLabel(row.hidden, {
          profiles: postAuthorProfiles,
          notableAccountIds: foldNotableIds,
        }) ??
        (row.hiddenCount === 1
          ? 'Show 1 more reply'
          : `Show ${row.hiddenCount} more replies`);
      const target = row.hidden[0];
      const foldKey = threadReplyRowKey(row);
      if (!target) continue;
      replyListRows.push(
        <div
          key={foldKey}
          ref={registerReplyRow(foldKey)}
          data-thread-focus-key={foldKey}
        >
          <ThreadFoldLink
            href={guildPostPath(
              target.groupId ?? groupId,
              target.accountId,
              target.postId
            )}
            root={target}
            context={sheetContext}
          >
            {foldLabel}
          </ThreadFoldLink>
        </div>
      );
      continue;
    }

    const next = sortedReplyRows[index + 1];
    const connectedToNext =
      next !== undefined &&
      (next.kind === 'more' ||
        (next.kind === 'post' && next.connectedToPrevious));
    const continuesRoot = rootContinued && index === 0;
    const itemClassName = [
      'post-thread-item',
      row.connectedToPrevious
        ? 'post-thread-item--up post-thread-item--cont'
        : continuesRoot
          ? 'post-thread-item--up'
          : '',
      connectedToNext ? 'post-thread-item--down' : '',
      threadFocus.isHighlighted(row.post)
        ? 'post-thread-item--focus-reply'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    const rowKey = threadReplyRowKey(row);
    replyListRows.push(
      <div key={rowKey} ref={registerReplyRow(rowKey)}>
        {index > 0 && !row.connectedToPrevious ? (
          <Divider variant="item" className="post-row-divider" />
        ) : null}
        <div
          className={itemClassName}
          data-thread-focus-reply={row.post.postId}
          data-thread-focus-key={postKey(row.post)}
        >
          <ThreadRail
            up={row.connectedToPrevious || continuesRoot}
            down={connectedToNext}
          />
          <ResolvedFeedPostCard
            post={row.post}
            quotedPosts={quotedPosts}
            postAuthorProfiles={postAuthorProfiles}
            hrefForPost={hrefForPost}
            videoSoundControl
            sheetContext={sheetContext}
            menuZIndex={nestMenuZ}
            // Position under the root already says "reply".
            showRelationBadge={false}
            authorProfiles={postAuthorProfiles}
            className={
              row.connectedToPrevious ? 'post-card--chain-cont' : undefined
            }
            engagement={engagement}
            isReactionPending={isReactionPending}
            isSavePending={isSavePending}
            isSharePending={isSharePending}
            onToggleReaction={toggleReaction}
            onToggleSave={toggleSave}
            onAmplifyConfirmed={confirmAmplify}
            onReply={replyHandler}
            onExpandReply={expandReply}
            onQuote={quoteHandler}
            onRepost={repostHandler}
            onUndoRepost={undoRepostHandler}
            pollTallyFor={pollTallyFor}
            isPollVotePending={isPollVotePending}
            onPollVote={handlePollVote}
          />
        </div>
      </div>
    );
  }

  const showReplyControl = repliesResolved && sortedReplyRows.length > 0;
  const showQuoteControl = repliesResolved && Boolean(shareRow);

  useEffect(() => {
    const host = threadHostRef.current;
    if (!host) return;
    threadScrollRef.current =
      (host.closest('.os-app-screen-body') as HTMLElement | null) ?? null;
  }, [loadState, conversation.root?.postId]);

  useInfiniteScrollSentinel({
    scrollRootRef: threadScrollRef,
    sentinelRef: replyLoadMoreRef,
    enabled:
      hasMoreReplies && !loadingMore && !loadMoreError && loadState === 'ready',
    onIntersect: loadMore,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  useThreadReplyMemoryTrim({
    replies: conversation.replies,
    replyTree,
    replySort,
    scrollRootRef: threadScrollRef,
    hostRef: threadHostRef,
    busy: loadingMore || loadState !== 'ready',
    focusPending: Boolean(threadFocus.pendingPostId),
    paginatedRef,
    hasMoreRepliesRef,
    setHasMoreReplies,
    setReplies: (next) => {
      setConversation((current) =>
        current.replies === next ? current : { ...current, replies: next }
      );
    },
    setReplyTree,
  });

  const focusCitedReply = (bullet: { replyId: string; author: string }) => {
    setCiteNote(null);
    lastCiteRef.current = bullet;
    releaseSeatGuard();
    // Painted + folded — folded cites open the parent (same as Talked about).
    const focusableReplyIds = replyRows.flatMap((row) =>
      row.kind === 'post'
        ? [row.post.postId]
        : row.hidden.map((post) => post.postId)
    );
    if (
      !citeNeedsPaging({
        replyId: bullet.replyId,
        openedPostId: postId,
        paintedReplyIds: focusableReplyIds,
      })
    ) {
      threadFocus.requestFocus(
        {
          accountId: bullet.author,
          postId: bullet.replyId,
        },
        'underHeader',
        { force: true }
      );
      return;
    }
    setPendingReplyId(bullet.replyId);
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const result = await expandRepliesToTarget({
          replyId: bullet.replyId,
          loaded: conversation.replies,
          pageSize: THREAD_CITE_PAGE_SIZE,
          fetchPage: (cursor) =>
            client.query.threads.repliesByPath(rootPath, {
              limit: THREAD_CITE_PAGE_SIZE,
              ...cursor,
            }),
        });
        if (result.status === 'error') {
          setCiteNote('error');
          return;
        }
        if (result.status === 'unreachable' || result.status === 'missing') {
          const href = appendThreadFocusReply(
            postThreadPath({
              accountId: bullet.author,
              postId: bullet.replyId,
              groupId: conversation.root?.groupId ?? groupId,
            }),
            bullet.replyId
          );
          if (!openPostThread({ href, context: sheetContext })) {
            router.push(href);
          }
          return;
        }
        if (result.status === 'expanded') {
          hasMoreRepliesRef.current = result.hasMore;
          setHasMoreReplies(result.hasMore);
          setConversation((current) => {
            const seen = new Set(current.replies.map((post) => postKey(post)));
            const fresh = result.replies.filter(
              (post) => !seen.has(postKey(post))
            );
            return { ...current, replies: [...current.replies, ...fresh] };
          });
          setReplyTree((current) => {
            const seen = new Set(current.map((node) => postKey(node.post)));
            const fresh = result.replies.filter(
              (post) => !seen.has(postKey(post))
            );
            return [
              ...current,
              ...fresh.map((post) =>
                leafThreadNode(post, postContentPath(post))
              ),
            ];
          });
        }
        threadFocus.requestFocus(
          {
            accountId: bullet.author,
            postId: bullet.replyId,
          },
          'underHeader',
          { force: true }
        );
      } finally {
        setPendingReplyId((current) =>
          current === bullet.replyId ? null : current
        );
      }
    })();
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const next = navigator.onLine !== false;
      setOnline(next);
      if (next) {
        setSoftListAlert((current) =>
          current === emptyCopy.youreOffline ? null : current
        );
      }
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [setSoftListAlert]);

  const catchUpChip = showCatchUp ? (
    <ThreadCatchUpChip
      expanded={catchUp.open}
      pending={catchUp.open && catchUp.phase === 'loading'}
      onToggle={catchUp.toggle}
    />
  ) : null;

  const paintedSoftAlert =
    !online && loadState === 'ready' && conversation.root
      ? emptyCopy.youreOffline
      : softListAlert;

  const threadBody = (
    <div
      ref={threadHostRef}
      className={hideRootMedia ? 'feed-media-thread-embed' : GUILDS_PAGE_CLASS}
    >
      {paintedSoftAlert && loadState === 'ready' && conversation.root ? (
        <OsChromeListAlert
          message={paintedSoftAlert}
          onRetry={() => {
            setSoftListAlert(null);
            void refresh({ background: true });
          }}
        />
      ) : null}
      {catchUp.open ? (
        <ThreadCatchUpPanel
          phase={catchUp.phase}
          bullets={catchUp.bullets}
          profiles={{ ...postAuthorProfiles, ...catchUpProfiles }}
          replyCount={catchUp.replyCount}
          postOnly={catchUp.postOnly}
          onCollapse={() => {
            setCiteNote(null);
            setPendingReplyId(null);
            catchUp.collapse();
          }}
          citeNote={citeNote}
          pendingReplyId={pendingReplyId}
          onCiteRetry={() => {
            if (lastCiteRef.current) focusCitedReply(lastCiteRef.current);
          }}
          onCite={focusCitedReply}
        />
      ) : null}
      {loadState === 'missing' ? (
        <section className="guild-state-card">
          <p>{guildThreadMissingCopy()}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {loadState === 'error' ? (
        <section className="guild-state-card is-error">
          <p>{error ?? GUILD_THREAD_LOAD_ERROR}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {loadState === 'ready' && conversation.root ? (
        <section
          className={`guild-thread-column${rootContinued ? ' is-continued' : ''}`}
        >
          <div className="guild-thread-context">
            {hasAncestorRows ? (
              <div className="guild-thread-ancestors">
                {ancestorChain.map((ancestor, index) => (
                  <div
                    className={`guild-thread-ancestor post-thread-item post-thread-item--down${index > 0 ? ' post-thread-item--up' : ''}${
                      threadFocus.isHighlighted(ancestor)
                        ? ' post-thread-item--focus-reply'
                        : ''
                    }`}
                    key={postKey(ancestor)}
                    data-thread-focus-reply={ancestor.postId}
                    data-thread-focus-key={postKey(ancestor)}
                  >
                    <ThreadRail up={index > 0} down />
                    <ResolvedFeedPostCard
                      post={ancestor}
                      quotedPosts={quotedPosts}
                      postAuthorProfiles={postAuthorProfiles}
                      hrefForPost={hrefForPost}
                      videoSoundControl
                      sheetContext={sheetContext}
                      returnToPost
                      menuZIndex={nestMenuZ}
                      // Top of chain keeps its context line if truncated.
                      showRelationBadge={index === 0}
                      authorProfiles={postAuthorProfiles}
                      engagement={engagement}
                      isReactionPending={isReactionPending}
                      isSavePending={isSavePending}
                      isSharePending={isSharePending}
                      onToggleReaction={toggleReaction}
                      onToggleSave={toggleSave}
                      onAmplifyConfirmed={confirmAmplify}
                      onReply={replyHandler}
                      onExpandReply={expandReply}
                      onQuote={quoteHandler}
                      onRepost={repostHandler}
                      onUndoRepost={undoRepostHandler}
                      pollTallyFor={pollTallyFor}
                      isPollVotePending={isPollVotePending}
                      onPollVote={handlePollVote}
                    />
                  </div>
                ))}
              </div>
            ) : null}

            <div
              ref={openedPostRef}
              data-thread-opened-post={conversation.root.postId}
              data-thread-focus-reply={conversation.root.postId}
              data-thread-focus-key={postKey(conversation.root)}
              className={[
                'guild-thread-root',
                hasParent || rootContinued ? 'post-thread-item' : '',
                hasParent ? 'post-thread-item--up' : '',
                rootContinued ? 'post-thread-item--down' : '',
                threadFocus.isHighlighted(conversation.root)
                  ? 'post-thread-item--focus-reply'
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <ThreadRail up={hasAncestorRows} down={rootContinued} />
              <ResolvedFeedPostCard
                post={conversation.root}
                quotedPosts={quotedPosts}
                postAuthorProfiles={postAuthorProfiles}
                hrefForPost={hrefForPost}
                mediaFocused
                videoSoundControl
                hideMedia={hideRootMedia}
                menuZIndex={nestMenuZ}
                mediaUnmuted={mediaUnmuted}
                mediaResumeIndex={mediaResumeIndex}
                detailLayout
                showActorAttribution={!embedded}
                rootRevisionLabel={threadRootRevisionLabel(rootRevision)}
                // Parent drawn above with a chain line already says "reply".
                showRelationBadge={!hasParent}
                authorProfiles={postAuthorProfiles}
                sheetContext={sheetContext}
                showGuildAttribution={showGuildLine}
                guildName={guildDisplayName(guildName, groupId)}
                showChannel={showRoom}
                channelTitleById={channelTitleById}
                engagement={engagement}
                isReactionPending={isReactionPending}
                isSavePending={isSavePending}
                isSharePending={isSharePending}
                onToggleReaction={toggleReaction}
                onToggleSave={toggleSave}
                onAmplifyConfirmed={confirmAmplify}
                onReply={replyHandler}
                onExpandReply={expandReply}
                onQuote={quoteHandler}
                onRepost={repostHandler}
                onUndoRepost={undoRepostHandler}
                pollTallyFor={pollTallyFor}
                isPollVotePending={isPollVotePending}
                onPollVote={handlePollVote}
              />
            </div>
          </div>

          <Divider variant="detail" />

          {conversation.root ? (
            <div
              className={`thread-controls-row${rootContinued ? ' is-continued' : ''}`}
            >
              {rootContinued ? <ThreadRail through /> : null}
              <span
                className={threadControlPresenceClass(showReplyControl)}
                aria-hidden={showReplyControl ? undefined : true}
              >
                <ThreadRepliesSortButton
                  sort={replySort}
                  onChange={setReplySort}
                />
              </span>
              <span
                className={threadControlPresenceClass(showQuoteControl)}
                aria-hidden={showQuoteControl ? undefined : true}
              >
                <ThreadViewQuotesRow
                  href={
                    shareRow
                      ? threadShareRowHref(
                          postQuotesPath(conversation.root),
                          shareRow
                        )
                      : postQuotesPath(conversation.root)
                  }
                  label={shareRow?.label ?? 'View quotes'}
                  count={shareRow?.count ?? 0}
                  rollSignal={rootEngagement?.shareRoll ?? 0}
                  root={conversation.root}
                  rootEngagement={rootEngagement}
                />
              </span>
            </div>
          ) : null}

          <div className="guild-connected-stack" ref={replyStackRef}>
            {replyWindowed && replyTopSpacer > 0 ? (
              <div
                style={{ height: replyTopSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="top"
              />
            ) : null}
            {sortedReplyRows.length > 0 ? (
              replyListRows
            ) : replySkeletonRows > 0 ? (
              <div aria-busy="true">
                <PostRowSkeleton rows={replySkeletonRows} />
              </div>
            ) : shareRow ? null : (
              <ThreadDiscoverPeek
                author={author}
                excludePostId={postId}
                armed={repliesResolved && emptyTailReady}
                allowEmptyCollapse={landSettled}
                authorProfiles={postAuthorProfiles}
                menuZIndex={nestMenuZ}
                onReply={replyHandler}
                onExpandReply={expandReply}
                onQuote={quoteHandler}
                onRepost={repostHandler}
                onUndoRepost={undoRepostHandler}
                onAmplifyConfirmed={confirmAmplify}
              />
            )}
            {replyWindowed && replyBottomSpacer > 0 ? (
              <div
                style={{ height: replyBottomSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="bottom"
              />
            ) : null}

            <ThreadReplyLoadMoreFooter
              hasMore={hasMoreReplies}
              loadingMore={loadingMore}
              loadMoreError={loadMoreError}
              sentinelRef={replyLoadMoreRef}
              onRetry={loadMore}
            />
          </div>
        </section>
      ) : null}
    </div>
  );

  const threadChrome = (
    <>
      {modalTarget ? (
        <ComposerSheet
          key={`${postKey(modalTarget)}:${modalSeed.files
            .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
            .join('|')}`}
          open
          target={modalTarget}
          targetAuthorProfile={postAuthorProfiles[modalTarget.accountId]}
          mode={modalMode}
          onModeChange={setModalMode}
          initialText={modalSeed.text}
          initialFiles={modalSeed.files}
          pending={modalPending}
          error={modalError}
          {...(ownerZ != null
            ? { zIndex: postLayerOverlayZ(ownerZ).composer }
            : {})}
          onClose={(draft) => {
            if (modalPending) return;
            if (modalMode === 'reply' && draft) {
              const persistKey =
                threadDraftKey &&
                writeTarget &&
                postKey(modalTarget) === postKey(writeTarget)
                  ? threadDraftKey
                  : writeDockDraftKey('post', postKey(modalTarget));
              writeWriteDockDraft(
                persistKey,
                writeDockDraftFromComposer(draft)
              );
            }
            setModalTarget(null);
            setModalSeed({ text: '', files: [] });
            if (modalMode === 'reply' && draft?.text.trim()) {
              focusWriteDock();
            }
          }}
          onSubmit={(payload) => void submitFromModal(payload)}
        />
      ) : null}
    </>
  );

  if (embedded) {
    return (
      <>
        <ThreadCatchUpHeaderSlot>{catchUpChip}</ThreadCatchUpHeaderSlot>
        {threadBody}
        {threadChrome}
      </>
    );
  }

  return (
    <OsAppScreen
      title="Post"
      glassChrome
      compactChrome
      backFallbackHref={guildPath(groupId)}
      leading={<OsHeaderBack fallbackHref={guildPath(groupId)} />}
      actions={catchUpChip ?? undefined}
    >
      <OsRouteSettle
        ready={permalinkReady}
        skeleton={<PostThreadPageSkeleton />}
      >
        {threadBody}
      </OsRouteSettle>
      {threadChrome}
    </OsAppScreen>
  );
}
