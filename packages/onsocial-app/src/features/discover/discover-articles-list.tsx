'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { ChevronLeftIcon, NoteTextFillIcon, PulsingDots } from '@onsocial/ui';
import { OsAppChromeNavSearch } from '@/components/app/os-app-chrome-nav-search';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { DiscoverArticleRow } from '@/features/discover/discover-article-row';
import { useOpenDiscoverArticle } from '@/features/discover/use-open-discover-article';
import { OsSlideOverScreen } from '@/components/app/os-slide-over-screen';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import {
  DISCOVER_ARTICLE_PAGE,
  searchDiscoverArticles,
  type DiscoverCatalogArticle,
} from '@/features/discover/discover-catalog-search';
import {
  isDiscoverCatalogQuery,
  type ArticleSearchCursor,
} from '@/features/discover/discover-catalog';
import { DISCOVER_SEARCH_DEBOUNCE_MS } from '@/features/discover/discover-omni-search';
import {
  discoverArticleCoverKey,
  useDiscoverArticleCovers,
} from '@/features/discover/use-discover-article-covers';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { PROFILE_SEARCH_MAX_QUERY_LENGTH } from '@/lib/profile-account-search';
import { SHEET_Z } from '@/lib/sheet-z';
import { isPersonalPostDeleted } from '@/features/home/personal-post-delete';
import { usePersonalPostDeleteEpoch } from '@/features/home/use-personal-post-deleted';

/**
 * The rest of a Discover article search. The header is the same search field
 * as Market and Events, holding the word. A row opens the reader over this
 * list. Back returns here, then to the search.
 */
