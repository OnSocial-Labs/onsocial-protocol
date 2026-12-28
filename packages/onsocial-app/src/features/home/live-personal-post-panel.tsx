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
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import { Divider } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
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
import { GUILDS_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  clearWriteDockDraft,
  writeDockDraftFromComposer,
  writeDockExpandSeed,
  writeWriteDockDraft,
} from '@/lib/os-write-dock-draft';
import {
  ComposerSheet,
  type ComposerMode,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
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
import {
  submitPersonalPost,
  submitPersonalRepost,
  submitPersonalUnrepost,
} from '@/features/home/submit-personal-post';
import { ThreadFoldLink } from '@/features/home/thread-fold-button';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { isOpenThreadReplyParent } from '@/features/home/feed-reply-open';
import {
  dispatchPersonalQuoteConfirmed,
  subscribePersonalReplyConfirmed,
} from '@/features/scarces/drop-compose-host';
import {
  scarceEmbedsForOpenRoot,
  seedScarceEmbedsFromSsr,
} from '@/features/scarces/scarce-embed-ledger';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import {
  seedPostAuthorProfilesFromFeed,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { usePollVotes } from '@/hooks/use-poll-votes';
import { useThreadLandAppear } from '@/hooks/use-land-opened-post';
import { useThreadFocusReply } from '@/hooks/use-thread-focus-reply';
import {
  asAncestorChainState,
  hasQuotedPostCacheEntry,
  useAncestorChain,
  useQuotedPosts,
} from '@/hooks/use-quoted-posts';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';
import {
  isPersonalPostDeleted,
  subscribePersonalPostDeleted,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';
import { personalPostLatestOperationIsRemove } from '@/features/home/personal-post-tombstone';
import {
  directRepliesToTree,
  enrichPaintedReplyTree,
  graftVisibleReplies,
  mergePaintedDirectReplies,
  mergePaintedReplyTreeWithFirstPage,
  replyLoadMoreCursor,
  scheduleThreadIdle,
  shouldPaintDirectReplies,
  shouldReplacePaintedFirstPage,
  invalidateThreadOpenCaches,
  startThreadFirstPage,
  visibleReplyPaths,
} from '@/lib/thread-first-page';
import {
  armThreadReconcile,
  backgroundRefreshReplySeat,
  planThreadLoad,
  threadTailReplySkeletonRows,
  scheduleOpenedPostAboveWriteDock,
  threadControlPresenceClass,
  threadCoverReady,
} from '@/lib/thread-open';
import {
  feedRowSeedMatches,
  isFeedRowSeed,
  isSolidThreadRootSeed,
  paintedRootQueryKind,
  rowSeedRevision,
  shouldKeepFeedRowRoot,
  threadRootRevisionLabel,
  type ThreadRootRevision,
} from '@/lib/row-seed-root';
import {
  collectRelationTargetAccountIds,
  postNeedsQuoteSeat,
} from '@/lib/post-relation';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { fetchIndexedPost, fetchPersonalPost } from '@/lib/fetch-personal-post';
import {
  THREAD_REPLY_PAGE_SIZE,
  THREAD_REPLY_TREE_DEPTH,
  THREAD_REPLY_TREE_MAX_NODES,
  type PersonalPostPageData,
} from '@/lib/load-personal-post-page';
import {
  captureThreadSessionGeneration,
  readThreadSession,
  writeThreadSession,
} from '@/lib/thread-session-cache';
import { threadWindowSizeCache } from '@/lib/thread-window-heights';
import { APP_HOME_PATH } from '@/lib/app-routes';
import {
  catchUpThreadRef,
  catchUpThreadRefReady,
  foldedCiteFocusHref,
  parentPostRefFromReply,
} from '@/lib/discover-moving';
import {
  appendThreadFocusReply,
  personalPostContentPath,
  personalPostQuotesPath,
  postThreadPath,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';
import {
  resolveThreadShareRow,
  resolveThreadShareTotals,
  threadShareRowHref,
} from '@/lib/thread-share-row';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { SHEET_Z, postLayerOverlayZ } from '@/lib/sheet-z';
import {
  sortThreadReplyRows,
  type ThreadReplySort,
} from '@/lib/thread-reply-sort';
import {
  buildReplyRows,
  foldedReplyForFocus,
  leafThreadNode,
  threadReplyRowKey,
  threadRootContinued,
  withoutIndexedPosts,
} from '@/lib/thread-display';
import {
  feedOriginSeedLocalReplies,
  graftConfirmedReply,
  indexedPostsVisibleInThread,
  paintedReplyPosts,
  patchThreadCachesAfterConfirmedReply,
  threadHasConfirmedReply,
  withConfirmedLocalReplyRows,
  withConfirmedLocalsInThreadPage,
} from '@/lib/thread-confirmed-reply';
import { threadReplyRowEstimatePx } from '@/features/home/feed-block-estimate';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { useThreadReplyMemoryTrim } from '@/features/home/use-thread-reply-memory-trim';
import { THREAD_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { resolveThreadFoldLabel } from '@/lib/thread-fold-label';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { playPostFocusVideo } from '@/hooks/use-post-list-video';
import { readPostMediaUnmuteIndex } from '@/lib/post-media';

type LoadState = 'loading' | 'ready' | 'missing' | 'error';

const REPLY_PAGE_SIZE = THREAD_REPLY_PAGE_SIZE;
const REPLY_TREE_DEPTH = THREAD_REPLY_TREE_DEPTH;
const REPLY_TREE_MAX_NODES = THREAD_REPLY_TREE_MAX_NODES;
const RECONCILE_DELAYS_MS = [2_000, 5_000];

interface LivePersonalPostPanelProps {
  author: string;
  postId: string;
  initial?: PersonalPostPageData | null;
  /**
   * Media-face thread drawer — no OsAppScreen jacket. Same replies
   * and write dock as `/@account/posts/:id`.
   */
  embedded?: boolean;
  /** Hide root photo / video — the enlarge film already shows it. */
  hideRootMedia?: boolean;
  /**
   * Under-header pin. Off for media-band / hug embeds — those have no
   * `.os-app-screen-body` seat (land there scrolled the wrong surface).
   */
  landSeat?: boolean;
  /** False while the drawer is closing or no longer the screen in front. */
  replyDockEnabled?: boolean;
  /** Covered trail sheet — freeze land/scroll for identity back. */
  parked?: boolean;
  /** Sheet appear waits until the opened post is on screen. */
  onThreadPainted?: () => void;
}

interface PersonalConversation {
  root: PostRow | null;
  replies: PostRow[];
  quotes: PostRow[];
}

export function LivePersonalPostPanel({
  author,
  postId,
  initial = null,
  embedded = false,
  hideRootMedia = false,
  landSeat = true,
  replyDockEnabled = true,
  parked = false,
  onThreadPainted,
}: LivePersonalPostPanelProps) {
  seedScarceEmbedsFromSsr(initial?.scarceEmbeds);
  if (initial?.root) seedPostAuthorProfilesFromFeed([initial.root]);
  const { accountId, isConnected, connect } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const { safeMode } = useViewerSafeMode();
  const router = useRouter();
  const searchParams = useSearchParams();
  const ownerZ = usePostLayerOwnerZ();
  const mediaUnmuted = searchParams.get('media') === 'unmute';
  const mediaResumeIndex = readPostMediaUnmuteIndex(searchParams);
  const rootPath = personalPostContentPath(author, postId);
  /*
   * Stale-while-revalidate seed: a thread opened earlier this session paints
   * its replies instantly from the session cache while `refresh` revalidates
   * in the background. Full SSR data (direct page load) is fresher and wins;
   * the tapped feed row always stays the root — it is what the user saw.
   */
  const [sessionSeed] = useState(() => {
    const cached =
      initial && initial.replyTree.length > 0
        ? null
        : readThreadSession(rootPath);
    if (!cached) return { data: initial, fromCache: false };
    return {
      fromCache: true,
      data: {
        root: initial?.root ?? cached.root,
        replies: cached.replies,
        quotes: cached.quotes,
        replyTree: cached.replyTree,
        hasMoreReplies: cached.hasMoreReplies,
        engagement: { ...cached.engagement, ...(initial?.engagement ?? {}) },
        scarceEmbeds: initial?.scarceEmbeds ?? {},
      } satisfies PersonalPostPageData,
    };
  });
  const seeded = sessionSeed.data;
  const [loadState, setLoadState] = useState<LoadState>(() =>
    seeded ? 'ready' : 'loading'
  );
  const [rootRevision, setRootRevision] = useState<ThreadRootRevision | null>(
    null
  );
  const [conversation, setConversation] = useState<PersonalConversation>(() =>
    seeded
      ? {
          root: seeded.root,
          replies: seeded.replies,
          quotes: seeded.quotes,
        }
      : { root: null, replies: [], quotes: [] }
  );
  const [replyTree, setReplyTree] = useState<ThreadNode[]>(
    () => seeded?.replyTree ?? []
  );
  /**
   * First reply page ready. SSR / session already catch it via
   * `directRepliesResolved` — paint OP + directs together; no soft-fill join.
   */
  const [repliesResolved, setRepliesResolved] = useState(
    () =>
      sessionSeed.fromCache ||
      Boolean(
        sessionSeed.data?.directRepliesResolved ?? seeded?.directRepliesResolved
      )
  );
  /**
   * Empty-tail gate for More from. Appear does not wait — but peek must not
   * mount until share counts are known, or View quotes arriving unmounts it
   * and the tail jumps.
   */
  const [shareTailReady, setShareTailReady] = useState(
    () => sessionSeed.fromCache
  );
  const firstPagePaintedRef = useRef(sessionSeed.fromCache);
  const hasMoreRepliesRef = useRef(Boolean(seeded?.hasMoreReplies));
  const [localReplies, setLocalReplies] = useState<PostRow[]>(() =>
    feedOriginSeedLocalReplies(seeded)
  );
  const localRepliesRef = useRef(localReplies);
  localRepliesRef.current = localReplies;
  const [localQuotes, setLocalQuotes] = useState<PostRow[]>([]);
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
  const [hasMoreReplies, setHasMoreReplies] = useState(
    () => seeded?.hasMoreReplies ?? false
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Soft-refresh / offline whisper — never blanks a painted thread. */
  const [softListAlert, setSoftListAlert] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const paginatedRef = useRef(false);
  const loadMoreInFlightRef = useRef(false);
  const refreshRequestIdRef = useRef(0);
  const reconcileTimersRef = useRef<number[]>([]);
  const openedPostRef = useRef<HTMLDivElement>(null);
  const deletedAncestorRef = useRef<HTMLDivElement>(null);
  const threadHostRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLElement | null>(null);
  const replyLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const revealReplyRowRef = useRef<(key: string) => boolean>(() => false);
  const resolveFocusRowKeyRef = useRef<(postId: string) => string | null>(
    () => null
  );
  const resolveFoldedFocusPostRef = useRef<(postId: string) => PostRow | null>(
    () => null
  );
  const openFoldedFocusRef = useRef<(post: PostRow) => boolean>(() => false);
  const { openPostThread } = usePostThreadLayer();

  // Solid feed seeds skip a blanking reload. Thin Talked about shells must
  // soft-fill first — do not mark them painted until the root is solid.
  const paintedKeyRef = useRef<string | null>(
    seeded && isSolidThreadRootSeed(seeded.root) ? rootPath : null
  );
  /** Latest open seed. A feed row omits `directRepliesResolved`; SSR sets it. */
  const rowSeedRef = useRef(initial);
  rowSeedRef.current = initial;
  const paintedRootRef = useRef(conversation.root);
  paintedRootRef.current = conversation.root;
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
  const [deleteEpoch, setDeleteEpoch] = useState(0);
  /** Cold permalink: `postsCurrent` miss proven by latest `operation === "remove"`. */
  const [coldDeletedRoot, setColdDeletedRoot] = useState(false);
  const replyRows = useMemo(() => {
    const rows = buildReplyRows(replyTree, conversation.root?.accountId);
    // Index against painted rows only — nested locals stay until the fold
    // model would show them (it does not for third-party mid-thread children).
    return withConfirmedLocalReplyRows(
      rows,
      localReplies,
      paintedReplyPosts(rows),
      rootPath
    ).filter((row) => row.kind !== 'post' || !isPersonalPostDeleted(row.post));
  }, [replyTree, conversation.root, localReplies, rootPath, deleteEpoch]);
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
  const parentPath = conversation.root?.parentPath;
  const {
    ancestors: ancestorChain,
    ready: ancestorsReady,
    missingAncestor,
  } = asAncestorChainState(useAncestorChain(parentPath));
  const hasParent = Boolean(parentPath);
  const showMissingAncestor = hasParent && ancestorsReady && missingAncestor;
  const hasAncestorRows = ancestorChain.length > 0 || showMissingAncestor;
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
  const quoteSettled = useCallback(
    (post: PostRow) => {
      const path = post.refPath?.trim();
      if (!path || !postNeedsQuoteSeat(post)) return true;
      return Boolean(quotedPosts[path]) || hasQuotedPostCacheEntry(path);
    },
    [quotedPosts]
  );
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
    initial: seeded?.engagement ?? null,
    retainPosts: retainEngagementPosts,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });
  const engagementLatestRef = useRef(engagement);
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

  // Indexer quote total — share row uses counts; the quotes page loads on open.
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
  // Share row uses engagement counts (quotes list loads on View quotes).
  // Wait for root engagement so More from cannot unmount when counts arrive.
  const rootEngagementKey = conversation.root
    ? postKey(conversation.root)
    : null;
  const emptyTailReady =
    shareTailReady &&
    (rootEngagementKey == null ||
      Boolean(
        seeded?.engagement?.[rootEngagementKey] || engagement[rootEngagementKey]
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
  const pinDeletedAncestor = showMissingAncestor && landSeat && !replyFocusLand;
  const { landSettled, releaseSeatGuard } = useThreadLandAppear({
    openedPostRef: pinDeletedAncestor ? deletedAncestorRef : openedPostRef,
    postId: conversation.root?.postId,
    hasParent,
    ancestorsReady,
    loadReady:
      loadState === 'ready' || loadState === 'missing' || loadState === 'error',
    hasRoot: rootReadyForPaint,
    // Stable pin — ancestor soft-fill must not re-trigger land.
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
   * Reply windowing (same core as the feed list): past the row threshold,
   * far rows collapse into spacers so a long thread stops mounting every
   * reply card forever. The scroll root is detected from the stack element
   * (app screen body full-page, sheet body in the drawer). While a deep-link
   * focus target is pending, its row is pinned mounted so the focus retry
   * loop can find it even before it would scroll into the window.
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
  // Feed-origin seeds: invalidate a first-page fetch that raced without them.
  useEffect(() => {
    const seeds = feedOriginSeedLocalReplies(seeded);
    for (const reply of seeds) {
      patchThreadCachesAfterConfirmedReply({
        rootPath,
        reply,
        kind: 'personal',
      });
    }
  }, [rootPath, seeded]);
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
    const href = foldedCiteFocusHref(post, postId);
    const parent = parentPostRefFromReply(post);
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
    if (openPostThread({ href, root })) return true;
    router.push(href);
    return true;
  };

  const refresh = useCallback(
    async (options: { background?: boolean } = {}) => {
      const requestId = ++refreshRequestIdRef.current;
      const sessionGeneration = captureThreadSessionGeneration(rootPath);
      if (!options.background) {
        setLoadState('loading');
        setError(null);
        setColdDeletedRoot(false);
      }
      let replyPageFailed = false;

      const settleBackgroundReplySeat = (rootThrew: boolean) => {
        const seat = backgroundRefreshReplySeat({
          replyPageFailed,
          rootThrew,
        });
        setRepliesResolved(seat.repliesResolved);
        setShareTailReady(seat.shareTailReady);
        if (seat.whisper) {
          setSoftListAlert(
            emptyCopyWhenOffline(emptyCopy.someResultsDidntLoad)
          );
        }
      };

      try {
        const client = createReadOnlyOnSocialClient();
        const paintDirect = shouldPaintDirectReplies({
          fromCache: sessionSeed.fromCache,
          paginated: paginatedRef.current,
          directRepliesResolved: sessionSeed.data?.directRepliesResolved,
        });
        const firstPagePromise = paintDirect
          ? startThreadFirstPage(rootPath)
          : null;
        // First reply page runs with the root fetch; cover waits for both so
        // OP + directs paint together. Graft / tree enrich stay on idle.
        const rootPromise = fetchPersonalPost({ author, postId });

        if (firstPagePromise) {
          try {
            const first = await firstPagePromise;
            if (refreshRequestIdRef.current !== requestId) return;
            if (!paginatedRef.current) {
              const pageTree = directRepliesToTree(first.replies);
              // Keep seed replies (Talked about focus) across first-page merge.
              const merged = withConfirmedLocalsInThreadPage(
                {
                  replies: first.replies,
                  replyTree: pageTree,
                },
                localRepliesRef.current,
                rootPath
              );
              const replaceFirst = shouldReplacePaintedFirstPage({
                background: Boolean(options.background),
                firstPagePainted: firstPagePaintedRef.current,
              });
              if (replaceFirst) {
                setConversation((current) => ({
                  ...current,
                  replies: merged.replies,
                }));
                setReplyTree(merged.replyTree);
              } else {
                // Soft reconcile after Send — fold new directs in; never wipe
                // painted nested / load-more rows (appear/disappear flicker).
                setConversation((current) => ({
                  ...current,
                  replies: mergePaintedDirectReplies(
                    current.replies,
                    merged.replies
                  ),
                }));
                setReplyTree((current) =>
                  mergePaintedReplyTreeWithFirstPage(current, merged.replyTree)
                );
              }
              setHasMoreReplies(first.hasMore);
              hasMoreRepliesRef.current = first.hasMore;
              firstPagePaintedRef.current = true;
              setRepliesResolved(true);
              // Nested lines soft-fill after first paint — don't block cover.
              // Skip on soft reconcile: tree walk enrich covers children.
              if (replaceFirst) {
                const visiblePaths = visibleReplyPaths(merged.replies);
                if (visiblePaths.length > 0) {
                  void client.query.threads
                    .visibleReplies(visiblePaths)
                    .then((children) => {
                      if (refreshRequestIdRef.current !== requestId) return;
                      if (paginatedRef.current) return;
                      setReplyTree((current) =>
                        graftVisibleReplies(current, children)
                      );
                    })
                    .catch(() => {
                      // Tree walk below still fills the line.
                    });
                }
              }
              const seedRoot = seeded?.root ?? null;
              if (seedRoot) {
                writeThreadSession(
                  rootPath,
                  withConfirmedLocalsInThreadPage(
                    {
                      root: seedRoot,
                      replies: first.replies,
                      quotes: seeded?.quotes ?? [],
                      replyTree: pageTree,
                      hasMoreReplies: first.hasMore,
                      engagement: engagementLatestRef.current,
                      scarceEmbeds: scarceEmbedsForOpenRoot(seedRoot),
                    },
                    localRepliesRef.current,
                    rootPath
                  ),
                  sessionGeneration
                );
              }
            }
          } catch {
            // A loaded root still enriches below. A background miss settles.
            replyPageFailed = true;
          }
        }

        let root: PostRow | null;
        try {
          root = await rootPromise;
        } catch (cause) {
          throw cause;
        }
        if (refreshRequestIdRef.current !== requestId) return;

        const seedMatches = feedRowSeedMatches(rowSeedRef.current, {
          author,
          postId,
        });
        const seedRoot = rowSeedRef.current?.root ?? null;
        const keepRow = shouldKeepFeedRowRoot({
          background: Boolean(options.background),
          seedMatches,
          seedRoot,
          paintedRoot: paintedRootRef.current,
        });

        if (!root && !options.background) {
          const indexed = await fetchIndexedPost({ author, postId });
          if (indexed?.groupId) {
            const href = postThreadPath(indexed);
            const reply = searchParams.get(THREAD_FOCUS_REPLY_QUERY);
            router.replace(reply ? appendThreadFocusReply(href, reply) : href);
            return;
          }
        }
        let provenDeletedRoot = false;
        if (!root && !options.background) {
          provenDeletedRoot = await personalPostLatestOperationIsRemove({
            author,
            postId,
          });
          if (refreshRequestIdRef.current !== requestId) return;
        }
        // Soft refresh must not blank a painted thread on a null miss.
        // A solid feed-row open keeps that row and only notes a tombstone.
        // Thin Talked about shells soft-fill the fetched root (keepRow false).
        // A guild row in this pane is not a personal miss — read it with
        // the group query, and leave the label alone if that read throws.
        const revisionRead = async (): Promise<PostRow | null | undefined> => {
          if (!seedRoot || paintedRootQueryKind(seedRoot) === 'personal') {
            return root;
          }
          const groupId = seedRoot.groupId?.trim();
          if (!groupId) return undefined;
          try {
            return await client.query.groups.post({
              author: seedRoot.accountId,
              groupId,
              postId: seedRoot.postId,
            });
          } catch {
            return undefined;
          }
        };
        if (options.background && !root) {
          if (keepRow && seedRoot) {
            const read = await revisionRead();
            if (refreshRequestIdRef.current !== requestId) return;
            if (read !== undefined) {
              setRootRevision(
                rowSeedRevision(
                  isSolidThreadRootSeed(paintedRootRef.current)
                    ? paintedRootRef.current!
                    : seedRoot,
                  read
                )
              );
            }
          }
          settleBackgroundReplySeat(false);
          return;
        }

        if (keepRow && seedRoot) {
          const read = await revisionRead();
          if (refreshRequestIdRef.current !== requestId) return;
          if (read !== undefined) {
            setRootRevision(
              rowSeedRevision(
                isSolidThreadRootSeed(paintedRootRef.current)
                  ? paintedRootRef.current!
                  : seedRoot,
                read
              )
            );
          }
        } else {
          setRootRevision(null);
          setConversation((current) => ({
            ...current,
            root,
          }));
        }
        setRepliesResolved(true);
        if (!options.background) {
          setColdDeletedRoot(Boolean(!root && provenDeletedRoot));
          setLoadState(root ? 'ready' : 'missing');
        }
        setSoftListAlert(null);
        // Share / More from can settle from engagement alone — do not wait
        // on the idle tree walk or a quotes page fetch.
        setShareTailReady(true);

        const enrichTree = () => {
          if (refreshRequestIdRef.current !== requestId) return;
          void client.query.threads
            .treeByPath(rootPath, {
              depth: REPLY_TREE_DEPTH,
              includeQuotes: false,
              replyLimit: REPLY_PAGE_SIZE,
              maxNodes: REPLY_TREE_MAX_NODES,
            })
            .then((treeResult) => {
              if (refreshRequestIdRef.current !== requestId) return;
              const fetchedTree = treeResult.replies;
              setLocalReplies((current) =>
                withoutIndexedPosts(
                  current,
                  indexedPostsVisibleInThread(
                    fetchedTree,
                    root?.accountId ?? conversation.root?.accountId
                  )
                )
              );
              if (options.background && paginatedRef.current) return;
              const keepFirstPage =
                firstPagePaintedRef.current && !paginatedRef.current;
              setConversation((current) => ({
                root: current.root ?? root,
                replies: keepFirstPage
                  ? current.replies
                  : fetchedTree.map((node) => node.post),
                quotes: current.quotes,
              }));
              const sessionQuotes = seeded?.quotes ?? [];
              if (keepFirstPage) {
                setReplyTree((current) => {
                  const next = enrichPaintedReplyTree(current, fetchedTree);
                  if (root) {
                    writeThreadSession(
                      rootPath,
                      withConfirmedLocalsInThreadPage(
                        {
                          root,
                          replies: next.map((node) => node.post),
                          quotes: sessionQuotes,
                          replyTree: next,
                          hasMoreReplies: hasMoreRepliesRef.current,
                          engagement: engagementLatestRef.current,
                          scarceEmbeds: scarceEmbedsForOpenRoot(root),
                        },
                        localRepliesRef.current,
                        rootPath
                      ),
                      sessionGeneration
                    );
                  }
                  return next;
                });
              } else {
                setReplyTree(fetchedTree);
                const more = fetchedTree.length >= REPLY_PAGE_SIZE;
                setHasMoreReplies(more);
                hasMoreRepliesRef.current = more;
                if (root) {
                  writeThreadSession(
                    rootPath,
                    withConfirmedLocalsInThreadPage(
                      {
                        root,
                        replies: fetchedTree.map((node) => node.post),
                        quotes: sessionQuotes,
                        replyTree: fetchedTree,
                        hasMoreReplies: more,
                        engagement: engagementLatestRef.current,
                        scarceEmbeds: scarceEmbedsForOpenRoot(root),
                      },
                      localRepliesRef.current,
                      rootPath
                    ),
                    sessionGeneration
                  );
                }
              }
            })
            .catch(() => {
              // First page / graft already on screen.
            });
        };
        scheduleThreadIdle(enrichTree);
      } catch (cause) {
        if (refreshRequestIdRef.current !== requestId) return;
        if (options.background) {
          // Keep the painted thread; whisper offline / soft fail.
          settleBackgroundReplySeat(true);
          return;
        }
        setRepliesResolved(true);
        setShareTailReady(true);
        setLoadState('error');
        setError(
          emptyCopyWhenOffline(
            cause instanceof Error && cause.message.trim()
              ? cause.message
              : emptyCopy.couldntLoadPost
          )
        );
      }
    },
    [
      author,
      postId,
      rootPath,
      router,
      searchParams,
      seeded,
      sessionSeed.data?.directRepliesResolved,
      sessionSeed.fromCache,
    ]
  );

  useEffect(() => {
    setRootRevision(null);
    setSoftListAlert(null);
    setColdDeletedRoot(false);
  }, [rootPath]);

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
  }, []);

  useEffect(() => {
    let cancelled = false;
    const key = rootPath;
    // One load per setup. A second effect pass must not blank a painted card.
    // The read is public, so it does not wait for the wallet.
    queueMicrotask(() => {
      if (cancelled) return;
      const plan = planThreadLoad(paintedKeyRef.current, key);
      paintedKeyRef.current = plan.paintedKey;
      void refresh({ background: plan.background });
    });
    return () => {
      cancelled = true;
    };
  }, [refresh, rootPath]);

  useEffect(() => {
    const timers = reconcileTimersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (embedded || hideRootMedia || !mediaUnmuted) return;
    playPostFocusVideo(mediaResumeIndex);
  }, [
    embedded,
    hideRootMedia,
    mediaUnmuted,
    mediaResumeIndex,
    conversation.root?.postId,
  ]);

  const scheduleReconcile = useCallback(() => {
    armThreadReconcile(reconcileTimersRef.current, RECONCILE_DELAYS_MS, () => {
      void refresh({ background: true });
    });
  }, [refresh]);

  const loadMoreReplies = useCallback(() => {
    if (loadMoreInFlightRef.current) return;
    loadMoreInFlightRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const cursor = replyLoadMoreCursor(conversation.replies);
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const page = await client.query.threads.repliesByPath(rootPath, {
          limit: REPLY_PAGE_SIZE,
          ...cursor,
        });
        paginatedRef.current = true;
        // Keyset is primary; client dedupe stays belt-and-suspenders.
        setConversation((current) => {
          const seen = new Set(current.replies.map(postKey));
          const fresh = page.filter((post) => {
            const key = postKey(post);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return { ...current, replies: [...current.replies, ...fresh] };
        });
        setReplyTree((current) => {
          const seen = new Set(current.map((node) => postKey(node.post)));
          const fresh = page.filter((post) => {
            const key = postKey(post);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return [
            ...current,
            ...fresh.map((post) =>
              leafThreadNode(
                post,
                personalPostContentPath(post.accountId, post.postId)
              )
            ),
          ];
        });
        setHasMoreReplies(page.length >= REPLY_PAGE_SIZE);
      } catch {
        setLoadMoreError('Could not load more replies.');
      } finally {
        loadMoreInFlightRef.current = false;
        setLoadingMore(false);
      }
    })();
  }, [conversation.replies, rootPath]);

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
    onIntersect: () => {
      loadMoreReplies();
    },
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

  const canPostInThread = Boolean(isConnected && accountId);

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
    // Skip focus when dock + subscribe confirm the same reply twice.
    if (inserted) {
      threadFocus.requestFocus(optimisticPost, 'compose');
    }
    patchThreadCachesAfterConfirmedReply({
      rootPath,
      reply: optimisticPost,
      kind: 'personal',
    });
    scheduleReconcile();
  };
  const insertConfirmedReplyRef = useRef(insertConfirmedReply);
  insertConfirmedReplyRef.current = insertConfirmedReply;

  // Feed confirm while this place already covers the feed — insert here.
  useEffect(() => {
    const root = conversation.root;
    if (!root) return;
    return subscribePersonalReplyConfirmed(({ parent, reply }) => {
      if (!isOpenThreadReplyParent(root, parent)) return;
      insertConfirmedReplyRef.current(reply);
    });
  }, [conversation.root]);

  useEffect(() => {
    const bump = () => setDeleteEpoch((value) => value + 1);
    const stopDeleted = subscribePersonalPostDeleted(bump);
    const stopFailed = subscribePersonalPostDeleteFailed(bump);
    return () => {
      stopDeleted();
      stopFailed();
    };
  }, []);

  const insertConfirmedRootChild = (
    mode: ComposerMode,
    optimisticPost: PostRow
  ) => {
    if (mode === 'quote') {
      setLocalQuotes((current) => [...current, optimisticPost]);
      invalidateThreadOpenCaches(rootPath);
      scheduleReconcile();
      return;
    }
    insertConfirmedReply(optimisticPost);
  };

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
    if (!target || modalPending || (!text && !files.length)) return;

    if (!isConnected || !accountId) {
      await connect();
      return;
    }

    setModalError(null);
    setModalPending(true);
    try {
      const { client } = await getClient();
      const result = await submitPersonalPost({
        client,
        accountId,
        mode: modalMode,
        target,
        payload,
        trackTransaction,
      });
      if (result.confirmed && result.optimisticPost) {
        if (modalMode === 'quote') {
          insertConfirmedRootChild('quote', result.optimisticPost);
          dispatchPersonalQuoteConfirmed(target);
        } else {
          insertConfirmedReply(result.optimisticPost);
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
  const root = conversation.root;
  const threadDraftKey = root
    ? writeDockDraftKey('post', postKey(root))
    : undefined;
  const threadWriteRef = useRef({
    threadDraftKey,
    focusWriteDock,
    openComposerModal,
    accountId,
    getClient,
    trackTransaction,
    withSharePending,
    confirmRepost,
    confirmUnrepost,
    scheduleReconcile,
  });
  useLayoutEffect(() => {
    threadWriteRef.current = {
      threadDraftKey,
      focusWriteDock,
      openComposerModal,
      accountId,
      getClient,
      trackTransaction,
      withSharePending,
      confirmRepost,
      confirmUnrepost,
      scheduleReconcile,
    };
  }, [
    accountId,
    confirmRepost,
    confirmUnrepost,
    focusWriteDock,
    getClient,
    openComposerModal,
    scheduleReconcile,
    threadDraftKey,
    trackTransaction,
    withSharePending,
  ]);
  const replyHandler = useCallback((post: PostRow) => {
    const write = threadWriteRef.current;
    setDockTarget(post);
    write.focusWriteDock();
    // One shared dock land — same helper as compose confirm.
    scheduleOpenedPostAboveWriteDock(post.postId);
  }, []);
  const quoteHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const write = threadWriteRef.current;
      setModalSeed({ text: '', files: [] });
      write.openComposerModal('quote')(post);
    };
  }, [canPostInThread]);
  const expandReply = useCallback((post: PostRow, payload: WriteDockSubmit) => {
    const write = threadWriteRef.current;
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
            // Reposts are not quote-tab rows; wait for indexer reconcile.
            write.scheduleReconcile();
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

  const hrefForPost = (target: PostRow) => postThreadPath(target);

  const writeTarget = coldDeletedRoot ? null : (dockTarget ?? root);
  const nestedDockReply = Boolean(
    root && writeTarget && postKey(writeTarget) !== postKey(root)
  );
  const writeName = writeTarget
    ? writeDockReplySpokenName(
        writeTarget.accountId,
        postAuthorProfiles[writeTarget.accountId]?.displayName
      )
    : '';
  const nestMenuZ = embedded ? SHEET_Z.confirm : undefined;
  const writePreview =
    nestedDockReply && writeTarget
      ? writeDockReplyPreview(writeTarget.value, 96, safeMode)
      : '';
  const writeAbove =
    nestedDockReply && writeName ? (
      <OsWriteDockReplyChip
        label={writeName}
        preview={writePreview || null}
        onCancel={() => setDockTarget(null)}
      />
    ) : null;
  useReplyWriteDock({
    target: writeTarget,
    enabled: Boolean(root) && replyDockEnabled,
    disabled: Boolean(modalTarget),
    placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
    above: writeAbove,
    onClearReply: nestedDockReply ? () => setDockTarget(null) : undefined,
    revision: writeTarget ? postKey(writeTarget) : '',
    draftKey: threadDraftKey,
    onExpand: writeTarget
      ? (payload) => expandReply(writeTarget, payload)
      : undefined,
    onConfirmed: (reply) => {
      insertConfirmedReply(reply);
      setDockTarget(null);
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
          <ThreadFoldLink href={postThreadPath(target)} root={target}>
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
            quoteSettled={quoteSettled}
            postAuthorProfiles={postAuthorProfiles}
            hrefForPost={hrefForPost}
            videoSoundControl
            menuZIndex={nestMenuZ}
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
          // Full-thread Catch me up can cite a reply outside this sheet —
          // open that reply (same as a deep link).
          const href = appendThreadFocusReply(
            postThreadPath({
              accountId: bullet.author,
              postId: bullet.replyId,
              groupId: conversation.root?.groupId,
            }),
            bullet.replyId
          );
          if (!openPostThread({ href })) router.push(href);
          return;
        }
        if (result.status === 'expanded') {
          paginatedRef.current = true;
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
                leafThreadNode(
                  post,
                  personalPostContentPath(post.accountId, post.postId)
                )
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

  const showReplyControl = repliesResolved && sortedReplyRows.length > 0;
  const showQuoteControl = repliesResolved && Boolean(shareRow);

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

  const thread = (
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
      {loadState === 'missing' && !coldDeletedRoot ? (
        <section className="guild-state-card">
          <p>{emptyCopyWhenOffline(emptyCopy.postNotFound)}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {loadState === 'error' ? (
        <section className="guild-state-card is-error">
          <p>{emptyCopyWhenOffline(error ?? emptyCopy.couldntLoadPost)}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {(loadState === 'ready' && conversation.root) ||
      (loadState === 'missing' && coldDeletedRoot) ? (
        <section
          className={`guild-thread-column${rootContinued ? ' is-continued' : ''}`}
        >
          <div className="guild-thread-context">
            {hasAncestorRows ? (
              <div className="guild-thread-ancestors">
                {showMissingAncestor ? (
                  <div
                    ref={deletedAncestorRef}
                    className="guild-thread-ancestor post-thread-item post-thread-item--down"
                    data-thread-deleted-ancestor=""
                  >
                    <ThreadRail down />
                    <DeletedPostPlaceholder />
                  </div>
                ) : null}
                {ancestorChain.map((ancestor, index) => (
                  <div
                    className={`guild-thread-ancestor post-thread-item post-thread-item--down${index > 0 || showMissingAncestor ? ' post-thread-item--up' : ''}`}
                    key={postKey(ancestor)}
                    data-thread-focus-reply={ancestor.postId}
                    data-thread-focus-key={postKey(ancestor)}
                  >
                    <ThreadRail up={index > 0 || showMissingAncestor} down />
                    <ResolvedFeedPostCard
                      post={ancestor}
                      quotedPosts={quotedPosts}
                      quoteSettled={quoteSettled}
                      postAuthorProfiles={postAuthorProfiles}
                      hrefForPost={hrefForPost}
                      videoSoundControl
                      returnToPost
                      menuZIndex={nestMenuZ}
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
              data-thread-opened-post={conversation.root?.postId ?? postId}
              data-thread-focus-reply={conversation.root?.postId ?? postId}
              data-thread-focus-key={
                conversation.root
                  ? postKey(conversation.root)
                  : `${author}:${postId}`
              }
              className={[
                'guild-thread-root',
                hasParent || rootContinued ? 'post-thread-item' : '',
                hasParent ? 'post-thread-item--up' : '',
                rootContinued ? 'post-thread-item--down' : '',
                conversation.root &&
                threadFocus.isHighlighted(conversation.root)
                  ? 'post-thread-item--focus-reply'
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <ThreadRail up={hasAncestorRows} down={rootContinued} />
              {!conversation.root ||
              isPersonalPostDeleted(conversation.root) ? (
                <DeletedPostPlaceholder />
              ) : (
                <ResolvedFeedPostCard
                  post={conversation.root}
                  quotedPosts={quotedPosts}
                  quoteSettled={quoteSettled}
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
                  showRelationBadge={!hasParent}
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
              )}
            </div>
          </div>

          <Divider variant="detail" />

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
                        personalPostQuotesPath(author, postId),
                        shareRow
                      )
                    : personalPostQuotesPath(author, postId)
                }
                label={shareRow?.label ?? 'View quotes'}
                count={shareRow?.count ?? 0}
                rollSignal={rootEngagement?.shareRoll ?? 0}
                root={conversation.root}
                rootEngagement={rootEngagement}
              />
            </span>
          </div>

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
              // One More from seat from the first empty paint. The card
              // replaces the row inside it.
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
              onRetry={() => {
                setLoadMoreError(null);
                void loadMoreReplies();
              }}
            />
          </div>
        </section>
      ) : null}
    </div>
  );

  const composer = modalTarget ? (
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
      zIndex={
        ownerZ != null
          ? postLayerOverlayZ(ownerZ).composer
          : embedded
            ? SHEET_Z.confirm
            : undefined
      }
      onClose={(draft) => {
        if (modalPending) return;
        if (modalMode === 'reply' && draft) {
          const persistKey =
            threadDraftKey &&
            writeTarget &&
            postKey(modalTarget) === postKey(writeTarget)
              ? threadDraftKey
              : writeDockDraftKey('post', postKey(modalTarget));
          writeWriteDockDraft(persistKey, writeDockDraftFromComposer(draft));
        }
        setModalTarget(null);
        setModalSeed({ text: '', files: [] });
        if (modalMode === 'reply' && draft?.text.trim()) {
          focusWriteDock();
        }
      }}
      onSubmit={(payload) => void submitFromModal(payload)}
    />
  ) : null;

  if (embedded) {
    return (
      <>
        <ThreadCatchUpHeaderSlot>{catchUpChip}</ThreadCatchUpHeaderSlot>
        {thread}
        {composer}
      </>
    );
  }

  return (
    <OsAppScreen
      title="Post"
      className="thread-screen"
      glassChrome
      compactChrome
      backFallbackHref={APP_HOME_PATH}
      leading={<OsHeaderBack fallbackHref={APP_HOME_PATH} />}
      actions={catchUpChip ?? undefined}
    >
      <OsRouteSettle
        ready={permalinkReady}
        skeleton={<PostThreadPageSkeleton />}
      >
        {thread}
      </OsRouteSettle>
      {composer}
    </OsAppScreen>
  );
}
