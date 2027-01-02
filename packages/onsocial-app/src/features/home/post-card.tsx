'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import Link from 'next/link';
import {
  indexerTimestampMs,
  postContentPath,
  type PostRow,
  type PostScarceEmbed,
} from '@onsocial/sdk';
import { RepeatIcon, UsersFillIcon } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import {
  QuotedPostInset,
  QuotedPostInsetDeleted,
  QuotedPostInsetPending,
} from '@/features/home/post-card-quote';
import {
  PostEngagementRow,
  PostPeekStandButton,
  type PostEngagementRowBaseProps,
} from '@/features/home/post-card-engagement';
import {
  PostCardMenu,
  type PostCardMenuPostProps,
} from '@/features/home/post-card-menu';
import { PostCardBody } from '@/features/home/post-card-body';
import { postHidesLinkPreview } from '@/features/home/post-link-preview-flag';
import {
  hasReachableMediaFace,
  onDismissReplyDrawers,
  revealOpenMediaFace,
  setMediaFacesYielded,
} from '@/lib/media-face-session';
import { displayName } from '@/lib/profile-display';
import { downloadIpfsMedia } from '@/lib/media-download';
import { PostAmplifySheet } from '@/features/home/post-amplify-sheet';
import type { PostAmplifySuccessDetail } from '@/features/home/post-amplify-form';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { isArticlePost } from '@/lib/article-post-payload';
import { type WriteDockSubmit } from '@/contexts/compose-launcher-context';
import { fetchPersonalPost } from '@/lib/fetch-personal-post';
import { isPinnableProfilePost } from '@/lib/profile-pinned-post';
import { guildPath } from '@/features/guilds/guilds-data';
import { PostIdentityMeta } from '@/features/home/post-identity-meta';
import {
  clearFeedReadBridge,
  publishFeedReadBridge,
  readOpenFeedReadKey,
  useFeedReadOpen,
} from '@/features/home/feed-read-bridge';
import { requestRevealFeedRead } from '@/features/home/feed-read-reveal';
import {
  feedReadLateResultApplies,
  feedReadResumeDue,
  type FeedReadBook,
} from '@/features/home/feed-read-face';
import {
  isUnmodifiedPrimaryClick,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { warmGuildChannelTitles } from '@/lib/guild-channel-titles';
import { warmThreadOpen } from '@/lib/thread-first-page';
import { pointerOpensThisPost } from '@/lib/post-row-pointer';
import { onPressIntent } from '@/lib/press-intent';
import { ProtocolNameTrailing } from '@/features/protocol/protocol-name-trailing';
import { FeedPhotoEnlargeScreen } from '@/features/home/feed-photo-enlarge-screen';
import {
  zoomOriginFromTile,
  type FeedPhotoZoomOrigin,
} from '@/features/home/feed-photo-zoom';
import { PostMediaStrip } from '@/features/home/post-media';
import { PostPollEmbedCard } from '@/features/home/post-poll-embed';
import { PostSensitiveGate } from '@/features/home/post-sensitive-gate';
import {
  canCancelPostScarce,
  cancelPostScarceListing,
} from '@/features/scarces/cancel-post-scarce';
import {
  PostScarceCta,
  PostScarceCtaPending,
  scarceEmbedAllowsNewDrop,
  scarcePostCtaPhase,
  type PostScarceCtaActionProps,
} from '@/features/scarces/post-scarce-cta';
import {
  isWritingFolioFormat,
  resolveDropReadTarget,
} from '@/features/scarces/drop-writing';
import {
  peekDropRead,
  prefetchDropRead,
  type DropReadAhead,
} from '@/features/scarces/drop-read-ahead';
import {
  fetchOwnedScarceByTokenId,
  fetchOwnedScarceForCollection,
  fetchOwnedScarceForSourcePost,
  invalidateLiveListingsCache,
  type OwnedScarceItem,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  getScarceEmbedSeed,
  postScarceKey,
  scarceEmbedFetchSettled,
  setScarceEmbedOverride,
} from '@/features/scarces/scarce-embed-ledger';
import { ScarceBidSheet } from '@/features/scarces/scarce-bid-sheet';
import { ScarceBuySheet } from '@/features/scarces/scarce-buy-sheet';
import { ScarceListSheet } from '@/features/scarces/scarce-list-sheet';
import { ScarceSellSheet } from '@/features/scarces/scarce-sell-sheet';
import { ScarceTransferSheet } from '@/features/scarces/scarce-transfer-sheet';
import { useScarceTransferCopies } from '@/features/scarces/use-scarce-transfer-copies';
import {
  refreshOwnedHoldings,
  sentTransferTokenIds,
} from '@/lib/owned-holdings-refresh';
import { ownedScarceCanTransfer } from '@/features/scarces/scarce-transfer';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { postLayerOverlayZ } from '@/lib/sheet-z';
import {
  postScarceAudio,
  postScarceCoverImage,
  ScarcePostPreview,
} from '@/features/scarces/scarce-post-preview';
import {
  postDropIsPlayable,
  postDropIsReadable,
} from '@/features/scarces/post-drop-cta';
import {
  resolveScarceFeedMediumMode,
  ScarceFeedMediumSheet,
  type ScarceFeedMediumMode,
} from '@/features/scarces/scarce-feed-medium-sheet';
import { usePostCollectionEmbed } from '@/features/scarces/use-post-collection-embed';
import { usePostScarceEmbed } from '@/features/scarces/use-post-scarce-embed';
import { usePostTokenEmbed } from '@/features/scarces/use-post-token-embed';
import {
  peekPersonalPostDeleteFailure,
  personalPostDeleteEligible,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';
import { hasQuotedPostCacheEntry } from '@/hooks/use-quoted-posts';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useSheetMounted } from '@/hooks/use-sheet-mounted';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import { parsePostContentLabels } from '@/lib/post-content-labels';
import { accountIdsEqual } from '@/lib/account-match';
import { consumeEssayReopen } from '@/lib/essay-return';
import { portfolioPath, writingArticlePath } from '@/lib/overlay-routes';
import { delegatedPostActorId } from '@/lib/delegated-post-actor';
import { PostActorAttribution } from '@/components/portfolio/post-actor-attribution';

import {
  parseArticleSnapshot,
  resolveArticleCover,
  resolvePostCardOpenHref,
} from '@/lib/article-post-payload';
import { PortfolioWritingCover } from '@/components/portfolio/portfolio-writing-cover';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  formatPostTimestamp,
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostPollEmbed,
  parsePostText,
  parsePostTokenEmbed,
  postKey,
  postTimestampIso,
} from '@/lib/post-display';
import {
  isRepostRefType,
  postNeedsQuoteSeat,
  postRelationContext,
} from '@/lib/post-relation';
import {
  parsePostMedia,
  isRenderablePostVideo,
  postVisualMedia,
  resolveFeedMediaActivate,
  type PostMediaItem,
} from '@/lib/post-media';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import { isAppPostSheetHref, postThreadPath } from '@/lib/post-routes';
import type { PollTally } from '@/lib/poll-votes';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import {
  EMPTY_POST_ENGAGEMENT,
  type PostEngagement,
} from '@/hooks/use-post-engagement';

/** Engagement data + per-post actions a feed host wires into the card. */
export interface PostCardEngagementProps {
  engagement?: PostEngagement;
  /** False until this post's counts have arrived. Omitted means settled. */
  countsReady?: boolean;
  reactionPending?: boolean;
  savePending?: boolean;
  sharePending?: boolean;
  onToggleReaction?: (post: PostRow) => void;
  onToggleSave?: (post: PostRow) => void;
  /** Optimistic amplify count / Hot heat after a confirmed spend. */
  onAmplifyConfirmed?: (
    post: PostRow,
    detail: PostAmplifySuccessDetail
  ) => void;
  /** Open a reply composer targeting this post. */
  onReply?: (post: PostRow) => void;
  /** Expand the compact write dock into the full reply composer. */
  onExpandReply?: (post: PostRow, draft: WriteDockSubmit) => void;
  /** Open a quote composer targeting this post. */
  onQuote?: (post: PostRow) => void;
  /** One-tap repost targeting this post. */
  onRepost?: (post: PostRow) => void;
  /** Undo the viewer's existing repost. */
  onUndoRepost?: (post: PostRow) => void;
}

/** Poll tally + vote wiring for an embedded poll. */
export interface PostCardPollProps {
  pollTally?: PollTally;
  pollVotePending?: boolean;
  onPollVote?: (post: PostRow, optionIndex: number) => void;
}

/** Focused-media playback options (thread root / detail deep links). */
export interface PostCardMediaProps {
  /** Thread root — page-sized focused media playback. */
  mediaFocused?: boolean;
  /**
   * Ancestor or reply in a thread. The video plays muted and keeps a
   * speaker, so sound can come on without opening the full page.
   */
  videoSoundControl?: boolean;
  /** Hide photo / video / cover — used when the film already sits above. */
  hideMedia?: boolean;
  /** Detail opened with `?media=unmute` — resume video with sound. */
  mediaUnmuted?: boolean;
  /** Collage tile index to unmute (`?mi=`). */
  mediaResumeIndex?: number;
}

/** Compact inset preview of the post this one quotes. */
export interface PostCardQuoteProps {
  quotedPost?: PostRow;
  quotedAuthorProfile?: PostAuthorProfile;
  /** Click-through to the quoted post's own page. */
  quotedHref?: string;
  /** Tally for a quoted poll. Voting stays on the original. */
  quotedPollTally?: PollTally;
  /** Inner post when the quoted original is itself a quote. */
  nestedQuotedPost?: PostRow;
  nestedQuotedAuthorProfile?: PostAuthorProfile;
  nestedQuotedPollTally?: PollTally;
  /**
   * Home page already resolved this quote (hit or miss). A miss paints no
   * inset. Unset keeps the gray seat for feeds that still fill in later.
   */
  quoteSettled?: boolean;
}