export function DiscoverArticlesList({
  query,
  open,
  parked = false,
  yielded = false,
  onClose,
  onClosed,
}: {
  query: string;
  open: boolean;
  /** Covered by a Read or a profile hop. Stay mounted. */
  parked?: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  onClose: () => void;
  onClosed?: () => void;
}) {
  const [draft, setDraft] = useState(query);
  const [trackedQuery, setTrackedQuery] = useState(query);
  if (query !== trackedQuery) {
    setTrackedQuery(query);
    setDraft(query);
  }
  const [rows, setRows] = useState<DiscoverCatalogArticle[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const trimmed = draft.trim();
  const deletedEpoch = usePersonalPostDeleteEpoch();
  const visibleRows = useMemo(() => {
    void deletedEpoch;
    return rows.filter((row) => !isPersonalPostDeleted(row));
  }, [rows, deletedEpoch]);
  const authors = usePostAuthorProfiles(rows.map((row) => row.accountId));
  const { covers, posts } = useDiscoverArticleCovers(rows);
  const { engagement } = usePostEngagement(posts);
  const openArticle = useOpenDiscoverArticle(posts, covers);
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const parkedScrollRef = useRef(0);
  const parkedRef = useRef(parked);
  // Scroll can fire while the essay covers the list, before effects run.
  /* eslint-disable react-hooks/refs -- park flag must be current before commit */
  parkedRef.current = parked;
  /* eslint-enable react-hooks/refs */
  const rowKeys = useMemo(
    () => visibleRows.map((row) => `${row.accountId}/${row.postId}`),
    [visibleRows]
  );
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys: rowKeys,
      hostRef: listRef,
      anchorQuery: SECONDARY_ANCHOR_QUERY,
      estimate: 112,
    });

  // A yielded list can lose its scroll while the essay covers it. Keep the
  // offset from before the cover and put it back when this list is on top.
  useEffect(() => {
    const body = scrollRootRef.current;
    if (!body || parked) return;
    const onScroll = () => {
      // Covering the list can nudge scrollTop before this listener is removed.
      if (parkedRef.current) return;
      parkedScrollRef.current = body.scrollTop;
    };
    parkedScrollRef.current = body.scrollTop;
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => body.removeEventListener('scroll', onScroll);
  }, [parked, open, loading]);

  useLayoutEffect(() => {
    const body = scrollRootRef.current;
    if (!body) return;
    if (body.scrollTop !== parkedScrollRef.current) {
      body.scrollTop = parkedScrollRef.current;
    }
  }, [parked]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (!isDiscoverCatalogQuery(trimmed)) {
        setRows([]);
        setHasMore(false);
        setLoading(false);
        return;
      }
      setRows([]);
      setHasMore(false);
      setLoadMoreFailed(false);
      setLoading(true);
      void searchDiscoverArticles(trimmed, { limit: DISCOVER_ARTICLE_PAGE })
        .then((page) => {
          if (cancelled) return;
          setRows(page.items);
          setHasMore(page.hasMore);
        })
        .catch(() => {
          if (!cancelled) {
            setRows([]);
            setHasMore(false);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, DISCOVER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [open, trimmed]);

  const loadMore = useCallback(() => {
    const last = rows[rows.length - 1];
    if (!last || loading || loadingMore || !isDiscoverCatalogQuery(trimmed)) {
      return;
    }
    const before: ArticleSearchCursor = {
      blockHeight: last.blockHeight,
      postId: last.postId,
    };
    setLoadingMore(true);
    setLoadMoreFailed(false);
    void searchDiscoverArticles(trimmed, {
      limit: DISCOVER_ARTICLE_PAGE,
      before,
    })
      .then((page) => {
        setRows((current) => [...current, ...page.items]);
        setHasMore(page.hasMore);
      })
      .catch(() => {
        setLoadMoreFailed(true);
      })
      .finally(() => {
        setLoadingMore(false);
      });
  }, [loading, loadingMore, rows, trimmed]);

  useInfiniteScrollSentinel({
    sentinelRef: loadMoreRef,
    enabled:
      open &&
      hasMore &&
      rows.length > 0 &&
      !loading &&
      !loadingMore &&
      !loadMoreFailed,
    onIntersect: loadMore,
  });

  const retryLoadMore = () => {
    loadMore();
  };

  const openRow = (
    article: DiscoverCatalogArticle,
    event: MouseEvent<HTMLAnchorElement>
  ) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const known =
      posts.find(
        (post) =>
          post.accountId === article.accountId && post.postId === article.postId
      ) ?? null;
    openArticle(article, known, posts);
  };

  return (
    <OsSlideOverScreen
      open={open}
      yielded={yielded}
      history={false}
      // Covered / hop sheets keep data-os-slide-over. keepDock stops that
      // node from matching the tuck :has() while a Read wants the dock.
      keepDock={parked}
      scrollRootRef={scrollRootRef}
      onClose={onClose}
      onClosed={onClosed}
      title="Articles"
      compactChrome
      heading={
        <OsAppChromeNavSearch
          value={draft}
          onValueChange={setDraft}
          placeholder="Search articles"
          maxLength={PROFILE_SEARCH_MAX_QUERY_LENGTH}
          clearAriaLabel="Clear search"
          ariaLabel="Search articles"
          idleClassName="discover-nav-search-field"
          leadingIcon={
            <NoteTextFillIcon className="search-field-icon" aria-hidden />
          }
        />
      }
      closeAriaLabel="Back"
      closeIcon={<ChevronLeftIcon className="glass-sheet-close-icon" />}
      zIndex={SHEET_Z.discover}
      contentClassName="os-app-chrome-page discover-articles-list"
    >
      {loading ? <MarketListSkeleton rows={4} /> : null}
      {!loading &&
      isDiscoverCatalogQuery(trimmed) &&
      visibleRows.length === 0 ? (
        <p className="market-section-title">Nothing matches.</p>
      ) : null}
      <div ref={listRef} role="list">
        {windowed && topSpacer > 0 ? (
          <div
            style={{ height: topSpacer }}
            aria-hidden="true"
            data-feed-window-spacer="top"
          />
        ) : null}
        {visibleRows.slice(start, end).map((article) => (
          <div
            key={`${article.accountId}/${article.postId}`}
            ref={registerRow(`${article.accountId}/${article.postId}`)}
            data-secondary-key={`${article.accountId}/${article.postId}`}
          >
            <DiscoverArticleRow
              accountId={article.accountId}
              postId={article.postId}
              title={article.title}
              profileName={authors[article.accountId]?.displayName}
              avatarUrl={authors[article.accountId]?.avatarUrl}
              cover={
                covers[
                  discoverArticleCoverKey(article.accountId, article.postId)
                ]
              }
              blockTimestamp={article.blockTimestamp}
              likeCount={
                engagement[`${article.accountId}:${article.postId}`]
                  ?.reactionCount
              }
              onOpen={(event) => openRow(article, event)}
            />
          </div>
        ))}
        {windowed && bottomSpacer > 0 ? (
          <div
            style={{ height: bottomSpacer }}
            aria-hidden="true"
            data-feed-window-spacer="bottom"
          />
        ) : null}
      </div>
      {loadingMore ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
      {loadMoreFailed ? (
        <OsChromeListAlert
          message="Couldn’t load more."
          retryLabel="Retry"
          onRetry={retryLoadMore}
        />
      ) : null}
      {hasMore && !loadMoreFailed ? (
        <div
          ref={loadMoreRef}
          className="standing-panel-sentinel"
          aria-hidden
        />
      ) : null}
    </OsSlideOverScreen>
  );
}
