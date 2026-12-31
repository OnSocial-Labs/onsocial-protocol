'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PostRow, ReposterRow } from '@onsocial/sdk';
import {
  Divider,
  PulsingDots,
  RepeatIcon,
  profileAvatarPriorityForIndex,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import { postKey } from '@/features/home/post-card';
import { ResolvedFeedPostCard } from '@/features/home/resolved-feed-post-card';
import {
  PostQuotesPageSkeleton,
  PostQuotesTrackSkeleton,
} from '@/features/home/post-quotes-skeleton';
import { PostRowSkeleton } from '@/features/home/post-skeleton';
import { PostIdentityMeta } from '@/features/home/post-identity-meta';
import { seedScarceEmbedsFromSsr } from '@/features/scarces/scarce-embed-ledger';
import { adoptAppLenisScroll } from '@/lib/app-lenis-registry';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { usePollVotes } from '@/hooks/use-poll-votes';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { GUILDS_PAGE_CLASS } from '@/lib/os-chrome-page';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsLoadMore } from '@/lib/os-load-more';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { feedBlockEstimatePx } from '@/features/home/feed-block-estimate';
import { withQuotedOriginals } from '@/lib/post-relation';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { fetchIndexedPost } from '@/lib/fetch-personal-post';
import {
  POST_QUOTES_PAGE_SIZE,
  POST_REPOSTERS_PAGE_SIZE,
  type PostQuotesPageData,
} from '@/lib/load-post-quotes-page';
import { usePostQuotesTrackHost } from '@/features/home/post-quotes-track-host';
import { portfolioPath } from '@/lib/overlay-routes';
import { displayName } from '@/lib/profile-display';
import { FeedStandingEmpty } from '@/features/home/home-feed-empty';
import { POST_REACH_TITLE } from '@/lib/post-reach-title';
import {
  postQuotesPath,
  postThreadPath,
  withPostQuotesTab,
  type PostQuotesTab,
} from '@/lib/post-routes';
import { resolveThreadShareTotals } from '@/lib/thread-share-row';
import { writeQuotesSession } from '@/lib/quotes-session-cache';
import {
  quoteLoadMoreCursor,
  reposterLoadMoreCursor,
  shouldReplacePaginatedList,
} from '@/lib/thread-first-page';
import { planThreadLoad } from '@/lib/thread-open';
import { positionSlidingTabThumbLerp } from '@/lib/sliding-tab-thumb';
import {
  reachListShowsEmpty,
  reachListShowsPending,
} from '@/lib/reach-list-paint';

type LoadState = 'loading' | 'ready' | 'missing' | 'error';
type QuotesTab = PostQuotesTab;

interface PostQuotesPanelProps {
  author: string;
  postId: string;
  initial?: PostQuotesPageData | null;
  /** Inside the post sheet — the sheet header owns Back. */
  embedded?: boolean;
  /** Reposts-only rows open this screen already on Reposts. */
  initialTab?: QuotesTab;
  /** Sheet appear waits until quotes/reposts (or error) can paint. */
  onThreadPainted?: () => void;
}

function contentPathFor(root: PostRow): string {
  return root.groupId
    ? `${root.accountId}/groups/${root.groupId}/content/post/${root.postId}`
    : `${root.accountId}/post/${root.postId}`;
}