interface PostCardProps
  extends PostCardEngagementProps,
    PostCardPollProps,
    PostCardMediaProps,
    PostCardQuoteProps {
  post: PostRow;
  actionHref?: string;
  authorProfile?: PostAuthorProfile;
  /** Extra classes, e.g. thread chain position modifiers. */
  className?: string;
  /**
   * Repost attribution — the card body IS the original post; this credits
   * the reposter with `You reposted` / `{name} reposted` above the card.
   */
  repostedBy?: { accountId: string; displayName?: string | null };
  /** Hide the `Replying to @x` context line (redundant inside thread tabs). */
  showRelationBadge?: boolean;
  /** Profile shells for reply / quote targets (`@{handle}` lines). */
  authorProfiles?: Record<string, PostAuthorProfile>;
  /** Show room under identity (guild “All” / thread root). */
  showChannel?: boolean;
  /** Prefer room title when `channel` is an id. */
  channelLabel?: string;
  /**
   * Mixed feeds (Home / hashtag): muted Users + guild name above the author.
   * Skip inside a guild room where context is already the guild.
   */
  showGuildAttribution?: boolean;
  /** Resolved guild display name when `showGuildAttribution` is on. */
  guildName?: string;
  /**
   * Feed this card was opened from. A guild feed skips the guild line the
   * screen already shows.
   */
  sheetContext?: ThreadSheetContext | null;
  /** Stack the ⋮ menu above a host sheet (media-face thread drawer). */
  menuZIndex?: number;
  /**
   * Open post / thread root: stacked name + @handle, full timestamp under
   * the body above engagement icons.
   */
  detailLayout?: boolean;
  /**
   * Permalink root only. Quiet `Signed by @actor` when a delegate signed
   * under this account. Feed, replies, and embedded sheets leave this off.
   */
  showActorAttribution?: boolean;
  /**
   * Feed-row open only. The painted row stays; this is the background
   * refetch's Edited / Deleted note on the detail time line.
   */
  rootRevisionLabel?: 'Edited' | 'Deleted' | null;
  /**
   * Open `actionHref` even for titled articles — thread tail “More from”
   * must not intercept onto Writing over this same conversation.
   */
  preferActionHref?: boolean;
  /**
   * This card is a post already above the one on screen. Opening it, or its
   * video / audio, returns to that post. It does not stack another sheet.
   */
  returnToPost?: boolean;
  /**
   * Direct replies already painted under this OP in a feed thread block.
   * Passed through on open so the sheet first frame matches the list.
   */
  openThreadSeedReplies?: PostRow[] | null;
  /** Opening-viewport rows load the avatar eagerly. */
  avatarPriority?: 'eager' | 'lazy';
}

export {
  HOME_FEED_COLD_SKELETON_FRAMES,
  PostRowSkeleton,
} from '@/features/home/post-skeleton';
export type { PostSkeletonFrame } from '@/features/home/post-skeleton';

async function fetchOwnedPostScarce(
  viewerAccountId: string,
  tokenId: string,
  collectionId: string,
  sourcePostPath: string
): Promise<OwnedScarceItem | null> {
  const byToken = tokenId
    ? await fetchOwnedScarceByTokenId(viewerAccountId, tokenId)
    : null;
  if (byToken) return byToken;
  const byCollection = collectionId
    ? await fetchOwnedScarceForCollection(viewerAccountId, collectionId)
    : null;
  return (
    byCollection ??
    fetchOwnedScarceForSourcePost(viewerAccountId, sourcePostPath)
  );
}

/** Shared fallback so the scarce-CTA bundle keeps a stable embed identity. */
const EMPTY_SCARCE_EMBED: PostScarceEmbed = {
  status: 'none',
  events: [],
};

