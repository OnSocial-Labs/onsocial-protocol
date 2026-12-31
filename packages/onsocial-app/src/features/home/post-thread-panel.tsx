'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { postContentPath, type PostRow, type ThreadNode } from '@onsocial/sdk';
import { Divider, profileAvatarPriorityForIndex } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import { GuildReplyJoinSeat } from '@/features/guilds/guild-reply-join-seat';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  useFocusWriteDock,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import {
  ComposerSheet,
  type ComposerMode,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import { withGuildThreadMeta } from '@/features/guilds/guild-post-feed-meta';
import {
  guildReplyDenial,
  peekGuildPostWriteAccess,
  probeGuildPostWriteAccess,
  type GuildPostWriteProbe,
} from '@/features/home/assert-can-reply-to-guild-post';
import { feedOriginatedReplyThreadHref } from '@/features/home/feed-reply-open';
import { threadReplyRowEstimatePx } from '@/features/home/feed-block-estimate';
import { THREAD_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import {
  PostRowSkeleton,
  PostThreadPageSkeleton,
} from '@/features/home/post-skeleton';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { ResolvedFeedPostCard } from '@/features/home/resolved-feed-post-card';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';
import {
  isPersonalPostDeleted,
  subscribePersonalPostDeleted,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';
import {
  submitPersonalPost,
  submitPersonalRepost,
  submitPersonalUnrepost,
} from '@/features/home/submit-personal-post';
import {
  catchUpAudienceSource,
  catchUpChipVisible,
  catchUpMentionAccountIds,
  catchUpRootTextLength,
  catchUpTextBearingReplyCount,
  citeNeedsPaging,
} from '@/features/home/thread-catch-up';
import {
  ThreadCatchUpChip,
  ThreadCatchUpHeaderSlot,
  ThreadCatchUpPanel,
  useThreadCatchUp,
} from '@/features/home/thread-catch-up-panel';
import { ThreadDiscoverPeek } from '@/features/home/thread-discover-peek';
import { ThreadFoldLink } from '@/features/home/thread-fold-button';
import { ThreadRail } from '@/features/home/thread-rail';
import { ThreadRepliesSortButton } from '@/features/home/thread-replies-sort';
import { ThreadReplyLoadMoreFooter } from '@/features/home/thread-reply-load-more-footer';
import { ThreadViewQuotesRow } from '@/features/home/thread-view-quotes-row';
import { useFeedWindow } from '@/features/home/use-feed-window';
import {
  useThreadData,
  type ThreadDataSource,
} from '@/features/home/use-thread-data';
import { useThreadReplyMemoryTrim } from '@/features/home/use-thread-reply-memory-trim';
import {
  dispatchPersonalQuoteConfirmed,
  dispatchPersonalReplyConfirmed,
  subscribePersonalReplyConfirmed,
  subscribePersonalReplySendFailed,
} from '@/features/scarces/drop-compose-host';
import { seedScarceEmbedsFromSsr } from '@/features/scarces/scarce-embed-ledger';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useThreadLandAppear } from '@/hooks/use-land-opened-post';
import { usePollVotes } from '@/hooks/use-poll-votes';
import {
  seedPostAuthorProfilesFromFeed,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { playPostFocusVideo } from '@/hooks/use-post-list-video';
import { FeedDaoMembershipsProvider } from '@/hooks/use-protocol-dao-memberships';
import { useHiddenAuthorsVersion } from '@/hooks/use-hidden-authors';
import { useQuotedPosts } from '@/hooks/use-quoted-posts';
import { useReplyWriteDock } from '@/hooks/use-reply-write-dock';
import { useThreadFocusReply } from '@/hooks/use-thread-focus-reply';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  catchUpThreadRef,
  catchUpThreadRefReady,
  parentPostRefFromReply,
} from '@/lib/discover-moving';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import type { PostEngagementMap } from '@/lib/feed-paint-hydrate';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import { GUILDS_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  writeDockDraftKey,
  WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
  writeDockReplyPreview,
  writeDockReplySpokenName,
} from '@/lib/os-write-dock';
import {
  clearWriteDockDraft,
  returnComposerDraft,
  writeDockExpandSeed,
} from '@/lib/os-write-dock-draft';
import { postKey } from '@/lib/post-display';
import { settleReplyConfirmation } from '@/lib/reply-posted';
import { readPostMediaUnmuteIndex } from '@/lib/post-media';
import {
  collectRelationTargetAccountIds,
  withQuotedOriginals,
} from '@/lib/post-relation';
import {
  appendThreadFocusReply,
  postQuotesPath,
  postThreadPath,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';
import { publicCountsOnFeedRow } from '@/lib/prepare-feed-paint';
import {
  isFeedRowSeed,
  isSolidThreadRootSeed,
  threadRootRevisionLabel,
} from '@/lib/row-seed-root';
import { SHEET_Z, postLayerOverlayZ } from '@/lib/sheet-z';
import {
  buildReplyRows,
  repliesInEngagementBand,
  replyEngagementBand,
  sameReplyEngagementBand,
  threadReplyRowKey,
  threadRootContinued,
  type ReplyEngagementBand,
  withoutIndexedPosts,
} from '@/lib/thread-display';
import {
  scheduleOpenedPostAboveWriteDock,
  threadControlPresenceClass,
  threadControlsRowSeated,
  threadCoverReady,
  threadTailReplySkeletonRows,
} from '@/lib/thread-open';
import { flattenThreadTree } from '@/lib/thread-page';
import {
  resolveThreadShareRow,
  resolveThreadShareTotals,
  threadShareRowHref,
} from '@/lib/thread-share-row';
import { threadWindowSizeCache } from '@/lib/thread-window-heights';
import {
  graftConfirmedReply,
  replyBelongsToThread,
  withIndexedTimestamp,
} from '@/lib/thread-confirmed-reply';
import { txToastInfo } from '@/lib/transaction-toast-copy';
import { filterHiddenAuthors } from '@/lib/viewer-mute-block-filter';
import { useComposeFailure } from '@/hooks/use-compose-failure';

type CardProps = ComponentProps<typeof ResolvedFeedPostCard>;

export interface PostThreadPanelProps {
  author: string;
  postId: string;
  initial?: PersonalPostPageData | null;
  /**
   * Media-face thread drawer — no OsAppScreen jacket. Same replies
   * and write dock as the permalink.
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

/** What differs between a personal and a guild thread. */
export type PostThreadSurface = {
  source: ThreadDataSource;
  backHref: string;
  screenClassName?: string;
  sheetContext?: ThreadSheetContext | null;
  rootCard?: Partial<
    Pick<
      CardProps,
      'showGuildAttribution' | 'guildName' | 'showChannel' | 'channelTitleById'
    >
  >;
  /** Guild access. Personal threads leave it out. */
  access?: {
    ready: boolean;
    isMember: boolean;
    canWrite: (post: PostRow) => boolean;
    /** Why this viewer cannot write under the post, or null. */
    denial: (post: PostRow) => string | null;
    submitDenial: string;
  };
};

function withoutHiddenAuthors(nodes: ThreadNode[]): ThreadNode[] {
  const kept = filterHiddenAuthors(nodes.map((node) => node.post));
  let index = 0;
  let changed = false;
  const next: ThreadNode[] = [];
  for (const node of nodes) {
    if (kept[index] !== node.post) {
      changed = true;
      continue;
    }
    index += 1;
    const replies = withoutHiddenAuthors(node.replies);
    if (replies === node.replies) next.push(node);
    else {
      changed = true;
      const dropped = node.replies.length - replies.length;
      const count = publicCountsOnFeedRow(node.post)?.replyCount;
      next.push({
        ...node,
        replies,
        post:
          dropped > 0 && count != null
            ? { ...node.post, replyCount: Math.max(0, count - dropped) }
            : node.post,
      });
    }
  }
  return changed ? next : nodes;
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

const readOnline = () => navigator.onLine !== false;
const serverOnline = () => true;

const draftKeyFor = (post: PostRow) => writeDockDraftKey('post', postKey(post));

const NO_ANCESTORS: PostRow[] = [];
/** Longest a reply-focused open waits behind the cover for its seat. */
const FOCUS_COVER_HOLD_MS = 1_500;

/** One thread screen for personal and guild posts. */
export function PostThreadPanel({
  surface,
  author,
  postId,
  initial = null,
  embedded = false,
  hideRootMedia = false,
  landSeat = true,
  replyDockEnabled = true,
  parked = false,
  onThreadPainted,
}: PostThreadPanelProps & { surface: PostThreadSurface }) {
  const { source, access } = surface;
  const { rootPath, groupId } = source;
  const sheetContext = surface.sheetContext ?? null;
  const { accountId, isConnected, connect } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const reportFailure = useComposeFailure();
  const { safeMode } = useViewerSafeMode();
  const router = useRouter();
  const searchParams = useSearchParams();
  const ownerZ = usePostLayerOwnerZ();
  const mediaUnmuted = searchParams.get('media') === 'unmute';
  const mediaResumeIndex = readPostMediaUnmuteIndex(searchParams);
  const { openPostThread } = usePostThreadLayer();

  const engagementLatestRef = useRef<PostEngagementMap | null>(null);
  const data = useThreadData({
    source,
    initial,
    viewer: accountId ?? null,
    engagementRef: engagementLatestRef,
  });
  const {
    loadState,
    root,
    replySort,
    repliesResolved,
    repliesFailed,
    hasMoreReplies,
    loadingMore,
    loadMoreError,
    softListAlert,
    setSoftListAlert,
    paint,
    refresh,
    loadMore,
    findReply,
    insertConfirmedReply,
    dropLocalReply,
    insertConfirmedQuote,
  } = data;

  useState(() => {
    seedScarceEmbedsFromSsr(initial?.scarceEmbeds);
    if (root) {
      seedPostAuthorProfilesFromFeed([
        root,
        ...(data.ancestors ?? []),
        ...flattenThreadTree(data.replyTree),
      ]);
    }
    return null;
  });

  const [modalTarget, setModalTarget] = useState<PostRow | null>(null);
  const [modalMode, setModalMode] = useState<ComposerMode>('quote');
  const [modalSeed, setModalSeed] = useState<{
    text: string;
    files: File[];
    hideLinkPreview?: boolean;
  }>({
    text: '',
    files: [],
  });
  const [dockTarget, setDockTarget] = useState<PostRow | null>(null);
  const [dockJoinGroupId, setDockJoinGroupId] = useState<string | null>(null);
  const [dockBlockedMessage, setDockBlockedMessage] = useState<string | null>(
    null
  );
  const [modalPending, setModalPending] = useState(false);
  const online = useSyncExternalStore(
    subscribeOnline,
    readOnline,
    serverOnline
  );
  const hiddenVersion = useHiddenAuthorsVersion();
  const [sendingReply, setSendingReply] = useState<PostRow | null>(null);
  const [dockAccessPending, setDockAccessPending] = useState(false);
  const openedPostRef = useRef<HTMLDivElement>(null);
  const deletedAncestorRef = useRef<HTMLDivElement>(null);
  const [deleteEpoch, setDeleteEpoch] = useState(0);
  const threadHostRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLElement | null>(null);
  const replyLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const replyStackRef = useRef<HTMLDivElement | null>(null);
  const focusHelpersRef = useRef<{
    reveal: (key: string) => boolean;
    resolve: (postId: string) => string | null;
    find: (postId: string) => Promise<boolean> | null;
    answered: (postId: string) => string | null;
  }>({
    reveal: () => false,
    resolve: () => null,
    find: () => null,
    answered: () => null,
  });

  /** Sticky: opened with `?reply=` — seat the reply, not the OP. */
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

  const parentPath = root?.parentPath;
  const hasParent = Boolean(parentPath?.trim());
  const ancestorChain = hasParent
    ? (data.ancestors ?? NO_ANCESTORS)
    : NO_ANCESTORS;
  const ancestorsReady = !hasParent || data.ancestors != null;
  const showMissingAncestor =
    hasParent && ancestorsReady && data.missingAncestor;
  const hasAncestorRows = ancestorChain.length > 0 || showMissingAncestor;
  const coldDeletedRoot = data.coldDeletedRoot;
  const rootDeleted = Boolean(root && isPersonalPostDeleted(root));

  const visibleTree = useMemo(() => {
    const tree = hiddenVersion
      ? withoutHiddenAuthors(data.replyTree)
      : data.replyTree;
    return sendingReply
      ? graftConfirmedReply(tree, sendingReply, rootPath, replySort)
      : tree;
  }, [data.replyTree, hiddenVersion, replySort, rootPath, sendingReply]);
  const sendingKey = sendingReply ? postKey(sendingReply) : null;
  const rootAuthor = root?.accountId;
  const replyViewer =
    accountId && data.replyViewer === accountId ? accountId : null;
  const replyRows = useMemo(
    () =>
      buildReplyRows(visibleTree, rootAuthor, {
        sort: replySort,
        viewer: replyViewer,
        pinned: sendingReply
          ? new Set([...data.pinned, postContentPath(sendingReply)])
          : data.pinned,
        folds: repliesResolved,
      }).filter(
        (row) => row.kind !== 'post' || !isPersonalPostDeleted(row.post)
      ),
    [
      visibleTree,
      sendingReply,
      rootAuthor,
      replySort,
      replyViewer,
      data.pinned,
      repliesResolved,
      deleteEpoch,
    ]
  );
  const replyPosts = useMemo(
    () => replyRows.flatMap((row) => (row.kind === 'post' ? [row.post] : [])),
    [replyRows]
  );
  const replyFocusKey = useMemo(
    () => replyPosts.map(postKey).join('\n'),
    [replyPosts]
  );
  const quotes = useMemo(() => {
    const seededQuotes = data.seededQuotes ?? [];
    return [
      ...withoutIndexedPosts(data.localQuotes, seededQuotes),
      ...seededQuotes,
    ];
  }, [data.localQuotes, data.seededQuotes]);
  const threadPosts = useMemo(
    () => [...ancestorChain, ...(root ? [root] : []), ...replyPosts, ...quotes],
    [ancestorChain, root, replyPosts, quotes]
  );
  useLayoutEffect(() => {
    seedPostAuthorProfilesFromFeed(threadPosts, { notify: true });
  }, [threadPosts]);

  const [countsBand, setCountsBand] = useState<ReplyEngagementBand | null>(
    null
  );
  const engagementPosts = useMemo(
    () => [
      ...ancestorChain,
      ...(root ? [root] : []),
      ...repliesInEngagementBand(replyPosts, countsBand),
    ],
    [ancestorChain, root, replyPosts, countsBand]
  );
  const retainEngagementPosts = useMemo(
    () => [...ancestorChain, ...(root ? [root] : []), ...replyPosts],
    [ancestorChain, root, replyPosts]
  );
  const quotedPosts = useQuotedPosts(threadPosts, paint.quoted);
  useLayoutEffect(() => {
    seedPostAuthorProfilesFromFeed(Object.values(quotedPosts), {
      notify: true,
    });
  }, [quotedPosts]);
  const postAuthorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const post of threadPosts) ids.add(post.accountId);
    for (const post of Object.values(quotedPosts)) ids.add(post.accountId);
    if (dockTarget) ids.add(dockTarget.accountId);
    if (modalTarget) ids.add(modalTarget.accountId);
    for (const targetId of collectRelationTargetAccountIds(threadPosts)) {
      ids.add(targetId);
    }
    return Array.from(ids);
  }, [threadPosts, quotedPosts, dockTarget, modalTarget]);
  const postAuthorProfiles = usePostAuthorProfiles(postAuthorIds);
  const onEngagementError = useCallback(
    (message: string) => setTxResult({ type: 'error', msg: message }),
    [setTxResult]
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
    initial: data.seededEngagement,
    retainPosts: retainEngagementPosts,
    onError: onEngagementError,
  });
  const pollPosts = useMemo(
    () => withQuotedOriginals(engagementPosts, quotedPosts),
    [engagementPosts, quotedPosts]
  );
  const { pollTallyFor, castVote, isPollVotePending } = usePollVotes(
    pollPosts,
    { onError: onEngagementError, initial: paint.tallies }
  );
  const castVoteRef = useRef(castVote);
  useLayoutEffect(() => {
    castVoteRef.current = castVote;
    engagementLatestRef.current = engagement;
  }, [castVote, engagement]);
  const handlePollVote = useCallback((post: PostRow, optionIndex: number) => {
    void castVoteRef.current(post, optionIndex);
  }, []);

  // Indexer quote total — share row uses counts; the quotes page loads on open.
  const rootEngagement = root ? engagement[postKey(root)] : undefined;
  const { quoteTotal, repostTotal } = resolveThreadShareTotals({
    quoteCount: rootEngagement?.quoteCount,
    repostCount: rootEngagement?.repostCount,
    localQuotes: quotes.length,
  });
  const shareRow = resolveThreadShareRow(quoteTotal, repostTotal);
  const replySkeletonRows = threadTailReplySkeletonRows(
    repliesResolved,
    replySort === 'conversation'
      ? (root?.replyCount ?? rootEngagement?.replyCount)
      : 2
  );
  // Wait for root engagement so More from cannot unmount when counts arrive.
  const emptyTailReady =
    data.shareTailReady &&
    (root == null ||
      Boolean(data.seededEngagement?.[postKey(root)] || rootEngagement));
  /*
   * Feed-row open already showed the OP — land and lift the cover with that
   * seed. Thin Talked about shells wait for a solid root. Permalink / SSR
   * still wait for the first reply page.
   */
  const rootFromFeed = isFeedRowSeed(initial);
  const solidRoot = isSolidThreadRootSeed(root);
  const rootReadyForPaint =
    loadState === 'missing' ||
    loadState === 'error' ||
    coldDeletedRoot ||
    solidRoot ||
    (!rootFromFeed && Boolean(root));
  const feedRootReady = rootFromFeed && solidRoot;
  const threadIn = repliesResolved && ancestorsReady;
  const [focusSeated, setFocusSeated] = useState(false);
  const focusHeld = replyFocusLand && loadState === 'ready' && !focusSeated;
  const tailReady = focusHeld ? false : feedRootReady || repliesResolved;
  const pinDeletedAncestor = showMissingAncestor && landSeat && !replyFocusLand;
  const { landSettled, releaseSeatGuard } = useThreadLandAppear({
    openedPostRef: pinDeletedAncestor ? deletedAncestorRef : openedPostRef,
    postId: root?.postId ?? (coldDeletedRoot ? postId : undefined),
    hasParent,
    ancestorsReady,
    loadReady: loadState !== 'loading',
    hasRoot: rootReadyForPaint,
    // Stable pin — ancestor soft-fill must not re-trigger land.
    pinKey: root?.postId ?? '',
    parked,
    // Focus opens seat the reply; skip OP pin so it cannot fight.
    landSeat: landSeat && !replyFocusLand,
    seatGuard: landSeat && !replyFocusLand,
    tailReady,
    onThreadPainted,
  });
  // After under-header land — release seat guard before focus scroll.
  // Reply-focus opens wait for the replies and the posts above.
  const threadFocus = useThreadFocusReply(
    (loadState === 'ready' || loadState === 'missing') &&
      landSettled &&
      (!replyFocusLand || (rootReadyForPaint && threadIn)),
    `${repliesResolved ? 1 : 0}\n${replyFocusKey}`,
    {
      scopeRef: threadHostRef,
      parked,
      threadPostId: postId,
      resolveFocusRowKey: (id) => focusHelpersRef.current.resolve(id),
      answeredPostId: (id) => focusHelpersRef.current.answered(id),
      revealRow: (key) => focusHelpersRef.current.reveal(key),
      releaseLandSeatGuard: releaseSeatGuard,
      findMissingReply: (id) => focusHelpersRef.current.find(id),
    }
  );
  if (focusHeld && threadFocus.seated) setFocusSeated(true);
  useEffect(() => {
    if (!focusHeld || !threadIn) return;
    const timer = window.setTimeout(
      () => setFocusSeated(true),
      FOCUS_COVER_HOLD_MS
    );
    return () => window.clearTimeout(timer);
  }, [focusHeld, threadIn]);
  const permalinkReady =
    !focusHeld &&
    threadCoverReady({
      loadState,
      hasRoot: rootReadyForPaint,
      repliesResolved,
      rootFromFeed: feedRootReady,
    });

  const textBearingReplyCount = catchUpTextBearingReplyCount(replyPosts);
  const rootTextLength = catchUpRootTextLength(root?.value);
  const ancestorTop = useMemo(() => {
    const top = ancestorChain[0];
    if (!top) return null;
    return { author: top.accountId, postId: top.postId };
  }, [ancestorChain]);
  const catchUpRef = useMemo(
    () => catchUpThreadRef(root, { author, postId }, ancestorTop),
    [root, author, postId, ancestorTop]
  );
  const catchUpReady = catchUpThreadRefReady(root, {
    ancestorsReady,
    hasAncestorTop: Boolean(ancestorTop),
  });
  const catchUpAudiencePost = useMemo(
    () => catchUpAudienceSource(root, ancestorChain),
    [root, ancestorChain]
  );
  const showCatchUp =
    catchUpReady &&
    !repliesFailed &&
    catchUpChipVisible({
      mediaDrawer: hideRootMedia,
      ready: permalinkReady && loadState === 'ready',
      post: catchUpAudiencePost,
      textBearingReplyCount,
      rootTextLength,
      ...(access ? { guildMember: access.ready && access.isMember } : {}),
    });
  const catchUp = useThreadCatchUp({
    author: catchUpRef.author,
    postId: catchUpRef.postId,
    enabled: showCatchUp,
    viewerAccountId: accountId,
    onOpen: releaseSeatGuard,
    onError: onEngagementError,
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
  const [citeNote, setCiteNote] = useState<'error' | null>(null);
  const [pendingReplyId, setPendingReplyId] = useState<string | null>(null);
  const lastCiteRef = useRef<{ replyId: string; author: string } | null>(null);

  /*
   * Reply windowing (same core as the feed list): past the row threshold,
   * far rows collapse into spacers so a long thread stops mounting every
   * reply card forever. While a deep-link focus target is pending, its row
   * is pinned mounted so the focus retry loop can find it.
   */
  const replyRowKeys = useMemo(
    () => replyRows.map(threadReplyRowKey),
    [replyRows]
  );
  const replyRowEstimates = useMemo(
    () => replyRows.map((row) => threadReplyRowEstimatePx(row, quotedPosts)),
    [replyRows, quotedPosts]
  );
  const focusPinKey = useMemo(() => {
    const pending = threadFocus.pendingPostId;
    if (!pending) return null;
    const hit = replyPosts.find((post) => post.postId === pending);
    return hit ? postKey(hit) : null;
  }, [replyPosts, threadFocus.pendingPostId]);
  const replySizeCache = useMemo(
    () => threadWindowSizeCache(rootPath),
    [rootPath]
  );
  const onReplyWindowRangeChange = useCallback(
    (range: { start: number; end: number }) => {
      const next = replyEngagementBand(replyRowKeys, range);
      setCountsBand((prev) =>
        sameReplyEngagementBand(prev, next) ? prev : next
      );
    },
    [replyRowKeys]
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
  useLayoutEffect(() => {
    const find = (id: string) =>
      [...ancestorChain, ...(root ? [root] : []), ...replyPosts].find(
        (post) => post.postId === id
      );
    focusHelpersRef.current = {
      reveal: revealReplyRow,
      resolve: (id) => {
        const hit = find(id);
        return hit ? postKey(hit) : null;
      },
      answered: (id) => {
        const hit = find(id);
        return hit ? (parentPostRefFromReply(hit)?.postId ?? null) : null;
      },
      find: (id) => {
        if (!repliesResolved || repliesFailed) return null;
        return findReply(id).then((result) => result === 'found');
      },
    };
  });

  const rootPostId = root?.postId;
  useEffect(() => {
    if (embedded || hideRootMedia || !mediaUnmuted) return;
    playPostFocusVideo(mediaResumeIndex);
  }, [embedded, hideRootMedia, mediaUnmuted, mediaResumeIndex, rootPostId]);

  useEffect(() => {
    const host = threadHostRef.current;
    if (!host) return;
    threadScrollRef.current =
      (host.closest('.os-app-screen-body') as HTMLElement | null) ?? null;
  }, [loadState, rootPostId]);

  const canLoadMore = hasMoreReplies && repliesResolved && !repliesFailed;
  useInfiniteScrollSentinel({
    scrollRootRef: threadScrollRef,
    sentinelRef: replyLoadMoreRef,
    enabled:
      canLoadMore && !loadingMore && !loadMoreError && loadState === 'ready',
    onIntersect: loadMore,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  useThreadReplyMemoryTrim({
    replyTree: data.replyTree,
    scrollRootRef: threadScrollRef,
    hostRef: threadHostRef,
    busy:
      loadingMore ||
      loadState !== 'ready' ||
      Boolean(threadFocus.pendingPostId),
    onTrim: data.trim,
  });

  /** Guild targets carry the thread's room and audience. */
  const threadMeta = useMemo(
    () =>
      groupId
        ? ([...ancestorChain, root].find((post) => post?.channel?.trim()) ??
          null)
        : null,
    [ancestorChain, groupId, root]
  );
  const writeTargetFor = useCallback(
    (post: PostRow): PostRow => {
      if (!groupId || post.groupId !== groupId) return post;
      return withGuildThreadMeta(post, threadMeta);
    },
    [groupId, threadMeta]
  );

  const threadRoot = useMemo(
    () => (root ? writeTargetFor(root) : null),
    [root, writeTargetFor]
  );
  const canPostInThread = access
    ? Boolean(threadRoot && access.canWrite(threadRoot))
    : Boolean(isConnected && accountId);

  const { requestFocus } = threadFocus;
  const treeRef = useRef(data.replyTree);
  const sentHereRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    treeRef.current = data.replyTree;
  }, [data.replyTree]);
  const landConfirmedReply = useCallback(
    (reply: PostRow, parent: PostRow) => {
      // Compose seat — keep above the dock. Deep-link / cite use underHeader.
      if (insertConfirmedReply(reply)) {
        requestFocus(reply, 'compose', { force: true });
        return;
      }
      if (
        sentHereRef.current !== postKey(parent) ||
        replyBelongsToThread(treeRef.current, reply, rootPath)
      ) {
        return;
      }
      sentHereRef.current = null;
      // Answered an earlier post or a More from post — open that thread.
      const href = feedOriginatedReplyThreadHref(parent, reply);
      const context =
        groupId && parent.groupId === groupId ? sheetContext : null;
      if (
        !openPostThread({ href, root: parent, seedReplies: [reply], context })
      ) {
        router.push(href);
      }
    },
    [
      groupId,
      insertConfirmedReply,
      openPostThread,
      requestFocus,
      rootPath,
      router,
      sheetContext,
    ]
  );

  // Every confirmed reply arrives here, from the dock or the full composer.
  useEffect(() => {
    if (!rootPostId) return;
    return subscribePersonalReplyConfirmed(({ reply, parent }) => {
      setSendingReply(null);
      landConfirmedReply(reply, parent);
    });
  }, [landConfirmedReply, rootPostId]);

  useEffect(() => {
    if (!rootPostId) return;
    return subscribePersonalReplySendFailed((replyKey) => {
      setSendingReply(null);
      dropLocalReply(replyKey);
    });
  }, [dropLocalReply, rootPostId]);

  useEffect(() => {
    const bump = () => setDeleteEpoch((value) => value + 1);
    const stopDeleted = subscribePersonalPostDeleted(bump);
    const stopFailed = subscribePersonalPostDeleteFailed(bump);
    return () => {
      stopDeleted();
      stopFailed();
    };
  }, []);

  const showSendingReply = useCallback(
    (reply: PostRow | null, target?: PostRow) => {
      if (!reply) {
        setSendingReply(null);
        sentHereRef.current = null;
        return;
      }
      sentHereRef.current = target ? postKey(target) : null;
      if (!replyBelongsToThread(treeRef.current, reply, rootPath)) return;
      const sending = withIndexedTimestamp(reply);
      setSendingReply(sending);
      requestFocus(sending, 'compose');
    },
    [requestFocus, rootPath]
  );

  /** Posts from outside this thread answer to their own guild's rules. */
  const ownsTarget = useCallback(
    (post: PostRow) => {
      if (post.groupId) return post.groupId === groupId;
      if (!groupId) return true;
      const path = postContentPath(post);
      return (
        path === rootPath ||
        ancestorChain.some((row) => postContentPath(row) === path) ||
        replyPosts.some((row) => postContentPath(row) === path)
      );
    },
    [ancestorChain, groupId, replyPosts, rootPath]
  );

  const openComposerModal = useCallback(
    (mode: ComposerMode, target: PostRow) => {
      setModalMode(mode);
      setModalTarget(target);
    },
    []
  );

  const submitFromModal = async (payload: ComposerSubmit) => {
    const target = modalTarget;
    const text = payload.text.trim();
    const files = payload.files ?? [];
    if (!target || modalPending || (!text && !files.length)) return;

    if (access && ownsTarget(target) && !access.canWrite(target)) {
      setTxResult({ type: 'error', msg: access.submitDenial });
      return;
    }

    if (!isConnected || !accountId) {
      await connect();
      return;
    }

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
          if (root && postKey(target) === postKey(root)) {
            insertConfirmedQuote(result.optimisticPost);
          }
          dispatchPersonalQuoteConfirmed(target);
        } else {
          sentHereRef.current = postKey(target);
          dispatchPersonalReplyConfirmed({
            parent: target,
            reply: result.optimisticPost,
          });
          clearWriteDockDraft(draftKeyFor(target));
          clearDockReply();
          settleReplyConfirmation(
            result.optimisticPost,
            result.txHashes ?? [],
            setTxResult
          );
        }
        setModalTarget(null);
        setModalSeed({ text: '', files: [] });
      }
    } catch (cause) {
      reportFailure(cause, modalMode === 'quote' ? 'quote' : 'reply');
    } finally {
      setModalPending(false);
    }
  };

  const focusWriteDock = useFocusWriteDock();
  const writeState = {
    access,
    ownsTarget,
    writeTargetFor,
    focusWriteDock,
    openComposerModal,
    accountId,
    getClient,
    trackTransaction,
    reportFailure,
    withSharePending,
    confirmRepost,
    confirmUnrepost,
  };
  const threadWriteRef = useRef(writeState);
  useLayoutEffect(() => {
    threadWriteRef.current = writeState;
  });

  /** The target ready to write under, or null after locking the dock. */
  const gateWrite = useCallback((post: PostRow): PostRow | null => {
    const write = threadWriteRef.current;
    const target = write.writeTargetFor(post);
    const denial = write.ownsTarget(target)
      ? (write.access?.denial(target) ?? null)
      : null;
    setDockBlockedMessage(denial);
    setDockJoinGroupId(
      denial === txToastInfo.guildJoinToReply ? (target.groupId ?? null) : null
    );
    if (denial) {
      setDockTarget(target);
      write.focusWriteDock();
      return null;
    }
    return target;
  }, []);

  const probeSeqRef = useRef(0);
  const replyHandler = useCallback(
    (post: PostRow) => {
      const seq = ++probeSeqRef.current;
      setDockAccessPending(false);
      const target = gateWrite(post);
      if (!target) return;
      const write = threadWriteRef.current;
      setDockTarget(target);
      // One shared dock land — same helper as compose confirm.
      scheduleOpenedPostAboveWriteDock(postKey(post), threadHostRef.current);
      const viewer = write.accountId;
      if (!viewer || !target.groupId || write.ownsTarget(target)) {
        write.focusWriteDock();
        return;
      }
      const settle = (probe: GuildPostWriteProbe) => {
        if (seq !== probeSeqRef.current) return;
        setDockAccessPending(false);
        if (!probe.ok) {
          setDockBlockedMessage(guildReplyDenial(probe));
          setDockJoinGroupId(
            probe.kind === 'join' ? (target.groupId ?? null) : null
          );
        } else {
          setDockJoinGroupId(null);
        }
        threadWriteRef.current.focusWriteDock();
      };
      const known = peekGuildPostWriteAccess(viewer, target);
      if (known) {
        settle(known);
        return;
      }
      setDockAccessPending(true);
      void probeGuildPostWriteAccess(
        createReadOnlyOnSocialClient(),
        viewer,
        target
      ).then(settle, () =>
        settle({
          ok: false,
          message: txToastInfo.guildLoadFailed,
          kind: 'load',
        })
      );
    },
    [gateWrite]
  );
  const quoteHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const target = gateWrite(post);
      if (!target) return;
      setModalSeed({ text: '', files: [] });
      threadWriteRef.current.openComposerModal('quote', target);
    };
  }, [canPostInThread, gateWrite]);
  const expandReply = useCallback(
    (post: PostRow, payload: WriteDockSubmit) => {
      const target = gateWrite(post);
      if (!target) return;
      const seed = writeDockExpandSeed(draftKeyFor(target), payload);
      setModalSeed({
        text: seed.initialText,
        files: seed.initialFiles,
        hideLinkPreview: seed.initialHideLinkPreview,
      });
      threadWriteRef.current.openComposerModal('reply', target);
    },
    [gateWrite]
  );
  const repostHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const target = gateWrite(post);
      if (!target) return;
      const write = threadWriteRef.current;
      void write.withSharePending(post, async () => {
        const viewer = write.accountId;
        if (!viewer) return;
        try {
          const { client } = await write.getClient();
          const result = await submitPersonalRepost({
            client,
            accountId: viewer,
            target,
            trackTransaction: write.trackTransaction,
          });
          if (result.confirmed && result.optimisticPost) {
            write.confirmRepost(post, {
              postId: result.optimisticPost.postId,
              groupId: result.optimisticPost.groupId,
            });
          }
        } catch (cause) {
          write.reportFailure(cause, 'repost');
        }
      });
    };
  }, [canPostInThread, gateWrite]);
  const undoRepostHandler = useMemo(() => {
    if (!canPostInThread) return undefined;
    return (post: PostRow) => {
      const viewer = engagementLatestRef.current?.[postKey(post)];
      const viewerRepostId = viewer?.viewerRepostId;
      const write = threadWriteRef.current;
      const viewerId = write.accountId;
      if (!viewerId || !viewerRepostId || !viewer) return;
      void write.withSharePending(post, async () => {
        try {
          const { client } = await write.getClient();
          const result = await submitPersonalUnrepost({
            client,
            accountId: viewerId,
            target: post,
            viewerRepost: {
              postId: viewerRepostId,
              groupId: viewer.viewerRepostGroupId,
            },
            trackTransaction: write.trackTransaction,
          });
          if (result.confirmed) write.confirmUnrepost(post);
        } catch (cause) {
          write.reportFailure(cause, 'unrepost');
        }
      });
    };
  }, [canPostInThread]);

  const hrefForPost = useCallback(
    (target: PostRow) =>
      postThreadPath(
        groupId && !target.groupId ? { ...target, groupId } : target
      ),
    [groupId]
  );

  const writeTarget =
    coldDeletedRoot || rootDeleted ? null : (dockTarget ?? threadRoot);
  const nestedDockReply = Boolean(
    root && writeTarget && postKey(writeTarget) !== postKey(root)
  );
  const writeName = writeTarget
    ? writeDockReplySpokenName(
        writeTarget.accountId,
        postAuthorProfiles[writeTarget.accountId]?.displayName ??
          writeTarget.authorName
      )
    : '';
  const nestMenuZ = embedded ? SHEET_Z.confirm : undefined;
  const writePreview =
    nestedDockReply && writeTarget
      ? writeDockReplyPreview(writeTarget.value, 96, safeMode)
      : '';
  const clearDockReply = useCallback(() => {
    probeSeqRef.current += 1;
    setDockAccessPending(false);
    setDockBlockedMessage(null);
    setDockJoinGroupId(null);
    setDockTarget(null);
  }, []);
  const writeAbove =
    (nestedDockReply && writeName) || dockJoinGroupId ? (
      <>
        {nestedDockReply && writeName ? (
          <OsWriteDockReplyChip
            label={writeName}
            preview={writePreview || null}
            onCancel={clearDockReply}
          />
        ) : null}
        {dockJoinGroupId && writeTarget ? (
          <GuildReplyJoinSeat
            groupId={dockJoinGroupId}
            onJoined={() => {
              setDockBlockedMessage(null);
              setDockJoinGroupId(null);
              replyHandler(writeTarget);
            }}
          />
        ) : null}
      </>
    ) : null;
  useReplyWriteDock({
    target: writeTarget,
    enabled:
      Boolean(root) &&
      !rootDeleted &&
      !coldDeletedRoot &&
      replyDockEnabled &&
      (!access ||
        Boolean(dockBlockedMessage) ||
        !accountId ||
        !access.ready ||
        canPostInThread ||
        Boolean(dockTarget && !ownsTarget(dockTarget))),
    disabled: Boolean(modalTarget),
    accessPending: dockAccessPending,
    blockedMessage: dockBlockedMessage,
    placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
    above: writeAbove,
    onClearReply:
      nestedDockReply || dockBlockedMessage ? clearDockReply : undefined,
    revision: writeTarget
      ? `${postKey(writeTarget)}:${
          dockAccessPending
            ? 'probing'
            : dockBlockedMessage
              ? 'blocked'
              : 'open'
        }`
      : '',
    onExpand:
      writeTarget && !dockBlockedMessage
        ? (payload) => expandReply(writeTarget, payload)
        : undefined,
    onSending: showSendingReply,
    onConfirmed: clearDockReply,
  });

  const cardProps = {
    quotedPosts,
    postAuthorProfiles,
    hrefForPost,
    videoSoundControl: true,
    sheetContext,
    menuZIndex: nestMenuZ,
    authorProfiles: postAuthorProfiles,
    engagement,
    isReactionPending,
    isSavePending,
    isSharePending,
    onToggleReaction: toggleReaction,
    onToggleSave: toggleSave,
    onAmplifyConfirmed: confirmAmplify,
    onReply: replyHandler,
    onExpandReply: expandReply,
    onQuote: quoteHandler,
    onRepost: repostHandler,
    onUndoRepost: undoRepostHandler,
    pollTallyFor,
    isPollVotePending,
    onPollVote: handlePollVote,
  } satisfies Partial<CardProps>;

  const softAlert = !online
    ? emptyCopy.youreOffline
    : softListAlert === emptyCopy.youreOffline
      ? null
      : softListAlert;
  const repliesFailure = repliesFailed
    ? emptyCopyWhenOffline(emptyCopy.couldntLoadReplies)
    : null;
  // One notice when the reply retry already says the same thing.
  const paintedSoftAlert = softAlert === repliesFailure ? null : softAlert;
  const rootContinued =
    !paintedSoftAlert && threadRootContinued(rootAuthor, replyRows, replySort);

  const replyListRows: ReactNode[] = [];
  for (let index = replyWindowStart; index < replyWindowEnd; index += 1) {
    const row = replyRows[index];
    if (!row) continue;
    const rowKey = threadReplyRowKey(row);
    if (row.kind === 'more') {
      replyListRows.push(
        <div
          key={rowKey}
          ref={registerReplyRow(rowKey)}
          data-thread-focus-key={rowKey}
        >
          <ThreadFoldLink
            href={hrefForPost(row.parent)}
            root={row.parent}
            count={row.hiddenCount}
            context={sheetContext}
            engagement={engagement[postKey(row.parent)]}
            seedReplies={row.hidden}
          />
        </div>
      );
      continue;
    }

    const next = replyRows[index + 1];
    const connectedToNext =
      next?.kind === 'more' ||
      (next?.kind === 'post' && next.connectedToPrevious);
    const continuesRoot = rootContinued && index === 0;
    const sending = sendingKey === rowKey;
    const itemClassName = [
      'post-thread-item',
      sending ? 'post-thread-item--sending' : '',
      row.connectedToPrevious
        ? 'post-thread-item--up post-thread-item--cont'
        : continuesRoot
          ? 'post-thread-item--up'
          : '',
      connectedToNext ? 'post-thread-item--down' : '',
      !sending && threadFocus.isHighlighted(row.post)
        ? 'post-thread-item--focus-reply'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    replyListRows.push(
      <div key={rowKey} ref={registerReplyRow(rowKey)}>
        {index > 0 && !row.connectedToPrevious ? (
          <Divider variant="item" className="post-row-divider" />
        ) : null}
        <div
          className={itemClassName}
          data-thread-focus-reply={row.post.postId}
          data-thread-focus-key={rowKey}
          aria-busy={sending || undefined}
          inert={sending || undefined}
        >
          <ThreadRail
            up={row.connectedToPrevious || continuesRoot}
            down={connectedToNext}
          />
          <ResolvedFeedPostCard
            {...cardProps}
            post={row.post}
            avatarPriority={profileAvatarPriorityForIndex(index)}
            // Position under the root already says "reply".
            showRelationBadge={false}
            className={
              row.connectedToPrevious ? 'post-card--chain-cont' : undefined
            }
          />
        </div>
      </div>
    );
  }

  const focusCitedReply = (bullet: { replyId: string; author: string }) => {
    setCiteNote(null);
    lastCiteRef.current = bullet;
    releaseSeatGuard();
    const land = () =>
      requestFocus(
        { accountId: bullet.author, postId: bullet.replyId },
        'underHeader',
        { force: true }
      );
    if (
      !citeNeedsPaging({
        replyId: bullet.replyId,
        openedPostId: postId,
        paintedReplyIds: [...ancestorChain, ...replyPosts].map(
          (post) => post.postId
        ),
      })
    ) {
      land();
      return;
    }
    setPendingReplyId(bullet.replyId);
    void findReply(bullet.replyId)
      .then((result) => {
        if (result === 'error') {
          setCiteNote('error');
          return;
        }
        if (result === 'missing') {
          // Full-thread Catch me up can cite a reply outside this sheet —
          // open that reply (same as a deep link).
          const href = appendThreadFocusReply(
            postThreadPath({
              accountId: bullet.author,
              postId: bullet.replyId,
              groupId: root?.groupId ?? groupId,
            }),
            bullet.replyId
          );
          if (!openPostThread({ href, context: sheetContext }))
            router.push(href);
          return;
        }
        land();
      })
      .finally(() => {
        setPendingReplyId((current) =>
          current === bullet.replyId ? null : current
        );
      });
  };

  const sorting = !repliesResolved && data.sorting;
  const showReplyControl =
    sorting || (repliesResolved && !repliesFailed && replyRows.length > 0);
  const showQuoteControl = (repliesResolved || sorting) && Boolean(shareRow);
  const controlsSeated = threadControlsRowSeated({
    hasReplies: showReplyControl || (!repliesResolved && replyRows.length > 0),
    hasShares: Boolean(shareRow),
    replyCounts: [root?.replyCount, rootEngagement?.replyCount],
    repliesSettled: repliesResolved,
  });

  const catchUpChip = showCatchUp ? (
    <ThreadCatchUpChip expanded={catchUp.open} onToggle={catchUp.toggle} />
  ) : null;

  const quotesHref = root ? postQuotesPath(writeTargetFor(root)) : '';

  const thread = (
    <FeedDaoMembershipsProvider memberships={paint.memberships}>
      <div
        ref={threadHostRef}
        className={
          hideRootMedia ? 'feed-media-thread-embed' : GUILDS_PAGE_CLASS
        }
      >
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
            <OsEmptyAction onClick={() => void refresh()}>
              Try again
            </OsEmptyAction>
          </section>
        ) : null}

        {loadState === 'error' ? (
          <section className="guild-state-card is-error">
            <p>
              {emptyCopyWhenOffline(data.error ?? emptyCopy.couldntLoadPost)}
            </p>
            <OsEmptyAction onClick={() => void refresh()}>
              Try again
            </OsEmptyAction>
          </section>
        ) : null}

        {(loadState === 'ready' && root) || coldDeletedRoot ? (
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
                      className={`guild-thread-ancestor post-thread-item post-thread-item--down${index > 0 || showMissingAncestor ? ' post-thread-item--up' : ''}${
                        threadFocus.isHighlighted(ancestor)
                          ? ' post-thread-item--focus-reply'
                          : ''
                      }`}
                      key={postKey(ancestor)}
                      data-thread-focus-reply={ancestor.postId}
                      data-thread-focus-key={postKey(ancestor)}
                    >
                      <ThreadRail up={index > 0 || showMissingAncestor} down />
                      <ResolvedFeedPostCard
                        {...cardProps}
                        post={ancestor}
                        avatarPriority="eager"
                        returnToPost
                        // Top of chain keeps its context line if truncated.
                        showRelationBadge={index === 0}
                      />
                    </div>
                  ))}
                </div>
              ) : null}

              <div
                ref={openedPostRef}
                data-thread-opened-post={root?.postId ?? postId}
                data-thread-focus-reply={root?.postId ?? postId}
                data-thread-focus-key={
                  root ? postKey(root) : `${author}:${postId}`
                }
                className={[
                  'guild-thread-root',
                  hasParent || rootContinued ? 'post-thread-item' : '',
                  hasParent ? 'post-thread-item--up' : '',
                  rootContinued ? 'post-thread-item--down' : '',
                  root && threadFocus.isHighlighted(root)
                    ? 'post-thread-item--focus-reply'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <ThreadRail up={hasAncestorRows} down={rootContinued} />
                {!root || rootDeleted ? (
                  <DeletedPostPlaceholder />
                ) : (
                  <ResolvedFeedPostCard
                    {...cardProps}
                    {...surface.rootCard}
                    post={root}
                    avatarPriority="eager"
                    mediaFocused
                    hideMedia={hideRootMedia}
                    mediaUnmuted={mediaUnmuted}
                    mediaResumeIndex={mediaResumeIndex}
                    detailLayout
                    showActorAttribution={!embedded}
                    rootRevisionLabel={threadRootRevisionLabel(
                      data.rootRevision
                    )}
                    // Parent drawn above with a chain line already says "reply".
                    showRelationBadge={!hasParent}
                  />
                )}
              </div>
            </div>

            <Divider variant="detail" />

            {paintedSoftAlert ? (
              <OsChromeListAlert
                className="thread-list-alert"
                message={paintedSoftAlert}
                onRetry={() => {
                  setSoftListAlert(null);
                  void refresh({ background: true });
                }}
              />
            ) : null}

            {controlsSeated ? (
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
                    onChange={data.changeSort}
                  />
                </span>
                <span
                  className={threadControlPresenceClass(showQuoteControl)}
                  aria-hidden={showQuoteControl ? undefined : true}
                >
                  <ThreadViewQuotesRow
                    href={
                      shareRow
                        ? threadShareRowHref(quotesHref, shareRow)
                        : quotesHref
                    }
                    label={shareRow?.label ?? 'View quotes'}
                    count={shareRow?.count ?? 0}
                    rollSignal={rootEngagement?.shareRoll ?? 0}
                    root={root}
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
              {replyListRows}
              {repliesFailure ? (
                <ThreadReplyLoadMoreFooter
                  hasMore={false}
                  loadingMore={false}
                  loadMoreError={repliesFailure}
                  sentinelRef={replyLoadMoreRef}
                  onRetry={data.retryReplies}
                />
              ) : replyRows.length > 0 ? null : replySkeletonRows > 0 ? (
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

              {repliesFailed ? null : (
                <ThreadReplyLoadMoreFooter
                  hasMore={canLoadMore}
                  loadingMore={loadingMore}
                  loadMoreError={loadMoreError}
                  sentinelRef={replyLoadMoreRef}
                  onRetry={loadMore}
                />
              )}
            </div>
          </section>
        ) : null}
      </div>
    </FeedDaoMembershipsProvider>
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
      initialHideLinkPreview={modalSeed.hideLinkPreview}
      pending={modalPending}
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
          returnComposerDraft(draftKeyFor(modalTarget), draft);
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
      className={surface.screenClassName}
      glassChrome
      compactChrome
      backFallbackHref={surface.backHref}
      leading={<OsHeaderBack fallbackHref={surface.backHref} />}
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