/** Quotes + reposts screen — amplification lives here, off the thread. */
export function PostQuotesPanel({
  author,
  postId,
  initial = null,
  embedded = false,
  initialTab = 'quotes',
  onThreadPainted,
}: PostQuotesPanelProps) {
  seedScarceEmbedsFromSsr(initial?.scarceEmbeds);
  const router = useRouter();
  const { setTxResult } = useAppTransactionFeedback();
  const [loadState, setLoadState] = useState<LoadState>(() =>
    initial ? 'ready' : 'loading'
  );
  const [root, setRoot] = useState<PostRow | null>(() => initial?.root ?? null);
  const [quotes, setQuotes] = useState<PostRow[]>(() => initial?.quotes ?? []);
  const [reposters, setReposters] = useState<ReposterRow[]>(
    () => initial?.reposters ?? []
  );
  const [hasMoreQuotes, setHasMoreQuotes] = useState(
    () => initial?.hasMoreQuotes ?? false
  );
  const [hasMoreReposters, setHasMoreReposters] = useState(
    () => initial?.hasMoreReposters ?? false
  );
  const [quotesSettled, setQuotesSettled] = useState(
    () => initial?.quotesSettled ?? false
  );
  const [repostersSettled, setRepostersSettled] = useState(
    () => initial?.repostersSettled ?? false
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreInFlightRef = useRef(false);
  /** Append failure parks the sentinel; the retry button takes over. */
  const [loadMoreError, setLoadMoreError] = useState<QuotesTab | null>(null);
  const [activeTab, setActiveTab] = useState<QuotesTab>(
    initialTab === 'reposts' ? 'reposts' : 'quotes'
  );
  const pinRepostsRef = useRef(initialTab === 'reposts');
  const [error, setError] = useState<string | null>(null);
  /** Load-more pages must survive a slow soft refresh of page one. */
  const paginatedQuotesRef = useRef(false);
  const paginatedRepostersRef = useRef(false);
  const quotesLatestRef = useRef(quotes);
  const repostersLatestRef = useRef(reposters);
  const hasMoreQuotesLatestRef = useRef(hasMoreQuotes);
  const hasMoreRepostersLatestRef = useRef(hasMoreReposters);
  quotesLatestRef.current = quotes;
  repostersLatestRef.current = reposters;
  hasMoreQuotesLatestRef.current = hasMoreQuotes;
  hasMoreRepostersLatestRef.current = hasMoreReposters;

  const refresh = useCallback(
    async (options: { background?: boolean } = {}) => {
      const background = Boolean(options.background);
      if (!background) {
        setLoadState('loading');
        setError(null);
      }
      try {
        const client = createReadOnlyOnSocialClient();
        const fetchedRoot = await fetchIndexedPost({ author, postId });
        if (background && !fetchedRoot) return;
        if (!fetchedRoot) {
          setLoadState('missing');
          return;
        }
        const path = contentPathFor(fetchedRoot);
        const [quotesResult, repostersResult] = await Promise.allSettled([
          client.query.threads.quotesByPath(path, {
            limit: POST_QUOTES_PAGE_SIZE,
            order: 'desc',
          }),
          client.query.threads.repostersByPath(path, {
            limit: POST_REPOSTERS_PAGE_SIZE,
          }),
        ]);
        const quotesFetchOk = quotesResult.status === 'fulfilled';
        const repostersFetchOk = repostersResult.status === 'fulfilled';
        const fetchedQuotes = quotesFetchOk ? quotesResult.value : [];
        const fetchedReposters = repostersFetchOk ? repostersResult.value : [];
        const replaceQuotes = shouldReplacePaginatedList({
          background,
          paginated: paginatedQuotesRef.current,
        });
        const replaceReposters = shouldReplacePaginatedList({
          background,
          paginated: paginatedRepostersRef.current,
        });
        setRoot(fetchedRoot);
        const nextQuotes = replaceQuotes
          ? fetchedQuotes
          : quotesLatestRef.current;
        const nextReposters = replaceReposters
          ? fetchedReposters
          : repostersLatestRef.current;
        const hasMoreQuotesNext = replaceQuotes
          ? fetchedQuotes.length >= POST_QUOTES_PAGE_SIZE
          : hasMoreQuotesLatestRef.current;
        const hasMoreRepostersNext = replaceReposters
          ? fetchedReposters.length >= POST_REPOSTERS_PAGE_SIZE
          : hasMoreRepostersLatestRef.current;
        if (replaceQuotes) {
          setQuotes(fetchedQuotes);
          setHasMoreQuotes(hasMoreQuotesNext);
        }
        if (replaceReposters) {
          setReposters(fetchedReposters);
          setHasMoreReposters(hasMoreRepostersNext);
        }
        if (quotesFetchOk) {
          setQuotesSettled(true);
        }
        if (repostersFetchOk) {
          setRepostersSettled(true);
        }
        writeQuotesSession(path, {
          root: fetchedRoot,
          quotes: nextQuotes,
          reposters: nextReposters,
          hasMoreQuotes: hasMoreQuotesNext,
          hasMoreReposters: hasMoreRepostersNext,
          engagement: {},
          scarceEmbeds: {},
          quotesSettled: quotesFetchOk,
          repostersSettled: repostersFetchOk,
        });
        if (!background) setLoadState('ready');
      } catch {
        if (background) return;
        setLoadState('error');
        setError(emptyCopyWhenOffline(emptyCopy.couldntLoadQuotes));
      }
    },
    [author, postId]
  );

  const paintedKeyRef = useRef<string | null>(
    initial ? `${author}/${postId}` : null
  );
  const routeKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const key = `${author}/${postId}`;
    if (routeKeyRef.current !== null && routeKeyRef.current !== key) {
      setQuotesSettled(false);
      setRepostersSettled(false);
    }
    routeKeyRef.current = key;
    // New root — load-more flags belong to the previous post.
    paginatedQuotesRef.current = false;
    paginatedRepostersRef.current = false;
    // One load per setup. A second effect pass must not blank a painted card.
    queueMicrotask(() => {
      if (cancelled) return;
      const plan = planThreadLoad(paintedKeyRef.current, key);
      paintedKeyRef.current = plan.paintedKey;
      void refresh({ background: plan.background });
    });
    return () => {
      cancelled = true;
    };
  }, [author, postId, refresh]);

  const profileIds = useMemo(() => {
    const ids = new Set<string>();
    if (root) ids.add(root.accountId);
    for (const quote of quotes) ids.add(quote.accountId);
    for (const row of reposters) ids.add(row.accountId);
    return Array.from(ids);
  }, [root, quotes, reposters]);
  const postAuthorProfiles = usePostAuthorProfiles(profileIds);

  /** Quotes of this post cite the root — seed the shared resolve map. */
  const quotedPosts = useMemo(() => {
    if (!root) return {};
    return { [contentPathFor(root)]: root };
  }, [root]);
  const hrefForPost = (target: PostRow) => postThreadPath(target);

  const syncReachTabToUrl = useCallback(
    (tab: QuotesTab) => {
      if (embedded || !root) return;
      const next = withPostQuotesTab(
        postQuotesPath({
          accountId: root.accountId,
          postId: root.postId,
          groupId: root.groupId,
        }),
        tab
      );
      if (typeof window === 'undefined') return;
      const current = `${window.location.pathname}${window.location.search}`;
      if (current === next) return;
      router.replace(next, { scroll: false });
    },
    [embedded, root, router]
  );

  const loadMore = useCallback(
    (tab: QuotesTab) => {
      if (loadMoreInFlightRef.current || !root) return;
      loadMoreInFlightRef.current = true;
      setLoadingMore(true);
      const path = contentPathFor(root);
      const quoteCursor = quoteLoadMoreCursor(quotes);
      const reposterCursor = reposterLoadMoreCursor(reposters);
      void (async () => {
        try {
          const client = createReadOnlyOnSocialClient();
          if (tab === 'quotes') {
            const page = await client.query.threads.quotesByPath(path, {
              limit: POST_QUOTES_PAGE_SIZE,
              order: 'desc',
              ...quoteCursor,
            });
            paginatedQuotesRef.current = true;
            setQuotes((current) => {
              const seen = new Set(current.map(postKey));
              const fresh = page.filter((post) => {
                const key = postKey(post);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              });
              return [...current, ...fresh];
            });
            setHasMoreQuotes(page.length >= POST_QUOTES_PAGE_SIZE);
          } else {
            const page = await client.query.threads.repostersByPath(path, {
              limit: POST_REPOSTERS_PAGE_SIZE,
              ...reposterCursor,
            });
            paginatedRepostersRef.current = true;
            setReposters((current) => {
              const seen = new Set(
                current.map((row) => `${row.accountId}:${row.repostId}`)
              );
              const fresh = page.filter((row) => {
                const key = `${row.accountId}:${row.repostId}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              });
              return [...current, ...fresh];
            });
            setHasMoreReposters(page.length >= POST_REPOSTERS_PAGE_SIZE);
          }
          setLoadMoreError(null);
        } catch {
          // Keep the current list; the retry button takes over from the sentinel.
          setLoadMoreError(tab);
        } finally {
          loadMoreInFlightRef.current = false;
          setLoadingMore(false);
        }
      })();
    },
    [root, quotes, reposters]
  );

  const quotesScrollRef = useRef<HTMLDivElement | null>(null);
  const repostersScrollRef = useRef<HTMLDivElement | null>(null);
  const quotesSentinelRef = useRef<HTMLDivElement | null>(null);
  const repostersSentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreQuotes = useCallback(() => {
    loadMore('quotes');
  }, [loadMore]);
  const loadMoreReposters = useCallback(() => {
    loadMore('reposts');
  }, [loadMore]);
  useInfiniteScrollSentinel({
    scrollRootRef: quotesScrollRef,
    sentinelRef: quotesSentinelRef,
    enabled:
      activeTab === 'quotes' &&
      hasMoreQuotes &&
      quotes.length > 0 &&
      !loadingMore &&
      loadMoreError !== 'quotes',
    onIntersect: loadMoreQuotes,
  });
  useInfiniteScrollSentinel({
    scrollRootRef: repostersScrollRef,
    sentinelRef: repostersSentinelRef,
    enabled:
      activeTab === 'reposts' &&
      hasMoreReposters &&
      reposters.length > 0 &&
      !loadingMore &&
      loadMoreError !== 'reposts',
    onIntersect: loadMoreReposters,
  });

  const backHref = root
    ? postThreadPath(root)
    : postThreadPath({ accountId: author, postId });

  const trackHost = usePostQuotesTrackHost();
  const pagerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const settledRef = useRef<QuotesTab>(activeTab);

  // Each tab page owns a vertical scroller; the window hosts sit inside them.
  const quotesListRef = useRef<HTMLDivElement>(null);
  const repostersListRef = useRef<HTMLDivElement>(null);
  const quoteKeys = useMemo(() => quotes.map(postKey), [quotes]);
  const quoteEstimates = useMemo(
    () =>
      quotes.map((quote) =>
        feedBlockEstimatePx({ posts: [quote] }, quotedPosts)
      ),
    [quotes, quotedPosts]
  );
  const reposterKeys = useMemo(
    () => reposters.map((row) => `${row.accountId}:${row.repostId}`),
    [reposters]
  );
  const quotesWindow = useFeedWindow({
    keys: quoteKeys,
    hostRef: quotesListRef,
    anchorQuery: SECONDARY_ANCHOR_QUERY,
    estimate: quoteEstimates,
  });
  const repostersWindow = useFeedWindow({
    keys: reposterKeys,
    hostRef: repostersListRef,
    anchorQuery: SECONDARY_ANCHOR_QUERY,
    estimate: 76,
  });
  // Fetch mounted quote band (+1 pad) plus root; retain all quotes for paint.
  const engagementPosts = useMemo(() => {
    const from = Math.max(0, quotesWindow.start - 1);
    const to = Math.min(quotes.length, quotesWindow.end + 1);
    return [...(root ? [root] : []), ...quotes.slice(from, to)];
  }, [root, quotes, quotesWindow.start, quotesWindow.end]);
  const retainEngagementPosts = useMemo(
    () => [...(root ? [root] : []), ...quotes],
    [root, quotes]
  );
  const {
    engagement,
    toggleReaction,
    toggleSave,
    isReactionPending,
    isSavePending,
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
  // Indexer totals for tab counts — loaded arrays are page-limited.
  const rootEngagement = root ? engagement[postKey(root)] : undefined;
  const { quoteTotal, repostTotal } = resolveThreadShareTotals({
    quoteCount: rootEngagement?.quoteCount,
    repostCount: rootEngagement?.repostCount,
    localQuotes: quotes.length,
    localReposts: reposters.length,
  });
  const threadCountsReady = rootEngagement?.threadCountsReady;
  const showQuotesEmpty = reachListShowsEmpty({
    settled: quotesSettled,
    rowCount: quotes.length,
    indexerTotal: quoteTotal,
    threadCountsReady,
  });
  const showQuotesPending = reachListShowsPending({
    settled: quotesSettled,
    rowCount: quotes.length,
    indexerTotal: quoteTotal,
    threadCountsReady,
  });
  const showRepostersEmpty = reachListShowsEmpty({
    settled: repostersSettled,
    rowCount: reposters.length,
    indexerTotal: repostTotal,
    threadCountsReady,
  });
  const showRepostersPending = reachListShowsPending({
    settled: repostersSettled,
    rowCount: reposters.length,
    indexerTotal: repostTotal,
    threadCountsReady,
  });

  const placeThumb = useCallback(() => {
    const pager = pagerRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!track || !thumb) return;
    const buttons = [...track.querySelectorAll<HTMLElement>('[role="tab"]')];
    const first = buttons[0];
    const second = buttons[1];
    if (!first || !second) return;
    const width = pager?.clientWidth ?? 0;
    const progress =
      width > 0
        ? Math.min(1, Math.max(0, (pager?.scrollLeft ?? 0) / width))
        : activeTab === 'reposts'
          ? 1
          : 0;
    positionSlidingTabThumbLerp(thumb, first, second, progress);
  }, [activeTab]);

  // Full page: OsRouteSettle fades cover with `--os-motion-appear` (same as
  // personal/guild permalink). Sheets reuse the place-layer settle +
  // `presentation="appear"` — no second skeleton language here.
  const pageReady =
    loadState === 'missing' ||
    loadState === 'error' ||
    (loadState === 'ready' && Boolean(root));

  useLayoutEffect(() => {
    if (!pageReady) return;
    // Open at the top — nested Lenis roots can keep a stale mid-list target
    // across the opacity hold (main reset the sheet body; quotes scroll here).
    for (const node of [quotesScrollRef.current, repostersScrollRef.current]) {
      if (!node) continue;
      node.scrollTop = 0;
      adoptAppLenisScroll(node);
    }
    onThreadPainted?.();
  }, [onThreadPainted, pageReady]);

  useLayoutEffect(() => {
    if (loadState !== 'ready') return;
    const sync = () => {
      const pager = pagerRef.current;
      if (pinRepostsRef.current && pager && pager.clientWidth > 0) {
        pager.scrollLeft = pager.clientWidth;
        settledRef.current = 'reposts';
        pinRepostsRef.current = false;
      }
      placeThumb();
    };
    sync();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => sync());
    observer.observe(track);
    const pager = pagerRef.current;
    if (pager) observer.observe(pager);
    return () => observer.disconnect();
  }, [loadState, placeThumb, quoteTotal, repostTotal, trackHost]);

  useEffect(() => {
    const pager = pagerRef.current;
    if (!pager || loadState !== 'ready') return;
    const onScroll = () => {
      placeThumb();
      if (pager.clientWidth <= 0) return;
      const next: QuotesTab =
        pager.scrollLeft / pager.clientWidth > 0.5 ? 'reposts' : 'quotes';
      if (settledRef.current === next) return;
      settledRef.current = next;
      setActiveTab(next);
      syncReachTabToUrl(next);
    };
    pager.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', placeThumb);
    return () => {
      pager.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', placeThumb);
    };
  }, [loadState, placeThumb, syncReachTabToUrl]);

  const selectTab = (tab: QuotesTab) => {
    settledRef.current = tab;
    setActiveTab(tab);
    syncReachTabToUrl(tab);
    const pager = pagerRef.current;
    if (!pager || pager.clientWidth <= 0) return;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    pager.scrollTo({
      left: (tab === 'reposts' ? 1 : 0) * pager.clientWidth,
      behavior: reduce ? 'auto' : 'smooth',
    });
  };

  const track = (
    <div
      ref={trackRef}
      className="app-storage-mode-toggle os-sliding-tab-track os-sliding-tab-track--chrome post-quotes-track"
      role="tablist"
      aria-label="Quotes and reposts"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        selectTab(event.key === 'ArrowRight' ? 'reposts' : 'quotes');
      }}
    >
      <span ref={thumbRef} className="os-sliding-tab-thumb" aria-hidden />
      <button
        type="button"
        role="tab"
        id="post-quotes-tab-quotes"
        aria-controls="post-quotes-page-quotes"
        aria-selected={activeTab === 'quotes'}
        tabIndex={activeTab === 'quotes' ? 0 : -1}
        className={`app-storage-mode os-disabled-ink${activeTab === 'quotes' ? ' is-active' : ''}`}
        onClick={() => selectTab('quotes')}
      >
        Quotes
        <span className="app-storage-mode-count">{quoteTotal}</span>
      </button>
      <button
        type="button"
        role="tab"
        id="post-quotes-tab-reposts"
        aria-controls="post-quotes-page-reposts"
        aria-selected={activeTab === 'reposts'}
        tabIndex={activeTab === 'reposts' ? 0 : -1}
        className={`app-storage-mode os-disabled-ink${activeTab === 'reposts' ? ' is-active' : ''}`}
        onClick={() => selectTab('reposts')}
      >
        Reposts
        <span className="app-storage-mode-count">{repostTotal}</span>
      </button>
    </div>
  );

  const body = (
    <div
      className={
        loadState === 'ready' && root
          ? 'post-quotes-screen'
          : `${GUILDS_PAGE_CLASS} post-quotes-screen`
      }
    >
      {loadState === 'missing' ? (
        <section className="guild-state-card">
          <p>{emptyCopyWhenOffline(emptyCopy.postNotFound)}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {loadState === 'error' ? (
        <section className="guild-state-card is-error">
          <p>{emptyCopyWhenOffline(error ?? emptyCopy.couldntLoadQuotes)}</p>
          <OsEmptyAction onClick={() => void refresh()}>Retry</OsEmptyAction>
        </section>
      ) : null}

      {loadState === 'ready' && root ? (
        <>
          {!embedded ? (
            <section
              className="post-quotes-root-context"
              aria-label="Original post"
            >
              <ResolvedFeedPostCard
                post={root}
                quotedPosts={quotedPosts}
                postAuthorProfiles={postAuthorProfiles}
                hrefForPost={hrefForPost}
                avatarPriority="eager"
                showRelationBadge={false}
                authorProfiles={postAuthorProfiles}
                engagement={engagement}
                isReactionPending={isReactionPending}
                isSavePending={isSavePending}
                onToggleReaction={toggleReaction}
                onToggleSave={toggleSave}
                pollTallyFor={pollTallyFor}
                isPollVotePending={isPollVotePending}
                onPollVote={(post, optionIndex) => {
                  void castVote(post, optionIndex);
                }}
              />
              <Divider variant="section" className="post-quotes-root-divider" />
            </section>
          ) : null}
          <div ref={pagerRef} className="post-quotes-pager os-scrollbar-none">
            <div
              id="post-quotes-page-quotes"
              className="post-quotes-page"
              role="tabpanel"
              aria-labelledby="post-quotes-tab-quotes"
              aria-hidden={activeTab !== 'quotes'}
              inert={activeTab !== 'quotes'}
            >
              <div
                ref={quotesScrollRef}
                className={`${GUILDS_PAGE_CLASS} post-quotes-page-scroll`}
              >
                {/* Lenis guards read the event path below the scroll root, so
                  the horizontal guard lives one level in — sideways trackpad
                  swipes keep driving the snap pager natively. */}
                <div ref={quotesListRef} data-lenis-prevent-horizontal>
                  {quotesWindow.windowed && quotesWindow.topSpacer > 0 ? (
                    <div
                      style={{ height: quotesWindow.topSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="top"
                    />
                  ) : null}
                  {quotes.length > 0 ? (
                    quotes
                      .slice(quotesWindow.start, quotesWindow.end)
                      .map((quote, sliceIndex) => {
                        const index = quotesWindow.start + sliceIndex;
                        return (
                          <div
                            key={postKey(quote)}
                            ref={quotesWindow.registerRow(postKey(quote))}
                            data-secondary-key={postKey(quote)}
                          >
                            <Divider
                              variant="item"
                              className={
                                index > 0
                                  ? 'post-row-divider'
                                  : 'post-row-divider post-row-divider--leading-hidden'
                              }
                            />
                            <ResolvedFeedPostCard
                              post={quote}
                              quotedPosts={quotedPosts}
                              postAuthorProfiles={postAuthorProfiles}
                              hrefForPost={hrefForPost}
                              avatarPriority={profileAvatarPriorityForIndex(
                                index
                              )}
                              showRelationBadge={false}
                              authorProfiles={postAuthorProfiles}
                              engagement={engagement}
                              isReactionPending={isReactionPending}
                              isSavePending={isSavePending}
                              onToggleReaction={toggleReaction}
                              onToggleSave={toggleSave}
                              pollTallyFor={pollTallyFor}
                              isPollVotePending={isPollVotePending}
                              onPollVote={(post, optionIndex) => {
                                void castVote(post, optionIndex);
                              }}
                            />
                          </div>
                        );
                      })
                  ) : showQuotesEmpty ? (
                    <FeedStandingEmpty
                      className="post-quotes-tab-empty"
                      primary={emptyCopy.noQuotesYet}
                    />
                  ) : showQuotesPending ? (
                    <div aria-busy="true" aria-live="polite">
                      <p className="sr-only">Loading quotes…</p>
                      <PostRowSkeleton rows={3} />
                    </div>
                  ) : null}
                  {quotesWindow.windowed && quotesWindow.bottomSpacer > 0 ? (
                    <div
                      style={{ height: quotesWindow.bottomSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="bottom"
                    />
                  ) : null}
                </div>
                {hasMoreQuotes ? (
                  loadMoreError === 'quotes' ? (
                    <OsLoadMore
                      onClick={() => {
                        setLoadMoreError(null);
                        void loadMore('quotes');
                      }}
                      pending={loadingMore}
                      disabled={loadingMore}
                    >
                      {loadingMore ? 'Loading…' : 'Try again'}
                    </OsLoadMore>
                  ) : (
                    <>
                      <div
                        ref={quotesSentinelRef}
                        className="post-quotes-load-sentinel"
                        aria-hidden="true"
                      />
                      {loadingMore && activeTab === 'quotes' ? (
                        <div className="list-append-pending">
                          <PulsingDots size="sm" label="Loading more" />
                        </div>
                      ) : null}
                    </>
                  )
                ) : null}
              </div>
            </div>
            <div
              id="post-quotes-page-reposts"
              className="post-quotes-page"
              role="tabpanel"
              aria-labelledby="post-quotes-tab-reposts"
              aria-hidden={activeTab !== 'reposts'}
              inert={activeTab !== 'reposts'}
            >
              <div
                ref={repostersScrollRef}
                className={`${GUILDS_PAGE_CLASS} post-quotes-page-scroll`}
              >
                <div ref={repostersListRef} data-lenis-prevent-horizontal>
                  {repostersWindow.windowed && repostersWindow.topSpacer > 0 ? (
                    <div
                      style={{ height: repostersWindow.topSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="top"
                    />
                  ) : null}
                  {reposters.length > 0 ? (
                    reposters
                      .slice(repostersWindow.start, repostersWindow.end)
                      .map((row, sliceIndex) => {
                        const index = repostersWindow.start + sliceIndex;
                        const rowKey = `${row.accountId}:${row.repostId}`;
                        const profile = postAuthorProfiles[row.accountId];
                        const name = displayName(
                          row.accountId,
                          profile?.displayName
                        );
                        return (
                          <div
                            key={rowKey}
                            ref={repostersWindow.registerRow(rowKey)}
                            data-secondary-key={rowKey}
                          >
                            {index > 0 ? (
                              <Divider
                                variant="item"
                                className="post-row-divider"
                              />
                            ) : null}
                            <Link
                              href={portfolioPath(row.accountId)}
                              className="post-quotes-repost-row"
                              scroll={false}
                            >
                              <AccountAvatar
                                accountId={row.accountId}
                                kind={profile?.kind}
                                src={profile?.avatarUrl ?? null}
                                fallbackInitial={name}
                                size="lg"
                                className="post-card-avatar"
                                priority={profileAvatarPriorityForIndex(index)}
                              />
                              <PostIdentityMeta
                                name={name}
                                accountId={row.accountId}
                                timestamp={row.blockTimestamp}
                              />
                              <RepeatIcon
                                className="post-quotes-repost-row-icon"
                                aria-hidden
                              />
                            </Link>
                          </div>
                        );
                      })
                  ) : showRepostersEmpty ? (
                    <FeedStandingEmpty
                      className="post-quotes-tab-empty"
                      primary={emptyCopy.noRepostsYet}
                    />
                  ) : showRepostersPending ? (
                    <div aria-busy="true" aria-live="polite">
                      <p className="sr-only">Loading reposts…</p>
                      <PostRowSkeleton rows={3} />
                    </div>
                  ) : null}
                  {repostersWindow.windowed &&
                  repostersWindow.bottomSpacer > 0 ? (
                    <div
                      style={{ height: repostersWindow.bottomSpacer }}
                      aria-hidden="true"
                      data-feed-window-spacer="bottom"
                    />
                  ) : null}
                </div>
                {hasMoreReposters ? (
                  loadMoreError === 'reposts' ? (
                    <OsLoadMore
                      onClick={() => {
                        setLoadMoreError(null);
                        void loadMore('reposts');
                      }}
                      pending={loadingMore}
                      disabled={loadingMore}
                    >
                      {loadingMore ? 'Loading…' : 'Try again'}
                    </OsLoadMore>
                  ) : (
                    <>
                      <div
                        ref={repostersSentinelRef}
                        className="post-quotes-load-sentinel"
                        aria-hidden="true"
                      />
                      {loadingMore && activeTab === 'reposts' ? (
                        <div className="list-append-pending">
                          <PulsingDots size="sm" label="Loading more" />
                        </div>
                      ) : null}
                    </>
                  )
                ) : null}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );

  const trackNode =
    loadState === 'ready' && root
      ? embedded
        ? trackHost
          ? createPortal(track, trackHost)
          : null
        : null
      : null;

  if (embedded) {
    return (
      <>
        {trackNode}
        {body}
      </>
    );
  }

  return (
    <OsAppScreen
      title={POST_REACH_TITLE}
      compactChrome
      dockBack
      glassChrome
      nestedScrollChrome
      className="post-quotes-screen-chrome"
      toolbar={
        pageReady && root ? (
          track
        ) : (
          <PostQuotesTrackSkeleton activeTab={activeTab} />
        )
      }
      backFallbackHref={backHref}
    >
      <OsRouteSettle ready={pageReady} skeleton={<PostQuotesPageSkeleton />}>
        {body}
      </OsRouteSettle>
    </OsAppScreen>
  );
}