function PostCardImpl({
  post,
  actionHref,
  authorProfile,
  className,
  repostedBy,
  quotedPost,
  quotedAuthorProfile,
  quotedHref,
  quotedPollTally,
  nestedQuotedPost,
  nestedQuotedAuthorProfile,
  nestedQuotedPollTally,
  quoteSettled = false,
  showRelationBadge = true,
  authorProfiles,
  showChannel = false,
  channelLabel,
  showGuildAttribution = false,
  guildName,
  engagement = EMPTY_POST_ENGAGEMENT,
  countsReady = true,
  reactionPending,
  savePending,
  sharePending,
  onToggleReaction,
  onToggleSave,
  onAmplifyConfirmed,
  onReply,
  onQuote,
  onRepost,
  onUndoRepost,
  pollTally,
  pollVotePending,
  onPollVote,
  mediaFocused = false,
  videoSoundControl = false,
  hideMedia = false,
  menuZIndex,
  mediaUnmuted = false,
  mediaResumeIndex = 0,
  detailLayout = false,
  showActorAttribution = false,
  rootRevisionLabel = null,
  preferActionHref = false,
  returnToPost = false,
  openThreadSeedReplies = null,
  sheetContext = null,
  avatarPriority = 'lazy',
}: PostCardProps) {
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const { openPostThread, openFeedRead, feedReadOpen } = usePostThreadLayer();
  const feedReadKey = postKey(post);
  const feedReadLive = useFeedReadOpen(feedReadKey);
  const ownerZ = usePostLayerOwnerZ();
  const actionZ = postLayerOverlayZ(ownerZ).sheet;
  const resolvedMenuZ =
    ownerZ == null ? menuZIndex : Math.max(menuZIndex ?? 0, actionZ);
  const interceptOpenNavigate = useCallback(
    (event: { preventDefault(): void }, href: string) => {
      // This card is already the open post. Its own thread hit must not
      // start another route load. A different link on the card still goes.
      if (detailLayout) {
        if (actionHref && href === actionHref) event.preventDefault();
        return;
      }
      if (!isAppPostSheetHref(href)) return;
      event.preventDefault();
      openPostThread({
        href,
        root: post,
        context: sheetContext,
        rootEngagement: engagement,
        seedReplies: openThreadSeedReplies,
        returnToPost,
      });
    },
    [
      actionHref,
      detailLayout,
      engagement,
      openPostThread,
      openThreadSeedReplies,
      post,
      returnToPost,
      sheetContext,
    ]
  );
  const interceptOpenHref = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) => {
      if (!isUnmodifiedPrimaryClick(event)) return;
      interceptOpenNavigate(
        {
          preventDefault: () => {
            event.preventDefault();
            event.stopPropagation();
          },
        },
        href
      );
    },
    [interceptOpenNavigate]
  );
  const { safeMode } = useViewerSafeMode();
  const [amplifyOpen, setAmplifyOpen] = useState(false);
  const [listScarceOpen, setListScarceOpen] = useState(false);
  const [buyScarceOpen, setBuyScarceOpen] = useState(false);
  const [bidScarceOpen, setBidScarceOpen] = useState(false);
  const [sellScarceOpen, setSellScarceOpen] = useState(false);
  const [transferScarceOpen, setTransferScarceOpen] = useState(false);
  const [ownedScarceByKey, setOwnedScarceByKey] = useState<{
    key: string;
    item: OwnedScarceItem | null;
  } | null>(null);
  const [feedMediumOpen, setFeedMediumOpen] = useState(false);
  const [coverPlayNonce, setCoverPlayNonce] = useState(0);
  const [mediumEpoch, setMediumEpoch] = useState(0);
  const [feedMediumMode, setFeedMediumMode] =
    useState<ScarceFeedMediumMode>('viewer');
  const [feedMediumCoverSvg, setFeedMediumCoverSvg] = useState<string | null>(
    null
  );
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const facePhotoIndexRef = useRef(0);
  const handleFacePhotoIndex = useCallback((next: number) => {
    facePhotoIndexRef.current = next;
  }, []);
  /** Tapped thumbnail the enlarge face zooms out of (still photos only). */
  const [photoZoomOrigin, setPhotoZoomOrigin] =
    useState<FeedPhotoZoomOrigin | null>(null);
  // Overlays mount on open and drop after leave — idle cards keep zero trees.
  const amplifySheet = useSheetMounted(amplifyOpen);
  const listScarceSheet = useSheetMounted(listScarceOpen);
  const buyScarceSheet = useSheetMounted(buyScarceOpen);
  const bidScarceSheet = useSheetMounted(bidScarceOpen);
  const transferScarceSheet = useSheetMounted(transferScarceOpen);
  const sellScarceSheet = useSheetMounted(sellScarceOpen);
  const feedMediumSheet = useSheetMounted(feedMediumOpen);
  const photoScreen = useSheetMounted(photoOpen);
  const [feedBookCoverSvg, setFeedBookCoverSvg] = useState<string | null>(null);
  /** Drop Read is up before writing meta lands — keep this card's fetch. */
  const [feedReadPending, setFeedReadPending] = useState(false);
  /** Chapters for a resale book, loaded with the card. */
  const [dropReadPack, setDropReadPack] = useState<DropReadAhead | null>(null);
  const dropReadTicket = useRef(0);
  const stackReadOwnedRef = useRef(false);
  /** Collection card already asked for writing. The open reader waits for that. */
  const dropReadAwaitingMeta = useRef(false);
  /** Article cover still when it isn’t already in post media. */
  const [enlargeOverride, setEnlargeOverride] = useState<
    PostMediaItem[] | null
  >(null);
  /** Reply on an open photo, drop, player, or writing — same thread drawer. */
  const [photoThreadOpen, setPhotoThreadOpen] = useState(false);
  const openPhotoThread = useCallback(() => {
    warmThreadOpen(postContentPath(post), post.groupId ? 'guild' : 'personal');
    if (post.groupId) warmGuildChannelTitles(post.groupId);
    setPhotoThreadOpen(true);
  }, [post]);
  const dismissPhotoThread = useCallback(() => {
    setPhotoThreadOpen(false);
  }, []);
  useEffect(
    () => onDismissReplyDrawers(dismissPhotoThread),
    [dismissPhotoThread]
  );
  const [menuForceEmbed, setMenuForceEmbed] = useState(false);
  const [cancelScarcePending, setCancelScarcePending] = useState(false);
  const isSelf =
    Boolean(viewerAccountId) &&
    accountIdsEqual(viewerAccountId!, post.accountId);
  const hasCollectionEmbed = Boolean(parsePostCollectionEmbed(post.value));
  const hasTokenEmbed = Boolean(parsePostTokenEmbed(post.value));
  const {
    rootRef: collectionEmbedRef,
    embed: collectionEmbed,
    playables: collectionPlayables,
    readables: collectionReadables,
    writingFormat: collectionWritingFormat,
    sourcePostPath: collectionSourcePostPath,
    writingMetaSettled: collectionWritingSettled,
    status: collectionEmbedStatus,
    bookPdf: collectionBookPdf,
    dropTitle: collectionDropTitle,
    retry: retryCollectionEmbed,
  } = usePostCollectionEmbed(post, {
    force: menuForceEmbed,
    // A drop Read opened before writing meta lands — keep this card's fetch.
    holdForWriting: feedReadPending,
  });
  // Token resale announce — mutually exclusive with collection + fromPost.
  const {
    rootRef: tokenEmbedRef,
    embed: tokenEmbed,
    dropTitle: tokenDropTitle,
    retry: retryTokenEmbed,
  } = usePostTokenEmbed(post, {
    enabled: !hasCollectionEmbed,
    force: menuForceEmbed,
  });
  // The page read seeds every card; opening ⋮ on an own post refreshes it.
  // Skip fromPost resolve when this post is a Drop / token reference embed.
  const {
    rootRef: scarceEmbedRef,
    embed: fromPostScarceEmbed,
    status: fromPostScarceStatus,
    retry: retryFromPostScarceEmbed,
  } = usePostScarceEmbed(post, {
    enabled: !hasCollectionEmbed && !hasTokenEmbed,
    force: menuForceEmbed,
  });
  const fetchedScarceEmbed = getScarceEmbedSeed(
    postScarceKey(post.accountId, post.postId)
  );
  const deleteEligible = personalPostDeleteEligible({
    isSelf,
    isConnected,
    post,
    scarceStatus: fromPostScarceStatus,
    scarceEmbedStatus: fetchedScarceEmbed?.status,
    scarceTokenId: fetchedScarceEmbed?.tokenId,
    scarceCollectionId: fetchedScarceEmbed?.collectionId,
    allowArticles: isArticlePost(post),
  });
  const removeEligible =
    isConnected &&
    !isSelf &&
    Boolean(post.groupId?.trim()) &&
    personalPostDeleteEligible({
      isSelf: true,
      isConnected,
      post,
      scarceStatus: fromPostScarceStatus,
      scarceEmbedStatus: fetchedScarceEmbed?.status,
      scarceTokenId: fetchedScarceEmbed?.tokenId,
      scarceCollectionId: fetchedScarceEmbed?.collectionId,
    });
  const [, setDeleteErrorEpoch] = useState(0);
  const deleteError = peekPersonalPostDeleteFailure(post);
  useEffect(() => {
    return subscribePersonalPostDeleteFailed((failed) => {
      if (postKey(failed) !== postKey(post)) return;
      setDeleteErrorEpoch((value) => value + 1);
    });
  }, [post]);
  const scarceEmbed = collectionEmbed ?? tokenEmbed ?? fromPostScarceEmbed;
  const articleRef = useRef<HTMLElement | null>(null);
  const scarceEmbedMergedRef = (node: HTMLElement | null) => {
    articleRef.current = node;
    scarceEmbedRef.current = node;
    collectionEmbedRef.current = node;
    tokenEmbedRef.current = node;
  };
  const retryScarceEmbed = () => {
    retryCollectionEmbed();
    retryTokenEmbed();
    retryFromPostScarceEmbed();
  };
  const sourcePostPath = `${post.accountId}/post/${post.postId}`;
  const scarceTokenId = scarceEmbed?.tokenId?.trim() || '';
  const scarceCollectionId =
    scarceEmbed?.collectionId?.trim() ||
    scarceEmbed?.latest?.collectionId?.trim() ||
    '';
  const ownershipKey =
    viewerAccountId &&
    scarceEmbed &&
    scarceEmbed.status !== 'none' &&
    (scarceTokenId || scarceCollectionId || sourcePostPath)
      ? `${viewerAccountId}|${sourcePostPath}|${scarceTokenId}|${scarceCollectionId}`
      : null;

  // Same near-viewport gate as scarce embed — ownership RPC stays off for
  // overscan-mounted cards until the reader is close (or self/menu force).
  const [ownershipSeen, setOwnershipSeen] = useState(false);
  const ownershipForced = Boolean(ownershipKey) && (isSelf || menuForceEmbed);
  if (ownershipSeen && !ownershipKey) setOwnershipSeen(false);
  if (!ownershipSeen && ownershipForced) setOwnershipSeen(true);
  const ownershipNear = ownershipSeen || ownershipForced;
  useEffect(() => {
    if (!ownershipKey || ownershipForced) return;
    const node = articleRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      const timer = window.setTimeout(() => setOwnershipSeen(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setOwnershipSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px 0px', threshold: 0.01 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ownershipKey, ownershipForced]);

  // Resolve owned edition so holders can Sell from the post (same as Mines).
  useEffect(() => {
    if (!ownershipKey || !viewerAccountId || !ownershipNear) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    let cancelled = false;
    void fetchOwnedPostScarce(
      viewerAccountId,
      scarceTokenId,
      scarceCollectionId,
      sourcePostPath
    )
      .catch(() => null)
      .then((item) => {
        if (!cancelled) setOwnedScarceByKey({ key: ownershipKey, item });
      });
    return () => {
      cancelled = true;
    };
  }, [
    ownershipKey,
    ownershipNear,
    viewerAccountId,
    scarceTokenId,
    scarceCollectionId,
    sourcePostPath,
  ]);

  const ownedScarceItem =
    ownershipKey && ownedScarceByKey?.key === ownershipKey
      ? ownedScarceByKey.item
      : null;
  const canSellScarce =
    isConnected &&
    ownedScarceItem != null &&
    ownedScarceItem.listingKind == null;
  const canTransferScarce =
    isConnected &&
    ownedScarceItem != null &&
    ownedScarceCanTransfer(ownedScarceItem);
  const sellListedScarce =
    isConnected &&
    ownedScarceItem != null &&
    ownedScarceItem.listingKind != null;
  const postTransferItems = useMemo(
    () => (ownedScarceItem && canTransferScarce ? [ownedScarceItem] : []),
    [canTransferScarce, ownedScarceItem]
  );
  const postTransferCopies = useScarceTransferCopies({
    items: postTransferItems,
    ownerAccountId: viewerAccountId,
  });

  const refreshOwnedScarce = useCallback(
    (gone?: {
      tokenIds: readonly string[];
      collectionIds?: readonly string[];
    }) => {
      if (!viewerAccountId) return;
      refreshOwnedHoldings(viewerAccountId, {
        goneTokenIds: gone?.tokenIds,
        collectionIds: gone?.collectionIds,
      });
      if (!ownershipKey) return;
      fetchOwnedPostScarce(
        viewerAccountId,
        scarceTokenId,
        scarceCollectionId,
        sourcePostPath
      ).then(
        (item) => setOwnedScarceByKey({ key: ownershipKey, item }),
        () => undefined
      );
    },
    [
      ownershipKey,
      viewerAccountId,
      scarceTokenId,
      scarceCollectionId,
      sourcePostPath,
    ]
  );

  // Show Create Drop as soon as we don't know of an active listing. Waiting
  // on `ready` made the menu feel broken on own posts while indexer/contract
  // checks ran. Optimistic ledger + reconcile still flip to Cancel once
  // a listing is confirmed. Collection-reference posts are not listable
  // from the post (they point at an existing Drop / edition).
  const isRepostShell = isRepostRefType(post.refType);
  const canListScarce =
    isConnected &&
    isSelf &&
    !isRepostShell &&
    !hasCollectionEmbed &&
    !ownedScarceItem &&
    scarceEmbedAllowsNewDrop(scarceEmbed);
  const canCancelScarce =
    isConnected &&
    isSelf &&
    !isRepostShell &&
    !hasCollectionEmbed &&
    canCancelPostScarce(scarceEmbed);

  async function handleCancelScarce() {
    if (!scarceEmbed || cancelScarcePending) return;
    setCancelScarcePending(true);
    try {
      const { accountId, wallet } = await getClient();
      const response = await cancelPostScarceListing(
        accountId,
        wallet,
        scarceEmbed
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.cancelingScarceListing,
        successMessage: txToastSuccess.scarceListingCanceled,
        failureMessage: txToastError.cancelScarceListingFailed,
      });
      if (!confirmed) return;
      invalidateLiveListingsCache(post.accountId);
      setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
        status: 'none',
        events: [],
      });
      retryScarceEmbed();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure(txToastError.cancelScarceListingFailed),
      });
    } finally {
      setCancelScarcePending(false);
    }
  }

  const text = parsePostText(post.value);
  const article = parseArticleSnapshot(post.value);
  const openFeedPostReaderRef = useRef<
    (next?: {
      essay?: PostRow | null;
      book?: boolean;
      coverSvg?: string | null;
    }) => void
  >(() => {});
  useEffect(() => {
    if (!article) return;
    if (consumeEssayReopen(post.accountId, post.postId)) {
      openFeedPostReaderRef.current();
    }
  }, [article, post.accountId, post.postId]);
  const articleHref = article
    ? writingArticlePath(post.accountId, post.postId)
    : null;
  const openHref = resolvePostCardOpenHref({
    articleHref,
    actionHref,
    detailLayout,
    preferActionHref,
  });
  useEffect(() => {
    // The opened post is already on screen. Feed and guild rows warm on a
    // press so the reply page is in flight before the click.
    if (detailLayout || !openHref) return;
    const node = articleRef.current;
    if (!node) return;
    const path = postContentPath(post);
    const surface = post.groupId ? 'guild' : 'personal';
    let cancelPress = () => {};
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      if (!pointerOpensThisPost(event.target)) return;
      cancelPress();
      cancelPress = onPressIntent(event, () => {
        void warmThreadOpen(path, surface);
        if (post.groupId) warmGuildChannelTitles(post.groupId);
      });
    };
    node.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      cancelPress();
      node.removeEventListener('pointerdown', onPointerDown);
    };
  }, [detailLayout, openHref, post]);
  const readHref = preferActionHref ? openHref : articleHref;
  const labels = parsePostContentLabels(post.value);
  const poll = parsePostPollEmbed(post.value);
  const dropPaint = parseDropPaintSnapshot(post.value);
  const mediaItems = parsePostMedia(post.value);
  const hasMedia = mediaItems.length > 0;
  const visualMedia = postVisualMedia(mediaItems);
  const enlargePhotos = enlargeOverride ?? visualMedia;
  const enlargeHasVideo = enlargePhotos.some((item) =>
    isRenderablePostVideo(item)
  );
  const enlargeHasPhoto = enlargePhotos.some(
    (item) => !isRenderablePostVideo(item)
  );
  const enlargeTitle =
    enlargeHasVideo && enlargeHasPhoto
      ? 'Media'
      : enlargeHasVideo
        ? 'Video'
        : 'Photo';
  const photoCaption = text.trim() || null;
  const photoCover = postScarceCoverImage(post);
  const scarceCoverUrl =
    scarceEmbed?.mediaUrl?.trim() || dropPaint?.mediaUrl?.trim() || null;
  const articleCover = article
    ? resolveArticleCover({
        value: post.value,
        scarceMediaUrl: scarceCoverUrl,
        scarceCardBg: scarceEmbed?.cardBg ?? null,
      })
    : null;
  const showScarceArt =
    !article &&
    !photoCover &&
    Boolean(scarceEmbed) &&
    (scarceEmbed?.status === 'lazy_listing' ||
      scarceEmbed?.status === 'drop' ||
      scarceEmbed?.status === 'listed' ||
      scarceEmbed?.status === 'sold' ||
      scarceEmbed?.status === 'auction' ||
      scarceEmbed?.status === 'minted');
  /** Sync drop paint / embed refs without live art yet — hold the 300² jacket. */
  const scarceArtSeat =
    !article &&
    !photoCover &&
    mediaItems.length === 0 &&
    !showScarceArt &&
    (Boolean(dropPaint) || hasCollectionEmbed || hasTokenEmbed);
  const scarceCtaPhase = scarcePostCtaPhase({
    isRepostShell,
    embed: scarceEmbed,
    hasDropPaint: Boolean(dropPaint),
    hasCollectionEmbed,
    hasTokenEmbed,
    fetchSettled: scarceEmbedFetchSettled(
      postScarceKey(post.accountId, post.postId)
    ),
  });
  const scarceCtaLive = scarceCtaPhase === 'live';
  const scarceCtaSeat = scarceCtaPhase === 'pending';
  const articleIssuedAt = indexerTimestampMs(post.blockTimestamp);
  const postAudio = postScarceAudio(post);
  const postPlayables: ScarcePlayableMedia[] = postAudio?.url
    ? [
        {
          url: postAudio.url,
          mime: postAudio.mime || 'audio/mpeg',
          ...(postAudio.cid ? { cid: postAudio.cid } : {}),
        },
      ]
    : [];
  const listenPlayables =
    collectionPlayables.length > 0 ? collectionPlayables : postPlayables;
  const canHydrateAudio =
    Boolean(scarceEmbed?.collectionId?.trim()) ||
    Boolean(scarceEmbed?.tokenId?.trim());
  const dropHasPlayable = listenPlayables.length > 0;
  const showDropListen =
    postDropIsPlayable(scarceEmbed, {
      hasPlayable: dropHasPlayable,
    }) ||
    (postDropIsPlayable(scarceEmbed) && canHydrateAudio);
  const showDropRead =
    collectionReadables.length > 0 ||
    Boolean(collectionBookPdf) ||
    (postDropIsReadable(scarceEmbed) &&
      Boolean(scarceEmbed?.collectionId?.trim()));
  const dropReadables =
    collectionReadables.length > 0
      ? collectionReadables
      : (dropReadPack?.readables ?? []);
  const dropBookPdf = collectionBookPdf ?? dropReadPack?.bookPdf ?? null;
  const dropWritingFormat =
    collectionWritingFormat ?? dropReadPack?.writingFormat ?? null;
  const dropListenTitle =
    tokenDropTitle?.trim() ||
    collectionDropTitle?.trim() ||
    dropPaint?.title?.trim() ||
    postAudio?.alt?.trim() ||
    (postPlayables.length > 0 ? 'Audio' : 'Drop');
  const openFeedMedium = (
    mode: ScarceFeedMediumMode,
    coverSvg: string | null = null
  ) => {
    if (revealOpenMediaFace(post.accountId, post.postId)) return;
    const stuck =
      feedMediumOpen &&
      feedMediumMode === mode &&
      !hasReachableMediaFace(post.accountId, post.postId);
    const already = feedMediumOpen && feedMediumMode === mode && !stuck;
    setMediaFacesYielded(false);
    setFeedMediumMode(mode);
    setFeedMediumCoverSvg(coverSvg);
    setFeedMediumOpen(true);
    if (stuck) {
      setMediumEpoch((epoch) => epoch + 1);
      return;
    }
    if (!already) return;
    setCoverPlayNonce((n) => n + 1);
  };
  /** Listed writing Drop face — cover stays card-sized. */
  const articleHasScarceFace =
    Boolean(article) &&
    Boolean(scarceEmbed) &&
    (scarceEmbed?.status === 'lazy_listing' ||
      scarceEmbed?.status === 'drop' ||
      scarceEmbed?.status === 'listed' ||
      scarceEmbed?.status === 'sold' ||
      scarceEmbed?.status === 'auction' ||
      scarceEmbed?.status === 'minted');
  const articleUsesDocumentReader =
    Boolean(article) && !isWritingFolioFormat(collectionWritingFormat);
  /**
   * Read and the drop cover, from the feed:
   * the post reader, with this post's controls.
   * - Essay on this post → that essay
   * - Shared listed article → that essay, this post's footer
   * - Book / Issue → those pages, this post's footer
   * The drop page keeps its own reader.
   */
  const feedReadBook = (coverSvg: string | null): FeedReadBook => ({
    title: dropListenTitle,
    cover: scarceCoverUrl,
    coverSvg,
    collectionId: scarceEmbed?.collectionId?.trim() || '',
    creatorId: scarceEmbed?.creatorId ?? post.accountId,
    sourcePostPath:
      collectionSourcePostPath ?? dropPaint?.sourcePostPath ?? null,
    readables: dropReadables,
    bookPdf: dropBookPdf,
    writingFormat: dropWritingFormat,
  });
  const openFeedReadShell = () => {
    const opened = openFeedRead({
      post,
      body: post,
      holding: true,
      documentTitle: dropListenTitle,
      book: null,
    });
    if (opened) stackReadOwnedRef.current = true;
  };
  const seedDetailFeedReadBridgeRef = useRef<() => void>(() => {});
  const openFeedPostReader = (next?: {
    essay?: PostRow | null;
    book?: boolean;
    coverSvg?: string | null;
  }) => {
    dropReadAwaitingMeta.current = false;
    setFeedReadPending(false);
    setFeedBookCoverSvg(next?.coverSvg ?? null);
    seedDetailFeedReadBridgeRef.current();
    const opened = openFeedRead({
      post,
      body: next?.essay ?? post,
      holding: false,
      documentTitle: next?.book ? dropListenTitle : null,
      book: next?.book ? feedReadBook(next.coverSvg ?? null) : null,
    });
    if (opened) stackReadOwnedRef.current = true;
  };
  useLayoutEffect(() => {
    openFeedPostReaderRef.current = openFeedPostReader;
  });
  const applyDropRead = (
    writingFormat: typeof collectionWritingFormat,
    sourcePostPath: string | null,
    coverSvg: string | null,
    ticket: number
  ) => {
    if (
      !feedReadLateResultApplies({
        ticket,
        currentTicket: dropReadTicket.current,
        stackOwned: stackReadOwnedRef.current,
        openKey: readOpenFeedReadKey(),
        postKey: postKey(post),
      })
    ) {
      return;
    }
    const target = resolveDropReadTarget({
      articleOnPost: Boolean(article),
      writingFormat,
      sourcePostPath,
    });
    if (target.kind === 'self') {
      openFeedPostReader();
      return;
    }
    if (target.kind === 'folio') {
      openFeedPostReader({ book: true, coverSvg });
      return;
    }
    setFeedReadPending(true);
    openFeedReadShell();
    void (async () => {
      try {
        const essay = await fetchPersonalPost({
          author: target.author,
          postId: target.postId,
        });
        if (
          !feedReadLateResultApplies({
            ticket,
            currentTicket: dropReadTicket.current,
            stackOwned: stackReadOwnedRef.current,
            openKey: readOpenFeedReadKey(),
            postKey: postKey(post),
          })
        ) {
          return;
        }
        if (essay && isArticlePost(essay)) {
          openFeedPostReader({ essay, coverSvg });
          return;
        }
      } catch {
        /* book pages below */
      }
      if (
        !feedReadLateResultApplies({
          ticket,
          currentTicket: dropReadTicket.current,
          stackOwned: stackReadOwnedRef.current,
          openKey: readOpenFeedReadKey(),
          postKey: postKey(post),
        })
      ) {
        return;
      }
      openFeedPostReader({ book: true, coverSvg });
    })();
  };
  const finishDropReadRef = useRef<
    (
      ahead: DropReadAhead | null,
      coverSvg: string | null,
      ticket: number
    ) => void
  >(() => {});
  const finishDropRead = (
    ahead: DropReadAhead | null,
    coverSvg: string | null,
    ticket: number
  ) => {
    if (
      !feedReadLateResultApplies({
        ticket,
        currentTicket: dropReadTicket.current,
        stackOwned: stackReadOwnedRef.current,
        openKey: readOpenFeedReadKey(),
        postKey: postKey(post),
      })
    ) {
      return;
    }
    if (ahead?.essay) {
      setDropReadPack(null);
      openFeedPostReader({ essay: ahead.essay, coverSvg });
      return;
    }
    if (ahead && (ahead.readables.length > 0 || ahead.bookPdf)) {
      setDropReadPack(ahead);
    }
    applyDropRead(
      ahead?.writingFormat ?? collectionWritingFormat,
      ahead?.sourcePostPath ??
        (collectionWritingSettled ? collectionSourcePostPath : null) ??
        dropPaint?.sourcePostPath ??
        null,
      coverSvg,
      ticket
    );
  };
  useLayoutEffect(() => {
    finishDropReadRef.current = finishDropRead;
  });
  /**
   * Cover and Read share this. If the card already loaded the essay,
   * the page opens with it. Otherwise the shell is up and that same
   * load paints the page once.
   */
  const openDropWriting = (coverSvg: string | null = null) => {
    const ticket = ++dropReadTicket.current;

    if (article && !isWritingFolioFormat(collectionWritingFormat)) {
      openFeedPostReader();
      return;
    }

    const collectionId = scarceEmbed?.collectionId?.trim() || '';
    const ahead = collectionId ? peekDropRead(collectionId) : null;
    if (ahead) {
      finishDropReadRef.current(ahead, coverSvg, ticket);
      return;
    }

    setFeedBookCoverSvg(coverSvg);
    setFeedReadPending(true);
    openFeedReadShell();

    if (!collectionId) {
      finishDropReadRef.current(null, coverSvg, ticket);
      return;
    }

    if (
      hasCollectionEmbed &&
      !collectionWritingSettled &&
      collectionEmbedStatus !== 'error'
    ) {
      dropReadAwaitingMeta.current = true;
      return;
    }

    const meta = collectionWritingSettled
      ? {
          writingFormat: collectionWritingFormat,
          sourcePostPath:
            collectionSourcePostPath ?? dropPaint?.sourcePostPath ?? null,
        }
      : null;
    void prefetchDropRead({ collectionId, meta })
      .then((next) => {
        finishDropReadRef.current(next, coverSvg, ticket);
      })
      .catch(() => {
        finishDropReadRef.current(null, coverSvg, ticket);
      });
  };
  const feedReadOnStack = feedReadOpen(feedReadKey);
  const feedReadWasOnStackRef = useRef(false);
  useEffect(() => {
    if (feedReadOnStack) {
      feedReadWasOnStackRef.current = true;
      return;
    }
    if (!feedReadWasOnStackRef.current) return;
    feedReadWasOnStackRef.current = false;
    stackReadOwnedRef.current = false;
    dropReadTicket.current += 1;
    dropReadAwaitingMeta.current = false;
    setFeedReadPending(false);
    setFeedBookCoverSvg(null);
    setDropReadPack(null);
    setPhotoThreadOpen(false);
  }, [feedReadOnStack]);
  useEffect(() => {
    if (
      !feedReadResumeDue({
        articleOpen: false,
        feedReadLive: feedReadOnStack,
        awaitingMeta: dropReadAwaitingMeta.current,
      })
    ) {
      return;
    }
    if (!collectionWritingSettled && collectionEmbedStatus !== 'error') return;
    const ticket = dropReadTicket.current;
    const coverSvg = feedBookCoverSvg;
    const collectionId = scarceEmbed?.collectionId?.trim() || '';
    dropReadAwaitingMeta.current = false;
    if (!collectionId) {
      finishDropReadRef.current(null, coverSvg, ticket);
      return;
    }
    void prefetchDropRead({
      collectionId,
      meta: collectionWritingSettled
        ? {
            writingFormat: collectionWritingFormat,
            sourcePostPath:
              collectionSourcePostPath ?? dropPaint?.sourcePostPath ?? null,
          }
        : null,
    })
      .then((ahead) => {
        finishDropReadRef.current(ahead, coverSvg, ticket);
      })
      .catch(() => {
        finishDropReadRef.current(null, coverSvg, ticket);
      });
  }, [
    feedReadOnStack,
    collectionEmbedStatus,
    collectionSourcePostPath,
    collectionWritingFormat,
    collectionWritingSettled,
    dropPaint?.sourcePostPath,
    feedBookCoverSvg,
    scarceEmbed?.collectionId,
  ]);
  useEffect(() => {
    const collectionId = scarceEmbed?.collectionId?.trim() || '';
    if (!collectionId) return;
    if (article && !isWritingFolioFormat(collectionWritingFormat)) return;
    if (hasCollectionEmbed) {
      if (!collectionWritingSettled) return;
      const target = resolveDropReadTarget({
        articleOnPost: Boolean(article),
        writingFormat: collectionWritingFormat,
        sourcePostPath:
          collectionSourcePostPath ?? dropPaint?.sourcePostPath ?? null,
      });
      if (target.kind !== 'source') return;
      void prefetchDropRead({
        collectionId,
        meta: {
          writingFormat: collectionWritingFormat,
          sourcePostPath:
            collectionSourcePostPath ?? dropPaint?.sourcePostPath ?? null,
        },
      }).catch(() => {});
      return;
    }
    if (!postDropIsReadable(scarceEmbed)) return;
    void prefetchDropRead({ collectionId, meta: null }).catch(() => {});
  }, [
    article,
    collectionSourcePostPath,
    collectionWritingFormat,
    collectionWritingSettled,
    dropPaint?.sourcePostPath,
    hasCollectionEmbed,
    scarceEmbed,
  ]);
  const activateArticleCover = () => {
    if (articleUsesDocumentReader) {
      openFeedPostReader();
      return;
    }
    if (articleHasScarceFace) {
      const mode = resolveScarceFeedMediumMode(
        scarceEmbed?.mediumKind ?? dropPaint?.mediumKind,
        { hasPlayable: listenPlayables.length > 0 }
      );
      if (mode === 'audio') {
        openFeedMedium('audio');
        return;
      }
      openDropWriting();
      return;
    }
    if (!article) return;
    openFeedPostReader();
  };
  const articleCoverActivatable = Boolean(article && articleCover);

  const name = displayName(post.accountId, authorProfile?.displayName);
  const relationContext = showRelationBadge
    ? postRelationContext(post, {
        viewerAccountId,
        authorName: name,
      })
    : null;
  const relationTargetProfileName =
    relationContext && relationContext.kind !== 'repost'
      ? (authorProfiles?.[relationContext.handle]?.displayName ?? null)
      : null;
  const profileHref = portfolioPath(post.accountId);
  const shareHref = openHref ?? actionHref ?? postThreadPath(post);
  const guildId = post.groupId?.trim() || null;
  const guildLabel =
    showGuildAttribution && guildId ? guildName?.trim() || guildId : null;
  const guildHref = guildId ? guildPath(guildId) : null;
  const detailTimestampIso = detailLayout
    ? postTimestampIso(post.blockTimestamp)
    : undefined;
  const delegateActorId =
    detailLayout && showActorAttribution
      ? delegatedPostActorId(post.actorId, post.accountId)
      : null;
  const repostedByLabel = repostedBy
    ? viewerAccountId && accountIdsEqual(viewerAccountId, repostedBy.accountId)
      ? 'You reposted'
      : `${displayName(repostedBy.accountId, repostedBy.displayName ?? undefined)} reposted`
    : null;
  const cardClassName = [
    'post-card',
    // No rise-in here: feed skeletons morph in-place; translating up reads as content jump.
    // Detail root has no hit layer — keep openable only when a real open link mounts.
    openHref && !detailLayout ? 'post-card--openable' : '',
    detailLayout ? 'post-card--detail' : '',
    repostedBy ? 'post-card--reposted' : '',
    article ? 'post-card--article' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  /*
   * Bundle the props drilled to repeated children so memoized rows/menus
   * skip shell re-renders they don't care about (sheet opens, photo nav).
   */
  const openAmplify = useCallback(() => setAmplifyOpen(true), []);
  const openListScarce = useCallback(() => setListScarceOpen(true), []);
  const openSellScarce = useCallback(() => setSellScarceOpen(true), []);
  const openTransferScarce = useCallback(() => setTransferScarceOpen(true), []);
  const openBuyScarce = useCallback(() => setBuyScarceOpen(true), []);
  const openBidScarce = useCallback(() => setBidScarceOpen(true), []);
  // handleCancelScarce re-identifies per render; the menu only fires it on
  // interaction, so a ref trampoline keeps the bundle stable.
  const cancelScarceRef = useRef(handleCancelScarce);
  useEffect(() => {
    cancelScarceRef.current = handleCancelScarce;
  });
  const cancelScarceFromMenu = useCallback(() => {
    void cancelScarceRef.current();
  }, []);
  const handleMenuOpen = useCallback(() => {
    if (isSelf || post.groupId?.trim()) setMenuForceEmbed(true);
  }, [isSelf, post.groupId]);
  // Overlay rows close their own sheet before running the shared action.
  const photoQuote = useCallback(
    (target: PostRow) => {
      setPhotoOpen(false);
      onQuote?.(target);
    },
    [onQuote]
  );
  const photoRepost = useCallback(
    (target: PostRow) => {
      setPhotoOpen(false);
      onRepost?.(target);
    },
    [onRepost]
  );
  const photoUndoRepost = useCallback(
    (target: PostRow) => {
      setPhotoOpen(false);
      onUndoRepost?.(target);
    },
    [onUndoRepost]
  );
  const mediumQuote = useCallback(
    (target: PostRow) => {
      setFeedMediumOpen(false);
      onQuote?.(target);
    },
    [onQuote]
  );
  const mediumRepost = useCallback(
    (target: PostRow) => {
      setFeedMediumOpen(false);
      onRepost?.(target);
    },
    [onRepost]
  );
  const mediumUndoRepost = useCallback(
    (target: PostRow) => {
      setFeedMediumOpen(false);
      onUndoRepost?.(target);
    },
    [onUndoRepost]
  );

  const engagementActions = useMemo<
    Omit<PostEngagementRowBaseProps, 'engagement'>
  >(
    () => ({
      post,
      reactionPending,
      savePending,
      sharePending,
      onReply,
      onQuote,
      onRepost,
      onUndoRepost,
      onToggleReaction,
      onToggleSave,
    }),
    [
      post,
      reactionPending,
      savePending,
      sharePending,
      onReply,
      onQuote,
      onRepost,
      onUndoRepost,
      onToggleReaction,
      onToggleSave,
    ]
  );

  // Paint title is on the post from first paint — never wait on catalog fetch
  // or the Drop place seeds collectionId as the visible title.
  const scarceDropTitle =
    collectionDropTitle?.trim() ||
    tokenDropTitle?.trim() ||
    dropPaint?.title?.trim() ||
    null;
  // Same as Drops list: pass the painted author face when they are the creator.
  const scarceDropCreatorId = scarceEmbed?.creatorId?.trim() || post.accountId;
  const scarceDropCreator = useMemo(() => {
    if (
      !authorProfile ||
      !accountIdsEqual(scarceDropCreatorId, post.accountId) ||
      !(authorProfile.displayName?.trim() || authorProfile.avatarUrl?.trim())
    ) {
      return null;
    }
    return {
      displayName: authorProfile.displayName?.trim() || null,
      avatarUrl: authorProfile.avatarUrl?.trim() || null,
    };
  }, [authorProfile, post.accountId, scarceDropCreatorId]);
  const scarceCtaActions = useMemo<PostScarceCtaActionProps>(
    () => ({
      embed: scarceEmbed ?? EMPTY_SCARCE_EMBED,
      isAuthor: isSelf,
      authorAccountId: scarceEmbed?.creatorId?.trim() || post.accountId,
      dropTitle: scarceDropTitle,
      dropCreator: scarceDropCreator,
      canSell: canSellScarce,
      onSell: openSellScarce,
      canTransfer: canTransferScarce,
      onTransfer: openTransferScarce,
      sellListed: sellListedScarce,
      alreadyOwnsEdition: Boolean(ownedScarceItem),
      onBuy: openBuyScarce,
      onBid: openBidScarce,
    }),
    [
      scarceEmbed,
      isSelf,
      post.accountId,
      scarceDropTitle,
      scarceDropCreator,
      canSellScarce,
      openSellScarce,
      canTransferScarce,
      openTransferScarce,
      sellListedScarce,
      ownedScarceItem,
      openBuyScarce,
      openBidScarce,
    ]
  );
  const feedReadCommerce = useMemo(
    () =>
      scarceCtaLive ? (
        <PostScarceCta {...scarceCtaActions} />
      ) : scarceCtaSeat ? (
        <PostScarceCtaPending />
      ) : null,
    [scarceCtaActions, scarceCtaLive, scarceCtaSeat]
  );
  // Covered feed card owns the live reader footer. Thread-root detail must
  // not publish continuously — the feed Read reply pane mounts the same post
  // key and unstable commerce nodes would loop (max update depth). Cover /
  // Read more from detail seeds once via seedDetailFeedReadBridgeRef.
  const seedDetailFeedReadBridge = () => {
    if (!detailLayout) return;
    publishFeedReadBridge(
      {
        key: feedReadKey,
        authorProfile,
        engagement,
        countsReady,
        reactionPending,
        savePending,
        sharePending,
        shareHref,
        shareTitle: name,
        onQuote,
        onRepost,
        onUndoRepost,
        onToggleReaction,
        onToggleSave,
        onAmplify: openAmplify,
        commerce: feedReadCommerce,
      },
      'detail'
    );
  };
  useLayoutEffect(() => {
    seedDetailFeedReadBridgeRef.current = seedDetailFeedReadBridge;
  });
  useLayoutEffect(() => {
    if (detailLayout || !feedReadLive) return;
    publishFeedReadBridge(
      {
        key: feedReadKey,
        authorProfile,
        engagement,
        countsReady,
        reactionPending,
        savePending,
        sharePending,
        shareHref,
        shareTitle: name,
        onQuote,
        onRepost,
        onUndoRepost,
        onToggleReaction,
        onToggleSave,
        onAmplify: openAmplify,
        commerce: feedReadCommerce,
      },
      'feed'
    );
  }, [
    authorProfile,
    countsReady,
    detailLayout,
    engagement,
    feedReadCommerce,
    feedReadKey,
    feedReadLive,
    name,
    onQuote,
    onRepost,
    onToggleReaction,
    onToggleSave,
    onUndoRepost,
    openAmplify,
    reactionPending,
    savePending,
    shareHref,
    sharePending,
  ]);
  useLayoutEffect(
    () => () => {
      if (detailLayout) return;
      clearFeedReadBridge(feedReadKey);
    },
    [detailLayout, feedReadKey]
  );

  const menuPostProps = useMemo<PostCardMenuPostProps>(
    () => ({
      href: shareHref,
      postId: post.postId,
      receiptId: post.receiptId,
      accountId: post.accountId,
      authorProfile,
      canCreateDrop: canListScarce,
      onCreateDrop: openListScarce,
      canCancelScarce,
      onCancelScarce: cancelScarceFromMenu,
      cancelScarcePending,
      deleteEligible,
      removeEligible,
      deletePost: post,
      allowArticleDelete: isArticlePost(post),
    }),
    [
      shareHref,
      post.postId,
      post.receiptId,
      post.accountId,
      authorProfile,
      canListScarce,
      openListScarce,
      canCancelScarce,
      cancelScarceFromMenu,
      cancelScarcePending,
      deleteEligible,
      removeEligible,
      post,
    ]
  );

  const mediaPeekIdentity = (
    <div className="feed-photo-caption-identity-row">
      <Link
        href={profileHref}
        className="os-media-face-identity"
        scroll={false}
        aria-label={`View ${name}'s profile`}
        onClick={() => {
          setPhotoOpen(false);
          setFeedMediumOpen(false);
          setPhotoThreadOpen(false);
        }}
      >
        <AccountAvatar
          accountId={post.accountId}
          kind={authorProfile?.kind}
          src={authorProfile?.avatarUrl ?? null}
          fallbackInitial={name}
          size="lg"
          className="post-card-avatar"
          priority={avatarPriority}
        />
        <span className="os-media-face-identity-copy">
          <span className="os-media-face-identity-name-row">
            <span className="os-media-face-identity-name">{name}</span>
            <ProtocolNameTrailing accountId={post.accountId} />
          </span>
          <span className="os-media-face-identity-handle">
            @{post.accountId}
          </span>
        </span>
      </Link>
      {!isSelf &&
      (photoOpen || (feedMediumOpen && feedMediumMode === 'audio')) ? (
        <PostPeekStandButton
          accountId={post.accountId}
          name={name}
          authorProfile={authorProfile}
        />
      ) : null}
    </div>
  );

  return (
    <article
      className={cardClassName}
      ref={scarceEmbedMergedRef}
      data-post-card={feedReadKey}
    >
      {/* Detail root is already the open post — no self hit. Share still uses openHref. */}
      {openHref && !detailLayout ? (
        <Link
          href={openHref}
          className="post-card-hit"
          scroll={false}
          prefetch={false}
          onClick={(event) => interceptOpenHref(event, openHref)}
          onNavigate={(event) => interceptOpenNavigate(event, openHref)}
          aria-label="Open post"
        />
      ) : null}
      {repostedBy && repostedByLabel ? (
        <Link
          href={portfolioPath(repostedBy.accountId)}
          className="post-card-repost-line"
          scroll={false}
          onClick={(event) => event.stopPropagation()}
        >
          <RepeatIcon className="post-card-repost-line-icon" aria-hidden />
          {repostedByLabel}
        </Link>
      ) : null}
      <div className="post-card-copy">
        <header className="post-card-header">
          <div className="post-card-header-stack">
            {guildLabel && guildHref ? (
              <Link
                href={guildHref}
                className="post-card-guild"
                scroll={false}
                onClick={(event) => event.stopPropagation()}
              >
                <UsersFillIcon className="post-card-guild-icon" aria-hidden />
                <span className="post-card-guild-name">{guildLabel}</span>
              </Link>
            ) : null}
            <PostIdentityMeta
              name={name}
              accountId={post.accountId}
              avatar={
                <span className="post-card-avatar-link">
                  <AccountAvatar
                    accountId={post.accountId}
                    kind={authorProfile?.kind}
                    src={authorProfile?.avatarUrl ?? null}
                    fallbackInitial={name}
                    size="lg"
                    className="post-card-avatar"
                    priority={avatarPriority}
                  />
                </span>
              }
              timestamp={detailLayout ? undefined : post.blockTimestamp}
              timeHref={detailLayout ? undefined : (openHref ?? undefined)}
              onTimeClick={
                openHref
                  ? (event) => interceptOpenHref(event, openHref)
                  : undefined
              }
              onTimeNavigate={
                openHref
                  ? (event) => interceptOpenNavigate(event, openHref)
                  : undefined
              }
              authorHref={profileHref}
              layout={detailLayout ? 'stacked' : 'inline'}
              channel={
                showChannel
                  ? channelLabel?.trim() || post.channel || undefined
                  : undefined
              }
              trailing={
                <div className="post-identity-trailing">
                  {detailLayout && !isSelf ? (
                    <PostPeekStandButton
                      accountId={post.accountId}
                      name={name}
                      authorProfile={authorProfile}
                    />
                  ) : null}
                  <PostCardMenu
                    {...menuPostProps}
                    pinPostId={post.postId}
                    pinEligible={isPinnableProfilePost(post, post.accountId)}
                    onMenuOpen={handleMenuOpen}
                    {...(resolvedMenuZ != null
                      ? { zIndex: resolvedMenuZ }
                      : {})}
                  />
                </div>
              }
            />
          </div>
        </header>
        <PostSensitiveGate
          labels={labels}
          safeMode={safeMode}
          hasVisualMedia={
            !hideMedia && (hasMedia || Boolean(articleCover) || showScarceArt)
          }
        >
          <PostCardBody
            relationContext={relationContext}
            relationTargetProfileName={relationTargetProfileName}
            text={text}
            hasMedia={hasMedia}
            compactLink={
              hasMedia || Boolean(article) || showScarceArt || scarceArtSeat
            }
            hideLinkPreview={postHidesLinkPreview(post.value)}
            startExpanded={mediaFocused}
            hideText={
              (Boolean(poll) && text === poll?.question) ||
              (mediaItems.length > 0 && !text.trim() && !article) ||
              (isRepostRefType(post.refType) && !text.trim() && !article)
            }
            articleTitle={article?.title ?? null}
            articleHref={readHref}
            onArticleHrefClick={
              readHref
                ? (event) => interceptOpenHref(event, readHref)
                : undefined
            }
            onArticleHrefNavigate={
              readHref
                ? (event) => interceptOpenNavigate(event, readHref)
                : undefined
            }
            onReadArticle={
              article && articleUsesDocumentReader && !preferActionHref
                ? () => {
                    // Live place Read or drop Read: dismiss reply onto it.
                    // Parked seats are unsubscribed so this falls through to
                    // openFeedPostReader (promote buried essay Read).
                    if (requestRevealFeedRead(feedReadKey)) {
                      seedDetailFeedReadBridgeRef.current();
                      return;
                    }
                    openFeedPostReader();
                  }
                : null
            }
          />
          {poll ? (
            <PostPollEmbedCard
              poll={poll}
              tally={pollTally}
              pending={pollVotePending}
              onVote={
                onPollVote
                  ? (optionIndex) => onPollVote(post, optionIndex)
                  : undefined
              }
            />
          ) : null}
          {hideMedia ? null : article && articleCover ? (
            <div
              className={[
                'scarce-post-preview',
                'scarce-post-preview--feed',
                articleCover.coverUrl
                  ? 'scarce-post-preview--cover'
                  : 'scarce-post-preview--card',
                'post-card-article-cover',
                articleCover.coverUrl ? 'is-photo' : 'is-card',
              ].join(' ')}
              role={articleCoverActivatable ? 'button' : undefined}
              tabIndex={articleCoverActivatable ? 0 : undefined}
              aria-label={
                articleCoverActivatable
                  ? articleUsesDocumentReader
                    ? 'Read article'
                    : articleHasScarceFace
                      ? 'Open Drop preview'
                      : 'Read article'
                  : undefined
              }
              onClick={(event: MouseEvent) => {
                event.preventDefault();
                event.stopPropagation();
                if (articleCoverActivatable) activateArticleCover();
              }}
              onKeyDown={(event: KeyboardEvent) => {
                if (!articleCoverActivatable) return;
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                activateArticleCover();
              }}
              onPointerDown={(event: PointerEvent) => {
                event.stopPropagation();
              }}
            >
              <div className="portfolio-writing-cover post-card-article-cover-face">
                <PortfolioWritingCover
                  variant="article"
                  title={article.title}
                  coverUrl={articleCover.coverUrl}
                  cardBg={articleCover.cardBg}
                  format={articleCover.format}
                  markShape={articleCover.markShape}
                  markColor={articleCover.markColor}
                  accountId={post.accountId}
                  displayName={authorProfile?.displayName}
                  avatarUrl={authorProfile?.avatarUrl}
                  postId={post.postId}
                  issuedAt={articleIssuedAt}
                />
              </div>
            </div>
          ) : mediaItems.length > 0 ? (
            <PostMediaStrip
              items={mediaItems}
              size={mediaFocused ? 'page' : 'compact'}
              focused={mediaFocused && mediaItems.length <= 1}
              soundControl={videoSoundControl}
              focusedVideoMuted={!mediaUnmuted}
              resumeFocusedVideo={mediaUnmuted}
              resumeMediaIndex={mediaResumeIndex}
              onActivate={
                hasMedia
                  ? (index, tile) => {
                      const action = resolveFeedMediaActivate(
                        mediaItems,
                        index
                      );
                      if (action.kind === 'enlarge') {
                        if (revealOpenMediaFace(post.accountId, post.postId)) {
                          return;
                        }
                        setMediaFacesYielded(false);
                        setEnlargeOverride(null);
                        setPhotoZoomOrigin(
                          zoomOriginFromTile(tile, action.mediaIndex)
                        );
                        setPhotoIndex(action.mediaIndex);
                        setPhotoOpen(true);
                      }
                    }
                  : undefined
              }
              onAudioOpen={() => openFeedMedium('audio')}
            />
          ) : showScarceArt && scarceEmbed ? (
            <ScarcePostPreview
              post={post}
              variant="feed"
              mediaUrl={scarceCoverUrl}
              disableLiveSvg
              audio={showDropListen}
              cardBg={scarceEmbed.cardBg}
              creatorDisplayName={authorProfile?.displayName}
              onActivate={({ coverSvg }) => {
                const mode = resolveScarceFeedMediumMode(
                  scarceEmbed.mediumKind ?? dropPaint?.mediumKind,
                  { hasPlayable: listenPlayables.length > 0 }
                );
                if (mode === 'writing') {
                  openDropWriting(coverSvg);
                  return;
                }
                openFeedMedium(mode, coverSvg);
              }}
            />
          ) : scarceArtSeat ? (
            <div
              className="scarce-post-preview scarce-post-preview--feed scarce-post-preview--cover"
              aria-hidden
            >
              <div className="scarce-list-preview-placeholder scarce-post-preview-asset" />
            </div>
          ) : null}
          {scarceCtaLive ? (
            <PostScarceCta
              {...scarceCtaActions}
              mediumSlot={
                showDropRead ? (
                  <button
                    type="button"
                    className="post-card-scarce-read"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      openDropWriting();
                    }}
                  >
                    Read
                  </button>
                ) : null
              }
            />
          ) : scarceCtaSeat ? (
            <PostScarceCtaPending />
          ) : null}
        </PostSensitiveGate>
        {quotedPost ? (
          <QuotedPostInset
            post={quotedPost}
            authorProfile={quotedAuthorProfile}
            href={quotedHref}
            expanded={detailLayout}
            compactAttachment={!detailLayout && hasMedia}
            nestedPost={nestedQuotedPost}
            nestedAuthorProfile={nestedQuotedAuthorProfile}
            nestedPollTally={nestedQuotedPollTally}
            sheetContext={sheetContext}
            pollTally={quotedPollTally}
          />
        ) : postNeedsQuoteSeat(post) &&
          !(
            quoteSettled ||
            Boolean(
              post.refPath?.trim() && hasQuotedPostCacheEntry(post.refPath)
            )
          ) ? (
          <QuotedPostInsetPending compact={!detailLayout && hasMedia} />
        ) : postNeedsQuoteSeat(post) && !quotedPost ? (
          <QuotedPostInsetDeleted />
        ) : null}
        {detailLayout ? (
          <div className="post-card-detail-meta">
            <time
              className={`post-card-detail-time${
                rootRevisionLabel ? ' has-revision' : ''
              }`}
              title={formatPostTimestamp(post.blockTimestamp)}
              {...(detailTimestampIso ? { dateTime: detailTimestampIso } : {})}
            >
              {formatPostTimestamp(post.blockTimestamp)}
            </time>
            {rootRevisionLabel ? (
              <span className="post-card-detail-revision">
                {rootRevisionLabel}
              </span>
            ) : null}
            {delegateActorId ? (
              <PostActorAttribution
                actorId={delegateActorId}
                className="post-card-detail-actor"
              />
            ) : null}
          </div>
        ) : null}
        <PostEngagementRow
          {...engagementActions}
          engagement={engagement}
          countsReady={countsReady}
          shareHref={shareHref}
          shareTitle={name}
          onAmplify={openAmplify}
          {...(resolvedMenuZ != null
            ? { shareDrawerZIndex: resolvedMenuZ }
            : {})}
        />
        {deleteError ? (
          <p className="post-card-delete-error" role="alert">
            {deleteError}
          </p>
        ) : null}
      </div>
      {amplifySheet.mounted ? (
        <PostAmplifySheet
          open={amplifyOpen}
          post={amplifyOpen ? post : null}
          workTitle={
            collectionDropTitle?.trim() ||
            tokenDropTitle?.trim() ||
            dropPaint?.title?.trim() ||
            null
          }
          onOpenChange={(next) => {
            setAmplifyOpen(next);
            if (!next) amplifySheet.onClosed();
          }}
          onAmplified={(amplified, detail) =>
            onAmplifyConfirmed?.(amplified, detail)
          }
          zIndex={actionZ}
        />
      ) : null}
      {listScarceSheet.mounted ? (
        <ScarceListSheet
          open={listScarceOpen}
          post={listScarceOpen ? post : null}
          authorName={authorProfile?.displayName}
          onOpenChange={(next) => {
            setListScarceOpen(next);
            if (!next) listScarceSheet.onClosed();
          }}
          onListed={() => retryScarceEmbed()}
          zIndex={actionZ}
        />
      ) : null}
      {buyScarceSheet.mounted ? (
        <ScarceBuySheet
          open={buyScarceOpen}
          post={buyScarceOpen ? post : null}
          authorName={authorProfile?.displayName}
          embed={scarceEmbed}
          alreadyOwnsEdition={Boolean(ownedScarceItem)}
          onOpenChange={(next) => {
            setBuyScarceOpen(next);
            if (!next) buyScarceSheet.onClosed();
          }}
          onPurchased={(detail) => {
            retryScarceEmbed();
            if (viewerAccountId && detail?.tokenId) {
              refreshOwnedHoldings(viewerAccountId, {
                arrivedTokenIds: [detail.tokenId],
              });
            }
            refreshOwnedScarce();
          }}
          zIndex={actionZ}
        />
      ) : null}
      {bidScarceSheet.mounted ? (
        <ScarceBidSheet
          open={bidScarceOpen}
          post={bidScarceOpen ? post : null}
          authorName={authorProfile?.displayName}
          embed={scarceEmbed}
          onOpenChange={(next) => {
            setBidScarceOpen(next);
            if (!next) bidScarceSheet.onClosed();
          }}
          onBid={() => retryScarceEmbed()}
          zIndex={actionZ}
        />
      ) : null}
      {transferScarceSheet.mounted ? (
        <ScarceTransferSheet
          open={transferScarceOpen && ownedScarceItem != null}
          item={ownedScarceItem}
          copies={postTransferCopies(ownedScarceItem)}
          ownerAccountId={viewerAccountId}
          onOpenChange={(next) => {
            setTransferScarceOpen(next);
            if (!next) transferScarceSheet.onClosed();
          }}
          onConfirmed={(detail) => {
            const tokenIds = sentTransferTokenIds(detail);
            refreshOwnedScarce({
              tokenIds,
              collectionIds: scarceCollectionId
                ? [scarceCollectionId]
                : undefined,
            });
          }}
          onTransferred={() => {
            retryScarceEmbed();
            refreshOwnedScarce();
          }}
          zIndex={actionZ}
        />
      ) : null}
      {sellScarceSheet.mounted ? (
        <ScarceSellSheet
          open={sellScarceOpen && ownedScarceItem != null}
          item={ownedScarceItem}
          sellerAccountId={viewerAccountId}
          onOpenChange={(next) => {
            setSellScarceOpen(next);
            if (!next) sellScarceSheet.onClosed();
          }}
          onListed={() => {
            setSellScarceOpen(false);
            retryScarceEmbed();
            refreshOwnedScarce();
          }}
          zIndex={actionZ}
        />
      ) : null}
      {photoScreen.mounted ? (
        <FeedPhotoEnlargeScreen
          open={photoOpen}
          onOpenChange={(open) => {
            setPhotoOpen(open);
            if (!open) {
              setEnlargeOverride(null);
              setPhotoThreadOpen(false);
              setPhotoZoomOrigin(null);
            }
          }}
          onClosed={photoScreen.onClosed}
          title={enlargeTitle}
          onActiveIndexChange={handleFacePhotoIndex}
          peekIdentity={mediaPeekIdentity}
          caption={photoCaption}
          captionDate={
            post.blockTimestamp
              ? formatPostTimestamp(post.blockTimestamp)
              : null
          }
          photos={enlargePhotos}
          initialIndex={photoIndex}
          zoomOrigin={photoZoomOrigin}
          trailing={
            <PostCardMenu
              {...menuPostProps}
              pinPostId={post.postId}
              pinEligible={isPinnableProfilePost(post, post.accountId)}
              besideStand
              openPostHref={postThreadPath(post)}
              onOpenPost={() => {
                setPhotoOpen(false);
                setPhotoThreadOpen(false);
              }}
              onDownload={
                enlargePhotos.length > 0
                  ? async () => {
                      const item = enlargePhotos[facePhotoIndexRef.current];
                      if (!item?.url) {
                        throw new Error('Could not download this file.');
                      }
                      await downloadIpfsMedia({
                        cid: item.cid,
                        url: item.url,
                        mime: item.mime || 'application/octet-stream',
                        title: enlargeTitle,
                        fallbackName: 'post',
                        exportFile: true,
                      });
                    }
                  : undefined
              }
              zIndex={actionZ}
            />
          }
          threadOpen={photoThreadOpen}
          onDismissThread={dismissPhotoThread}
          threadAuthor={post.accountId}
          threadPostId={post.postId}
          threadRoot={post}
          engagement={
            engagement ? (
              <PostEngagementRow
                {...engagementActions}
                engagement={engagement}
                countsReady={countsReady}
                shareHref={shareHref}
                shareTitle={name}
                onReply={openPhotoThread}
                onQuote={onQuote ? photoQuote : undefined}
                onRepost={onRepost ? photoRepost : undefined}
                onUndoRepost={onUndoRepost ? photoUndoRepost : undefined}
                onAmplify={openAmplify}
                shareDrawerZIndex={actionZ}
              />
            ) : null
          }
        />
      ) : null}
      {feedMediumSheet.mounted ? (
        <ScarceFeedMediumSheet
          key={mediumEpoch}
          open={feedMediumOpen}
          onOpenChange={(next) => {
            setFeedMediumOpen(next);
            if (!next) {
              setPhotoThreadOpen(false);
            }
          }}
          onClosed={feedMediumSheet.onClosed}
          mode={feedMediumMode}
          threadOpen={photoThreadOpen}
          onDismissThread={dismissPhotoThread}
          threadAuthor={post.accountId}
          threadPostId={post.postId}
          threadRoot={post}
          feedEnlarge={feedMediumMode === 'audio'}
          coverPlayNonce={coverPlayNonce}
          peekIdentity={mediaPeekIdentity}
          caption={photoCaption}
          captionDate={
            post.blockTimestamp
              ? formatPostTimestamp(post.blockTimestamp)
              : null
          }
          trailing={
            /* Header disc. Stand stays on the caption for audio. */
            <PostCardMenu
              {...menuPostProps}
              pinPostId={post.postId}
              pinEligible={isPinnableProfilePost(post, post.accountId)}
              besideStand={feedMediumMode === 'audio'}
              openPostHref={postThreadPath(post)}
              onOpenPost={() => {
                setFeedMediumOpen(false);
                setPhotoThreadOpen(false);
              }}
              onDownload={
                scarceCoverUrl || feedMediumCoverSvg
                  ? async () => {
                      if (scarceCoverUrl) {
                        await downloadIpfsMedia({
                          url: scarceCoverUrl,
                          mime: 'image/jpeg',
                          title: dropListenTitle,
                          fallbackName: 'drop',
                          exportFile: true,
                        });
                        return;
                      }
                      const svg = feedMediumCoverSvg?.trim();
                      if (!svg) {
                        throw new Error('Could not download this file.');
                      }
                      const blob = new Blob([svg], { type: 'image/svg+xml' });
                      const objectUrl = URL.createObjectURL(blob);
                      try {
                        await downloadIpfsMedia({
                          url: objectUrl,
                          mime: 'image/svg+xml',
                          title: dropListenTitle,
                          fallbackName: 'drop',
                          exportFile: true,
                        });
                      } finally {
                        URL.revokeObjectURL(objectUrl);
                      }
                    }
                  : undefined
              }
              zIndex={actionZ}
            />
          }
          title={dropListenTitle}
          cover={scarceCoverUrl}
          coverSvg={feedMediumCoverSvg}
          creatorId={scarceEmbed?.creatorId ?? post.accountId}
          collectionId={scarceEmbed?.collectionId ?? null}
          tokenId={scarceEmbed?.tokenId ?? null}
          playables={listenPlayables}
          readables={collectionReadables}
          writingFormat={collectionWritingFormat}
          bookPdf={collectionBookPdf}
          viewerAccountId={viewerAccountId}
          commerce={
            scarceCtaLive ? (
              <PostScarceCta {...scarceCtaActions} />
            ) : scarceCtaSeat ? (
              <PostScarceCtaPending />
            ) : null
          }
          engagement={
            engagement ? (
              <PostEngagementRow
                {...engagementActions}
                engagement={engagement}
                countsReady={countsReady}
                shareHref={shareHref}
                shareTitle={name}
                onReply={openPhotoThread}
                onQuote={onQuote ? mediumQuote : undefined}
                onRepost={onRepost ? mediumRepost : undefined}
                onUndoRepost={onUndoRepost ? mediumUndoRepost : undefined}
                onAmplify={openAmplify}
                shareDrawerZIndex={actionZ}
              />
            ) : null
          }
        />
      ) : null}
    </article>
  );
}

