'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { postContentPath, type PostRow } from '@onsocial/sdk';
import { PinIcon, PulsingDots } from '@onsocial/ui';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { ProfilePinMenuProvider } from '@/contexts/profile-pin-menu-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { usePageContentDrawer } from '@/contexts/page-content-drawer-context';
import { useOptionalPortfolioPostsSeed } from '@/contexts/portfolio-posts-seed-context';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import {
  PageDrawerMediaGrid,
  PageDrawerMediaGridSkeleton,
  PROFILE_MEDIA_PAGE_SIZE,
  profileMediaAdvance,
} from '@/components/portfolio/page-drawer-media-grid';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsLoadMore } from '@/lib/os-load-more';
import { FeedWindowSizeCache } from '@/features/home/feed-window';
import { FeedStandingEmpty } from '@/features/home/home-feed-empty';
import {
  captureVisibleFeedAnchor,
  restoreFeedAnchor,
  type FeedScrollAnchor,
} from '@/features/home/home-feed-scroll-anchor';
import { openFeedOriginatedReplyThread } from '@/features/home/feed-reply-open';
import {
  PersonalFeedList,
  insertOptimisticFeedPost,
  shouldPrependOptimisticFeedPost,
} from '@/features/home/personal-feed-list';
import {
  applyConfirmedPersonalPostToProfileFeed,
  mergeProfileFeedReadySeed,
  replayBufferedPersonalPostsOnProfileFeed,
} from '@/features/home/profile-feed-confirmed';
import { PostRowSkeleton } from '@/features/home/post-card';
import {
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { usePersonalComposer } from '@/features/home/use-personal-composer';
import {
  dispatchPersonalReplySendFailed,
  listBufferedPersonalPostsConfirmed,
  subscribePersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';
import {
  filterDeletedPersonalPosts,
  isPersonalPostDeleted,
  subscribePersonalPostDeleted,
  subscribePersonalPostDeleteFailed,
} from '@/features/home/personal-post-delete';
import { accountIdsEqual } from '@/lib/account-match';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { PROFILE_FEED_PAGE_SIZE } from '@/lib/profile-feed-page';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { fetchPersonalPost } from '@/lib/fetch-personal-post';
import {
  isPinnableProfilePost,
  profilePinnedPostFromExtra,
  promotePinnedProfilePost,
  retainPinnedProfilePost,
  writeProfilePinnedPost,
} from '@/lib/profile-pinned-post';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { readAppScrollTop } from '@/lib/app-lenis-registry';
import { feedPageHasMore } from '@/lib/feed-page-cursor';
import type { FeedBlockKeyState } from '@/lib/feed-threads';
import { retainFeedWindowHeights } from '@/lib/feed-window-height-retain';
import { clampHomeFeedCursorAfterTrim } from '@/lib/home-feed-session';
import {
  HOME_FEED_MEMORY_TRIM_IDLE_MS,
  HOME_FEED_WORKING_SET_POSTS,
  homeFeedMemoryTrimNeedsScrollAnchor,
  planHomeFeedMemoryTrim,
} from '@/lib/home-feed-working-set';
import { postKey } from '@/lib/post-display';
import {
  parsePostMedia,
  postVisualMedia,
  revokeOptimisticMediaPreviewUrls,
} from '@/lib/post-media';
import { isRepostRefType } from '@/lib/post-relation';

export {
  applyConfirmedPersonalPostToProfileFeed,
  mergeProfileFeedReadySeed,
  replayBufferedPersonalPostsOnProfileFeed,
} from '@/features/home/profile-feed-confirmed';

/** Profile feed sections — Posts / Replies / Reposts / Media. */
export type ProfileFeedTab = 'posts' | 'replies' | 'reposts' | 'media';

/** Text-section page size — matches the server Posts seed. */
export { PROFILE_FEED_PAGE_SIZE };

type ProfileTextTab = Exclude<ProfileFeedTab, 'media'>;

type SectionPager = {
  nextOffset: number;
  nextBeforeBlockHeight?: number;
  nextBeforeEventKey?: string;
  hasMore: boolean;
  started: boolean;
};

type FeedPageCursor = {
  offset?: number;
  beforeBlockHeight?: number;
  beforePostKey?: string;
};

export type ProfileSectionInFlight = Record<ProfileTextTab, boolean>;

export function emptyProfileSectionInFlight(): ProfileSectionInFlight {
  return { posts: false, replies: false, reposts: false };
}

/** Per-section lock — a mid-load tab switch can start the new section. */
/** Text-tab bucket for a row — posts / replies / reposts are disjoint. */
export function profilePostTextSection(post: PostRow): ProfileTextTab {
  if (post.parentPath) return 'replies';
  if (isRepostRefType(post.refType)) return 'reposts';
  return 'posts';
}

export function beginProfileSectionFetch(
  inFlight: ProfileSectionInFlight,
  section: ProfileTextTab
): boolean {
  if (inFlight[section]) return false;
  inFlight[section] = true;
  return true;
}

export function endProfileSectionFetch(
  inFlight: ProfileSectionInFlight,
  section: ProfileTextTab
): void {
  inFlight[section] = false;
}

function emptySectionPagers(): Record<ProfileTextTab, SectionPager> {
  return {
    posts: { nextOffset: 0, hasMore: false, started: false },
    replies: { nextOffset: 0, hasMore: false, started: false },
    reposts: { nextOffset: 0, hasMore: false, started: false },
  };
}

function emptySectionFlags(): Record<ProfileTextTab, boolean> {
  return emptyProfileSectionInFlight();
}

function emptySectionRequests(): Record<ProfileTextTab, number> {
  return { posts: 0, replies: 0, reposts: 0 };
}

function isProfileTextTab(
  tab: ProfileFeedTab | undefined
): tab is ProfileTextTab {
  return tab === 'posts' || tab === 'replies' || tab === 'reposts';
}

const FEED_TAB_EMPTY: Record<ProfileFeedTab, string> = {
  posts: 'No posts yet.',
  replies: 'No replies yet',
  reposts: 'No reposts yet',
  media: 'No media yet',
};

const FEED_TAB_LOAD_ERROR: Record<ProfileFeedTab, string> = {
  posts: emptyCopy.couldntLoadPosts,
  replies: emptyCopy.couldntLoadReplies,
  reposts: emptyCopy.couldntLoadReposts,
  media: emptyCopy.couldntLoadMedia,
};

type PostsSeedPhase = 'absent' | 'pending' | 'ready' | 'error';

// Posts has no owner hint — the empty state renders a compose action instead.
const FEED_TAB_OWNER_HINT: Partial<Record<ProfileFeedTab, string>> = {
  replies: 'Reply to a post and it will show up here.',
  reposts: 'Repost something and it will show up here.',
  media: 'Posts with photos or video will show up here.',
};

/**
 * The SSR seed only carries the newest posts overall, so sections fetch
 * their own newest rows and top up the pool. Any fetched row missing from
 * the pool is necessarily older than the pool's newest window, so appending
 * keeps the global newest-first order (and optimistic prepends untouched).
 */
const PROFILE_TEXT_SECTIONS = ['posts', 'replies', 'reposts'] as const;

export type ProfileFeedBlockKeyStates = Record<
  ProfileTextTab,
  FeedBlockKeyState[]
>;

/**
 * Measured row heights for the posts that survive a working-set cut.
 * Every text section keeps the block keys it last mounted, so a tab
 * return still has those heights. Rows that left the cut are dropped.
 */
export function retainProfileTextSectionHeights(
  cache: FeedWindowSizeCache,
  surviving: readonly PostRow[],
  activeSection: ProfileTextTab | null,
  previous: ProfileFeedBlockKeyStates
): ProfileFeedBlockKeyStates {
  const liveKeys = activeSection ? previous[activeSection] : [];
  const states = retainFeedWindowHeights(
    cache,
    PROFILE_TEXT_SECTIONS.map((section) => ({
      posts: surviving.filter(
        (post) => profilePostTextSection(post) === section
      ),
      previous: section === activeSection ? liveKeys : previous[section],
      options:
        section === 'replies' ? { includeForeignReplies: true } : undefined,
    }))
  );
  return {
    posts: states[0] ?? [],
    replies: states[1] ?? [],
    reposts: states[2] ?? [],
  };
}

/** Rows that stay after an around-window trim, including one inactive page. */
export function profilePostsAfterMemoryTrim(
  current: readonly PostRow[],
  visiblePosts: readonly PostRow[],
  trimmedPosts: readonly PostRow[],
  activeSection: ProfileTextTab | null
): PostRow[] {
  const keptKeys = new Set(trimmedPosts.map(postKey));
  const visibleKeys = new Set(visiblePosts.map(postKey));
  const inactiveKept: Record<ProfileTextTab, number> = {
    posts: 0,
    replies: 0,
    reposts: 0,
  };
  return current.filter((row) => {
    const key = postKey(row);
    if (visibleKeys.has(key)) return keptKeys.has(key);
    const section = profilePostTextSection(row);
    if (activeSection != null && section === activeSection) return true;
    if (inactiveKept[section] >= PROFILE_FEED_PAGE_SIZE) return false;
    inactiveKept[section] += 1;
    return true;
  });
}

function mergePostRows(current: PostRow[], incoming: PostRow[]): PostRow[] {
  if (incoming.length === 0) return current;
  const seen = new Set(current.map(postKey));
  const added = incoming.filter((row) => !seen.has(postKey(row)));
  if (added.length === 0) return current;
  return [...current, ...added];
}

interface ProfileFeedClientProps {
  accountId: string;
  posts?: PostRow[];
  postCount?: number;
  /** Section filter — omit for the legacy unfiltered feed. */
  tab?: ProfileFeedTab;
}

/**
 * Interactive profile feed — thread blocks + reply/quote. Owner pen stays on
 * the portfolio dock (`PortfolioPersonalComposer`).
 */
export function ProfileFeedClient({
  accountId,
  posts: initialPosts = [],
  postCount = 0,
  tab,
}: ProfileFeedClientProps) {
  const { accountId: viewerId, isConnected } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const [engagementError, setEngagementError] = useState<string | null>(null);
  const onEngagementError = useCallback((message: string) => {
    setEngagementError(message);
  }, []);
  const { getClient } = useAppOnSocialClient();
  const placeDepth = usePlaceDepth();
  const { openPostThread } = usePostThreadLayer();
  const { scrollNode } = usePageContentDrawer();
  const [posts, setPosts] = useState(() =>
    filterDeletedPersonalPosts(
      replayBufferedPersonalPostsOnProfileFeed(
        initialPosts,
        listBufferedPersonalPostsConfirmed(),
        accountId
      )
    )
  );
  const postsRef = useRef(posts);
  const [mediaPage, setMediaPage] = useState({
    nextOffset: 0,
    nextBeforeBlockHeight: undefined as number | undefined,
    nextBeforeEventKey: undefined as string | undefined,
    hasMore: false,
    started: false,
  });
  const [trimAnchor, setTrimAnchor] = useState<FeedScrollAnchor | null>(null);
  const [mediaPaging, setMediaPaging] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const mediaPagingRef = useRef(false);
  const mediaRequestRef = useRef(0);
  const mediaSentinelRef = useRef<HTMLDivElement | null>(null);
  const mediaAccountRef = useRef(accountId);

  const [sectionPages, setSectionPages] = useState(emptySectionPagers);
  const [sectionPagingMap, setSectionPagingMap] = useState(emptySectionFlags);
  const [sectionFailedMap, setSectionFailedMap] = useState(emptySectionFlags);
  const sectionPagingRef = useRef(emptyProfileSectionInFlight());
  const sectionRequestRef = useRef(emptySectionRequests());
  const sectionSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  /** Durable for the drawer lifetime — survives tab switches within a visit. */
  const windowSizeCache = useMemo(() => new FeedWindowSizeCache(), []);
  /** Media rows measure cover pairs; keep them off the text-section retain. */
  const mediaWindowSizeCache = useMemo(() => new FeedWindowSizeCache(), []);
  const blockKeyStatesRef = useRef<Record<ProfileTextTab, FeedBlockKeyState[]>>(
    {
      posts: [],
      replies: [],
      reposts: [],
    }
  );

  const [pendingTab, setPendingTab] = useState<ProfileFeedTab | null>(() =>
    tab === 'posts' && initialPosts.length === 0 && postCount > 0
      ? 'posts'
      : null
  );
  const postsSeed = useOptionalPortfolioPostsSeed();
  const postsSeedPhase: PostsSeedPhase =
    postsSeed == null
      ? 'absent'
      : postsSeed.status === 'pending' || postsSeed.accountId !== accountId
        ? 'pending'
        : postsSeed.status;
  const readySeed =
    postsSeed?.status === 'ready' && postsSeed.accountId === accountId
      ? postsSeed
      : null;
  const readySeedId = readySeed
    ? `${accountId}:${readySeed.posts.length}:${readySeed.posts[0]?.blockHeight ?? ''}:${readySeed.hasMore ? 1 : 0}:${readySeed.pinnedPost ?? ''}`
    : null;
  const [appliedSeedId, setAppliedSeedId] = useState<string | null>(null);
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(
    () => readySeed?.pinnedPost ?? null
  );
  const [hydratedPinnedPost, setHydratedPinnedPost] = useState<PostRow | null>(
    null
  );
  const [pinPendingPostId, setPinPendingPostId] = useState<string | null>(null);
  const [pinPendingKind, setPinPendingKind] = useState<'pin' | 'unpin' | null>(
    null
  );
  const [pinnedTouched, setPinnedTouched] = useState(false);
  const pinnedFetchRef = useRef(0);
  if (readySeed && readySeedId && appliedSeedId !== readySeedId) {
    setAppliedSeedId(readySeedId);
    if (!pinnedTouched) {
      setPinnedPostId(readySeed.pinnedPost ?? null);
    }
    setPosts(
      filterDeletedPersonalPosts(
        mergeProfileFeedReadySeed(posts, readySeed.posts, accountId)
      )
    );
    setSectionPages((current) => ({
      ...current,
      posts: {
        nextOffset: 0,
        nextBeforeBlockHeight: readySeed.nextBeforeBlockHeight,
        nextBeforeEventKey: readySeed.nextBeforeEventKey,
        hasMore: readySeed.hasMore,
        started: true,
      },
    }));
    setPendingTab((current) => (current === 'posts' ? null : current));
    setSectionFailedMap((current) => ({ ...current, posts: false }));
  }

  const fetchMediaPage = useCallback(
    (cursor: FeedPageCursor) => {
      if (mediaPagingRef.current) return;
      mediaPagingRef.current = true;
      const requestId = mediaRequestRef.current;
      const isFirst =
        cursor.beforeBlockHeight == null && (cursor.offset ?? 0) === 0;
      queueMicrotask(() => {
        setMediaPaging(true);
        if (isFirst) setPendingTab('media');
      });
      const client = createReadOnlyOnSocialClient();
      void client.query.feed
        .recent({
          author: accountId,
          limit: PROFILE_MEDIA_PAGE_SIZE,
          ...cursor,
        })
        .then((page) => {
          if (requestId !== mediaRequestRef.current) return;
          const seen = new Set(postsRef.current.map(postKey));
          const addedCount = page.items.filter(
            (row) => !seen.has(postKey(row))
          ).length;
          setPosts((current) => mergePostRows(current, page.items));
          setMediaFailed(false);
          const offset = cursor.offset ?? 0;
          const advance = profileMediaAdvance({
            offset,
            pageSize: PROFILE_MEDIA_PAGE_SIZE,
            itemCount: page.items.length,
            addedCount,
          });
          setMediaPage((current) => {
            // A repeated first window can land after paging has already moved on.
            if (
              addedCount <= 0 &&
              cursor.beforeBlockHeight == null &&
              current.nextOffset > offset
            ) {
              return current;
            }
            return {
              nextOffset: advance.offset,
              nextBeforeBlockHeight: page.nextBeforeBlockHeight,
              nextBeforeEventKey: page.nextBeforeEventKey,
              hasMore: feedPageHasMore(page),
              started: true,
            };
          });
        })
        .catch(() => {
          if (requestId !== mediaRequestRef.current) return;
          setMediaFailed(true);
          setMediaPage((current) => ({
            ...current,
            started: true,
            hasMore: isFirst ? false : current.hasMore,
          }));
        })
        .finally(() => {
          if (requestId !== mediaRequestRef.current) return;
          mediaPagingRef.current = false;
          setMediaPaging(false);
          setPendingTab((current) => (current === 'media' ? null : current));
        });
    },
    [accountId]
  );

  const fetchSectionPage = useCallback(
    (section: ProfileTextTab, cursor: FeedPageCursor) => {
      if (!beginProfileSectionFetch(sectionPagingRef.current, section)) return;
      const requestId = sectionRequestRef.current[section];
      const isFirst =
        cursor.beforeBlockHeight == null && (cursor.offset ?? 0) === 0;
      queueMicrotask(() => {
        setSectionPagingMap((current) => ({ ...current, [section]: true }));
        setSectionFailedMap((current) => ({ ...current, [section]: false }));
        if (isFirst) setPendingTab(section);
      });
      const client = createReadOnlyOnSocialClient();
      void client.query.feed
        .recent({
          author: accountId,
          limit: PROFILE_FEED_PAGE_SIZE,
          section,
          ...cursor,
        })
        .then((page) => {
          if (requestId !== sectionRequestRef.current[section]) return;
          setPosts((current) => mergePostRows(current, page.items));
          setSectionFailedMap((current) => ({ ...current, [section]: false }));
          setSectionPages((current) => ({
            ...current,
            [section]: {
              nextOffset: cursor.offset ?? 0,
              nextBeforeBlockHeight: page.nextBeforeBlockHeight,
              nextBeforeEventKey: page.nextBeforeEventKey,
              hasMore: feedPageHasMore(page),
              started: true,
            },
          }));
        })
        .catch(() => {
          if (requestId !== sectionRequestRef.current[section]) return;
          setSectionFailedMap((current) => ({ ...current, [section]: true }));
          setSectionPages((current) => ({
            ...current,
            [section]: {
              ...current[section],
              started: true,
              hasMore: isFirst ? false : current[section].hasMore,
            },
          }));
        })
        .finally(() => {
          if (requestId !== sectionRequestRef.current[section]) return;
          endProfileSectionFetch(sectionPagingRef.current, section);
          setSectionPagingMap((current) => ({ ...current, [section]: false }));
          setPendingTab((current) => (current === section ? null : current));
        });
    },
    [accountId]
  );

  useEffect(() => {
    if (mediaAccountRef.current === accountId) return;
    mediaAccountRef.current = accountId;
    mediaRequestRef.current += 1;
    sectionRequestRef.current = {
      posts: sectionRequestRef.current.posts + 1,
      replies: sectionRequestRef.current.replies + 1,
      reposts: sectionRequestRef.current.reposts + 1,
    };
    mediaPagingRef.current = false;
    sectionPagingRef.current = emptyProfileSectionInFlight();
    queueMicrotask(() => {
      setMediaFailed(false);
      setMediaPaging(false);
      setMediaPage({
        nextOffset: 0,
        nextBeforeBlockHeight: undefined,
        nextBeforeEventKey: undefined,
        hasMore: false,
        started: false,
      });
      setSectionFailedMap(emptySectionFlags());
      setSectionPagingMap(emptySectionFlags());
      setSectionPages(emptySectionPagers());
    });
  }, [accountId]);

  const activeTextStarted = isProfileTextTab(tab)
    ? sectionPages[tab].started
    : true;

  useEffect(() => {
    if (!isProfileTextTab(tab) || activeTextStarted) return;
    // Posts already streamed with the face. Fetch only if that read failed,
    // or this list is not inside the portfolio shell.
    if (
      tab === 'posts' &&
      postsSeedPhase !== 'absent' &&
      postsSeedPhase !== 'error'
    ) {
      return;
    }
    fetchSectionPage(tab, { offset: 0 });
  }, [tab, activeTextStarted, fetchSectionPage, postsSeedPhase]);

  useEffect(() => {
    if (tab !== 'media' || mediaPage.started) return;
    fetchMediaPage({ offset: 0 });
  }, [tab, mediaPage.started, fetchMediaPage]);

  useEffect(() => {
    return () => {
      for (const post of postsRef.current) {
        revokeOptimisticMediaPreviewUrls(post.value);
      }
    };
  }, []);

  useEffect(() => {
    return subscribePersonalPostConfirmed((post) => {
      setPosts((current) =>
        applyConfirmedPersonalPostToProfileFeed(current, post, accountId)
      );
    });
  }, [accountId]);

  useEffect(() => {
    const stopDeleted = subscribePersonalPostDeleted((post) => {
      setPosts((current) =>
        current.filter(
          (row) =>
            !(row.accountId === post.accountId && row.postId === post.postId)
        )
      );
      setHydratedPinnedPost((current) =>
        current &&
        current.accountId === post.accountId &&
        current.postId === post.postId
          ? null
          : current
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

  const isOwner =
    isConnected && Boolean(viewerId) && accountIdsEqual(viewerId!, accountId);

  const pinAccountRef = useRef(accountId);
  useEffect(() => {
    if (pinAccountRef.current === accountId) return;
    pinAccountRef.current = accountId;
    setPinnedTouched(false);
    setPinnedPostId(null);
    setHydratedPinnedPost(null);
    setPinPendingPostId(null);
    setPinPendingKind(null);
  }, [accountId]);

  useEffect(() => {
    if (postsSeedPhase !== 'absent' && postsSeedPhase !== 'error') return;
    let cancelled = false;
    const client = createReadOnlyOnSocialClient();
    void client.profiles
      .get(accountId)
      .then((profile) => {
        if (cancelled || pinnedTouched) return;
        setPinnedPostId(profilePinnedPostFromExtra(profile?.extra));
      })
      .catch(() => {
        if (cancelled || pinnedTouched) return;
        setPinnedPostId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, pinnedTouched, postsSeedPhase]);

  const listedPinnedPost = useMemo(
    () =>
      posts.find(
        (post) =>
          pinnedPostId &&
          post.postId === pinnedPostId &&
          isPinnableProfilePost(post, accountId)
      ) ?? null,
    [accountId, pinnedPostId, posts]
  );

  useEffect(() => {
    if (!pinnedPostId || listedPinnedPost) return;
    const requestId = pinnedFetchRef.current + 1;
    pinnedFetchRef.current = requestId;
    let cancelled = false;
    void fetchPersonalPost({ author: accountId, postId: pinnedPostId })
      .then((row) => {
        if (cancelled || requestId !== pinnedFetchRef.current) return;
        if (
          !row ||
          !isPinnableProfilePost(row, accountId) ||
          isPersonalPostDeleted(row)
        ) {
          setHydratedPinnedPost(null);
          return;
        }
        setHydratedPinnedPost(row);
        setPosts((current) => {
          if (
            current.some(
              (post) =>
                post.postId === row.postId &&
                accountIdsEqual(post.accountId, row.accountId)
            )
          ) {
            return current;
          }
          return [...current, row];
        });
      })
      .catch(() => {
        if (cancelled || requestId !== pinnedFetchRef.current) return;
        setHydratedPinnedPost(null);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, listedPinnedPost, pinnedPostId]);

  const pinPost = useCallback(
    (postId: string) => {
      if (!isOwner || pinPendingPostId) return;
      const target = posts.find(
        (post) =>
          post.postId === postId && isPinnableProfilePost(post, accountId)
      );
      if (!target) return;
      setPinPendingPostId(postId);
      setPinPendingKind('pin');
      void (async () => {
        try {
          const { client, accountId: signingAccountId } = await getClient();
          if (!accountIdsEqual(signingAccountId, accountId)) {
            throw new Error('Connect as this profile to pin a post.');
          }
          await writeProfilePinnedPost(client, postId);
          setPinnedTouched(true);
          setPinnedPostId(postId);
          setTxResult({
            type: 'success',
            msg: txToastSuccess.postPinnedToProfile,
          });
        } catch (error) {
          if (isWalletUserCancellation(error)) return;
          setTxResult({
            type: 'error',
            msg: txToastError.pinPostFailed,
          });
        } finally {
          setPinPendingPostId(null);
          setPinPendingKind(null);
        }
      })();
    },
    [accountId, getClient, isOwner, pinPendingPostId, posts, setTxResult]
  );

  const unpinPost = useCallback(() => {
    if (!isOwner || pinPendingPostId || !pinnedPostId) return;
    setPinPendingPostId(pinnedPostId);
    setPinPendingKind('unpin');
    void (async () => {
      try {
        const { client, accountId: signingAccountId } = await getClient();
        if (!accountIdsEqual(signingAccountId, accountId)) {
          throw new Error('Connect as this profile to unpin a post.');
        }
        await writeProfilePinnedPost(client, null);
        setPinnedTouched(true);
        setPinnedPostId(null);
        setHydratedPinnedPost(null);
        setTxResult({
          type: 'success',
          msg: txToastSuccess.postUnpinnedFromProfile,
        });
      } catch (error) {
        if (isWalletUserCancellation(error)) return;
        setTxResult({
          type: 'error',
          msg: txToastError.unpinPostFailed,
        });
      } finally {
        setPinPendingPostId(null);
        setPinPendingKind(null);
      }
    })();
  }, [
    accountId,
    getClient,
    isOwner,
    pinPendingPostId,
    pinnedPostId,
    setTxResult,
  ]);

  const profilePinMenu = useMemo(
    () =>
      tab === 'posts' && isOwner
        ? {
            pageAccountId: accountId,
            pinnedPostId,
            pendingPostId: pinPendingPostId,
            pendingKind: pinPendingKind,
            pinPost,
            unpinPost,
          }
        : null,
    [
      accountId,
      isOwner,
      pinPendingKind,
      pinPendingPostId,
      pinPost,
      pinnedPostId,
      tab,
      unpinPost,
    ]
  );

  const destinationLabel = useMemo(() => `@${accountId} · Public`, [accountId]);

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
          placeDepth
        );
        return;
      }
      const failed = sendingReplyKeyRef.current;
      sendingReplyKeyRef.current = null;
      if (failed) dispatchPersonalReplySendFailed(failed);
    },
    [openPostThread, placeDepth]
  );

  const onConfirmed = useCallback(
    (post: PostRow, parent?: PostRow | null) => {
      if (parent) {
        sendingReplyKeyRef.current = null;
        openFeedOriginatedReplyThread(
          openPostThread,
          parent,
          post,
          null,
          placeDepth
        );
        return;
      }
      if (post.accountId !== accountId) return;
      if (!shouldPrependOptimisticFeedPost(post)) return;
      setPosts((current) => insertOptimisticFeedPost(current, post, parent));
    },
    [accountId, openPostThread, placeDepth]
  );

  const onUnreposted = useCallback(
    (target: PostRow) => {
      if (!viewerId) return;
      const targetPath = postContentPath(target);
      setPosts((current) =>
        current.filter(
          (row) =>
            !(
              row.accountId === viewerId &&
              row.refType === 'repost' &&
              row.refPath === targetPath
            )
        )
      );
    },
    [viewerId]
  );

  const {
    openPost,
    openReply,
    openFullReply,
    openQuote,
    openRepost,
    openUndoRepost,
    sheet,
  } = usePersonalComposer({
    registerPen: false,
    replyDockEnabled: true,
    destinationLabel,
    onConfirmed,
    onReplySending,
    onUnreposted,
  });

  const replyHandler = openReply;
  const quoteHandler = isConnected ? openQuote : undefined;
  const repostHandler = isConnected ? openRepost : undefined;
  const undoRepostHandler = isConnected ? openUndoRepost : undefined;

  const visiblePosts = useMemo(() => {
    const live = filterDeletedPersonalPosts(posts);
    if (!tab) return live;
    if (tab === 'posts') {
      return promotePinnedProfilePost(
        live.filter(
          (post) => !post.parentPath && !isRepostRefType(post.refType)
        ),
        pinnedPostId,
        accountId,
        listedPinnedPost ?? hydratedPinnedPost
      );
    }
    if (tab === 'replies') {
      return live.filter((post) => Boolean(post.parentPath));
    }
    if (tab === 'reposts') {
      return live.filter((post) => isRepostRefType(post.refType));
    }
    return live.filter(
      (post) => postVisualMedia(parsePostMedia(post.value)).length > 0
    );
  }, [
    accountId,
    hydratedPinnedPost,
    listedPinnedPost,
    pinnedPostId,
    posts,
    tab,
  ]);

  const activeSection = isProfileTextTab(tab) ? tab : null;
  const activeSectionPage = activeSection ? sectionPages[activeSection] : null;
  const onBlockKeyState = useCallback(
    (state: FeedBlockKeyState[]) => {
      if (!activeSection) return;
      blockKeyStatesRef.current[activeSection] = state;
    },
    [activeSection]
  );

  const mediaLooking =
    tab === 'media' &&
    visiblePosts.length === 0 &&
    mediaPage.hasMore &&
    !mediaFailed;

  const loadOlderMedia = useCallback(() => {
    if (tab !== 'media' || !mediaPage.hasMore || mediaPagingRef.current) return;
    const before = mediaPage.nextBeforeBlockHeight;
    const beforeKey = mediaPage.nextBeforeEventKey?.trim();
    if (before === undefined || !beforeKey) return;
    setMediaFailed(false);
    fetchMediaPage({
      beforeBlockHeight: before,
      beforePostKey: beforeKey,
    });
  }, [
    tab,
    mediaPage.hasMore,
    mediaPage.nextBeforeBlockHeight,
    mediaPage.nextBeforeEventKey,
    fetchMediaPage,
  ]);

  const sectionPaging = activeSection ? sectionPagingMap[activeSection] : false;
  const sectionFailed = activeSection ? sectionFailedMap[activeSection] : false;

  const loadOlderSection = useCallback(() => {
    if (!activeSection || !activeSectionPage) return;
    if (!activeSectionPage.hasMore || sectionPagingRef.current[activeSection]) {
      return;
    }
    setSectionFailedMap((current) => ({
      ...current,
      [activeSection]: false,
    }));
    const before = activeSectionPage.nextBeforeBlockHeight;
    const beforeKey = activeSectionPage.nextBeforeEventKey?.trim();
    if (before === undefined || !beforeKey) return;
    fetchSectionPage(activeSection, {
      beforeBlockHeight: before,
      beforePostKey: beforeKey,
    });
  }, [activeSection, activeSectionPage, fetchSectionPage]);

  // No covers yet — keep walking so an older photo is not reported missing.
  useEffect(() => {
    if (!mediaLooking || mediaPaging) return;
    const before = mediaPage.nextBeforeBlockHeight;
    const beforeKey = mediaPage.nextBeforeEventKey?.trim();
    fetchMediaPage(
      before !== undefined && beforeKey
        ? { beforeBlockHeight: before, beforePostKey: beforeKey }
        : { offset: 0 }
    );
  }, [
    mediaLooking,
    mediaPaging,
    mediaPage.nextBeforeBlockHeight,
    mediaPage.nextBeforeEventKey,
    fetchMediaPage,
  ]);

  // Keyset load-more — near-top tail trim like home on the active tab.
  const memoryTrimTimerRef = useRef<number | null>(null);
  const maybeTrimFeedMemory = useCallback(() => {
    if (sectionPaging || mediaPaging) return;
    if (visiblePosts.length <= HOME_FEED_WORKING_SET_POSTS) return;
    if (!(scrollNode instanceof HTMLElement)) return;
    const trimmed = planHomeFeedMemoryTrim({
      posts: visiblePosts,
      scrollTop: readAppScrollTop(scrollNode),
    });
    if (trimmed.droppedHead.length === 0 && trimmed.droppedTail.length === 0) {
      return;
    }
    if (homeFeedMemoryTrimNeedsScrollAnchor(trimmed)) {
      setTrimAnchor(captureVisibleFeedAnchor(scrollNode));
    }
    // Cap inactive text sections to one page (newest-first) so tab hops
    // do not grow the shared list without bound.
    const base = postsRef.current;
    const surviving = retainPinnedProfilePost(
      profilePostsAfterMemoryTrim(
        base,
        visiblePosts,
        trimmed.posts,
        activeSection
      ),
      base,
      pinnedPostId,
      accountId
    );
    blockKeyStatesRef.current = retainProfileTextSectionHeights(
      windowSizeCache,
      surviving,
      activeSection,
      blockKeyStatesRef.current
    );
    setPosts((current) =>
      retainPinnedProfilePost(
        current === base
          ? surviving
          : profilePostsAfterMemoryTrim(
              current,
              visiblePosts,
              trimmed.posts,
              activeSection
            ),
        current,
        pinnedPostId,
        accountId
      )
    );
    if (activeSection) {
      const clamped = clampHomeFeedCursorAfterTrim({
        posts: trimmed.posts,
        nextOffset: sectionPages[activeSection].nextOffset,
        nextBeforeBlockHeight:
          sectionPages[activeSection].nextBeforeBlockHeight,
        nextBeforeEventKey: sectionPages[activeSection].nextBeforeEventKey,
        offsetShiftApplied: 0,
      });
      setSectionPages((current) => ({
        ...current,
        [activeSection]: {
          ...current[activeSection],
          nextOffset: clamped.nextOffset ?? current[activeSection].nextOffset,
          nextBeforeBlockHeight: clamped.nextBeforeBlockHeight,
          nextBeforeEventKey: clamped.nextBeforeEventKey,
          hasMore: feedPageHasMore(clamped),
        },
      }));
    }
  }, [
    accountId,
    activeSection,
    mediaPaging,
    pinnedPostId,
    scrollNode,
    sectionPages,
    sectionPaging,
    visiblePosts,
    windowSizeCache,
  ]);
  useEffect(() => {
    if (!(scrollNode instanceof HTMLElement)) return;
    const onScroll = () => {
      if (memoryTrimTimerRef.current != null) {
        window.clearTimeout(memoryTrimTimerRef.current);
      }
      memoryTrimTimerRef.current = window.setTimeout(() => {
        memoryTrimTimerRef.current = null;
        maybeTrimFeedMemory();
      }, HOME_FEED_MEMORY_TRIM_IDLE_MS);
    };
    scrollNode.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollNode.removeEventListener('scroll', onScroll);
      if (memoryTrimTimerRef.current != null) {
        window.clearTimeout(memoryTrimTimerRef.current);
        memoryTrimTimerRef.current = null;
      }
    };
  }, [maybeTrimFeedMemory, scrollNode, visiblePosts.length]);

  useLayoutEffect(() => {
    if (!trimAnchor || !(scrollNode instanceof HTMLElement)) return;
    if (restoreFeedAnchor(scrollNode, trimAnchor)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear pin after pre-paint scroll restore
      setTrimAnchor(null);
    }
  }, [posts, scrollNode, trimAnchor]);

  useInfiniteScrollSentinel({
    root: scrollNode,
    sentinelRef: mediaSentinelRef,
    enabled:
      tab === 'media' &&
      mediaPage.hasMore &&
      !mediaFailed &&
      !mediaPaging &&
      visiblePosts.length > 0,
    onIntersect: loadOlderMedia,
  });

  useInfiniteScrollSentinel({
    root: scrollNode,
    sentinelRef: sectionSentinelRef,
    enabled:
      Boolean(activeSection) &&
      Boolean(activeSectionPage?.hasMore) &&
      !sectionFailed &&
      !sectionPaging &&
      visiblePosts.length > 0,
    onIntersect: loadOlderSection,
  });

  const postsAwaitingServer =
    tab === 'posts' &&
    postsSeedPhase === 'pending' &&
    visiblePosts.length === 0;
  const emptyTitle = tab ? FEED_TAB_EMPTY[tab] : FEED_TAB_EMPTY.posts;
  const loadErrorTitle = emptyCopyWhenOffline(
    tab ? FEED_TAB_LOAD_ERROR[tab] : emptyCopy.couldntLoadPosts
  );
  /** One tappable action on the main posts empty state; other tabs keep hints. */
  const showOwnerComposeAction = isOwner && tab === 'posts';
  const emptyHint = showOwnerComposeAction
    ? null
    : isOwner
      ? tab
        ? FEED_TAB_OWNER_HINT[tab]
        : null
      : null;

  if (visiblePosts.length === 0) {
    // Don't claim "No replies yet" while the section fetch is in flight.
    if (
      postsAwaitingServer ||
      (tab && pendingTab === tab) ||
      mediaLooking ||
      (tab === 'media' && mediaPaging && visiblePosts.length === 0) ||
      (activeSection &&
        sectionPaging &&
        visiblePosts.length === 0 &&
        !sectionFailed)
    ) {
      return (
        <>
          {tab === 'media' ? (
            <PageDrawerMediaGridSkeleton />
          ) : (
            <PostRowSkeleton rows={3} />
          )}
          {sheet}
        </>
      );
    }
    if (tab === 'media' && mediaFailed) {
      return (
        <>
          <OsPageBodyAppear>
            <FeedStandingEmpty
              primary={loadErrorTitle}
              actions={
                <OsEmptyAction
                  onClick={() => {
                    setMediaFailed(false);
                    setPendingTab('media');
                    fetchMediaPage({ offset: 0 });
                  }}
                >
                  Try again
                </OsEmptyAction>
              }
            />
          </OsPageBodyAppear>
          {sheet}
        </>
      );
    }
    if (activeSection && sectionFailed) {
      return (
        <>
          <OsPageBodyAppear>
            <FeedStandingEmpty
              primary={loadErrorTitle}
              actions={
                <OsEmptyAction
                  onClick={() => {
                    setSectionFailedMap((current) => ({
                      ...current,
                      [activeSection]: false,
                    }));
                    setPendingTab(activeSection);
                    fetchSectionPage(activeSection, { offset: 0 });
                  }}
                >
                  Try again
                </OsEmptyAction>
              }
            />
          </OsPageBodyAppear>
          {sheet}
        </>
      );
    }
    return (
      <>
        <OsPageBodyAppear>
          <FeedStandingEmpty
            primary={emptyTitle}
            secondary={showOwnerComposeAction ? null : emptyHint}
            actions={
              showOwnerComposeAction ? (
                <OsEmptyAction onClick={() => openPost()}>
                  Write your first post.
                </OsEmptyAction>
              ) : null
            }
          />
        </OsPageBodyAppear>
        {sheet}
      </>
    );
  }

  const profileFeedList = (
    <PersonalFeedList
      posts={visiblePosts}
      includeForeignReplies={tab === 'replies'}
      onReply={replyHandler}
      onExpandReply={openFullReply}
      onQuote={quoteHandler}
      onRepost={repostHandler}
      onUndoRepost={undoRepostHandler}
      className="home-feed-list"
      windowSizeCache={windowSizeCache}
      pinnedFeedKey={trimAnchor?.key ?? null}
      onBlockKeyState={onBlockKeyState}
      onEngagementError={onEngagementError}
    />
  );

  return (
    <>
      {tab === 'media' ? (
        <>
          <PageDrawerMediaGrid
            posts={visiblePosts}
            sizeCache={mediaWindowSizeCache}
          />
          {mediaFailed ? (
            <OsLoadMore onClick={loadOlderMedia} pending={mediaPaging}>
              Show earlier
            </OsLoadMore>
          ) : (
            <div
              ref={mediaSentinelRef}
              className="page-drawer-media-sentinel"
              aria-hidden
            />
          )}
        </>
      ) : (
        <>
          {tab === 'posts' &&
          pinnedPostId &&
          visiblePosts[0] &&
          visiblePosts[0].postId === pinnedPostId &&
          isPinnableProfilePost(visiblePosts[0], accountId) ? (
            <p className="profile-feed-pinned-label">
              <PinIcon className="profile-feed-pinned-label-icon" aria-hidden />
              Pinned
            </p>
          ) : null}
          {engagementError ? (
            <OsChromeListAlert message={engagementError} />
          ) : null}
          {profilePinMenu ? (
            <ProfilePinMenuProvider value={profilePinMenu}>
              {profileFeedList}
            </ProfilePinMenuProvider>
          ) : (
            profileFeedList
          )}
          {activeSection ? (
            sectionFailed ? (
              <OsLoadMore onClick={loadOlderSection} pending={sectionPaging}>
                Show earlier
              </OsLoadMore>
            ) : activeSectionPage?.hasMore ? (
              <div
                ref={sectionSentinelRef}
                className="home-feed-sentinel"
                aria-hidden
              />
            ) : null
          ) : null}
        </>
      )}
      {(tab === 'media' && mediaPaging) ||
      (activeSection && sectionPaging && visiblePosts.length > 0) ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
      {sheet}
    </>
  );
}