function repostedByEqual(
  a: PostCardProps['repostedBy'],
  b: PostCardProps['repostedBy']
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.accountId === b.accountId &&
    (a.displayName ?? null) === (b.displayName ?? null)
  );
}

/*
 * Feed rows re-render whenever any shared feed-level state moves (an
 * engagement toggle, a profile fetch landing, the new-posts probe). Card
 * props are per-post slices with stable identities, so a shallow compare
 * lets untouched cards skip this render entirely. `repostedBy` is rebuilt
 * per render for repost rows — compare it by value.
 */
function relationProfile(props: PostCardProps): PostAuthorProfile | undefined {
  if (!props.showRelationBadge || !props.authorProfiles) return undefined;
  const relation = postRelationContext(props.post);
  if (!relation || relation.kind === 'repost') return undefined;
  return props.authorProfiles[relation.handle];
}

function postCardPropsEqual(prev: PostCardProps, next: PostCardProps): boolean {
  const keys = new Set<keyof PostCardProps>([
    ...(Object.keys(prev) as Array<keyof PostCardProps>),
    ...(Object.keys(next) as Array<keyof PostCardProps>),
  ]);
  for (const key of keys) {
    if (key === 'repostedBy') {
      if (!repostedByEqual(prev.repostedBy, next.repostedBy)) return false;
      continue;
    }
    // The feed rebuilds this map when a page adds authors. A card only
    // reads the reply target's profile from it.
    if (key === 'authorProfiles') {
      if (relationProfile(prev) !== relationProfile(next)) return false;
      continue;
    }
    if (!Object.is(prev[key], next[key])) return false;
  }
  return true;
}

export const PostCard = memo(PostCardImpl, postCardPropsEqual);

export { postKey };
export { QuotedPostInset, QuotedPostInsetDeleted, QuotedPostInsetPending };
