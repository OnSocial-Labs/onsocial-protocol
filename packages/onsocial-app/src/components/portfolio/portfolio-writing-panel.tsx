'use client';

import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PostRow } from '@onsocial/sdk';
import { PulsingDots } from '@onsocial/ui';
import { OverlayPanelChrome } from '@/components/overlay/overlay-panel-chrome';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { feedColumnSession } from '@/components/providers/feed-column-session';
import { PortfolioPersonalComposer } from '@/components/portfolio/portfolio-personal-composer';
import {
  WritingIdentityToolbar,
  WritingSearchHeading,
} from '@/components/portfolio/portfolio-writing-chrome';
import {
  PortfolioWritingList,
  type PortfolioWritingPanelProps,
} from '@/components/portfolio/portfolio-writing-list';
import { useOverlayDismiss } from '@/contexts/overlay-dismiss-context';
import {
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { useSearchDraft } from '@/hooks/use-search-draft';
import { useWritingShelfDockBack } from '@/hooks/use-writing-shelf-dock-back';
import {
  articleMatchesQuery,
  parseArticleSnapshot,
  resolveWritingListQuery,
  resolveWritingShelfCount,
  shouldShowWritingSearch,
} from '@/lib/article-post-payload';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';
import { portfolioMoodShellStyle } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { portfolioPath } from '@/lib/overlay-routes';
import {
  endPortfolioShelfHop,
  markWritingShelfArrived,
} from '@/lib/portfolio-shelf-hop';
import { consumeEssayReopen } from '@/lib/essay-return';
import { postKey } from '@/lib/post-display';
import {
  markPortfolioClientReady,
  unmarkPortfolioClientReady,
} from '@/lib/e2e-portfolio-ready';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { hydrateWritingArticleCovers } from '@/lib/hydrate-writing-article-covers';
import {
  fetchAuthorArticleWindow,
  WRITING_SHELF_FETCH_LIMIT,
} from '@/lib/load-portfolio-writing';
import { filterDeletedPersonalPosts } from '@/features/home/personal-post-delete';
import { usePersonalPostDeleteEpoch } from '@/features/home/use-personal-post-deleted';

export type { PortfolioWritingPanelProps };

function useWritingShelfState(articleCount: number) {
  const search = useSearchDraft('');
  const query = search.draft;
  /* Heading stays live. Cards use the trimmed text after a short pause. */
  const listQuery = resolveWritingListQuery(query, search.committed);
  const showSearch = shouldShowWritingSearch(articleCount);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  return { query, search, listQuery, showSearch, scrollRootRef };
}

/** One compact glass shelf — hard refresh and profile overlay share this. */
function PortfolioWritingShelf({
  mood,
  embedded = false,
  onDockBack,
  ...panel
}: PortfolioWritingPanelProps & {
  mood: ResolvedMood;
  embedded?: boolean;
  onDockBack?: () => void;
}) {
  const [moreArticles, setMoreArticles] = useState<PostRow[]>([]);
  const [moreHints, setMoreHints] = useState<
    Record<string, WritingArticleCoverHint>
  >({});
  const [liveHints, setLiveHints] = useState<
    Record<string, WritingArticleCoverHint>
  >({});
  const [hasMore, setHasMore] = useState(
    Boolean(
      panel.articleHasMore &&
        panel.articleNextBeforeBlockHeight != null &&
        panel.articleNextBeforeEventKey
    )
  );
  const nextBeforeBlockHeightRef = useRef<number | undefined>(
    panel.articleNextBeforeBlockHeight
  );
  const nextBeforeEventKeyRef = useRef<string | undefined>(
    panel.articleNextBeforeEventKey
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const deletedEpoch = usePersonalPostDeleteEpoch();
  const articles = useMemo(() => {
    const merged =
      moreArticles.length === 0
        ? panel.articles
        : [
            ...panel.articles,
            ...moreArticles.filter(
              (post) =>
                !panel.articles.some(
                  (row) =>
                    row.accountId === post.accountId &&
                    row.postId === post.postId
                )
            ),
          ];
    void deletedEpoch;
    return filterDeletedPersonalPosts(merged);
  }, [deletedEpoch, moreArticles, panel.articles]);
  const coverHints = useMemo(
    () => ({ ...liveHints, ...panel.coverHints, ...moreHints }),
    [liveHints, moreHints, panel.coverHints]
  );

  const { query, search, listQuery, showSearch, scrollRootRef } =
    useWritingShelfState(articles.length);
  const { openFeedRead } = usePostThreadLayer();
  const placeDepth = usePlaceDepth();
  const columnSession = feedColumnSession(placeDepth);

  const openShelfArticle = useCallback(
    (post: PostRow) => {
      const title =
        parseArticleSnapshot(post.value)?.title?.trim() || null;
      openFeedRead({
        post,
        body: post,
        holding: false,
        documentTitle: title,
        book: null,
        shelf: {
          coverHint: coverHints[postKey(post)] ?? null,
          articles,
          coverHints,
        },
      });
    },
    [articles, coverHints, openFeedRead]
  );
  const openShelfArticleRef = useRef(openShelfArticle);
  openShelfArticleRef.current = openShelfArticle;

  useEffect(() => {
    setMoreArticles([]);
    setMoreHints({});
    setLiveHints({});
    nextBeforeBlockHeightRef.current = panel.articleNextBeforeBlockHeight;
    nextBeforeEventKeyRef.current = panel.articleNextBeforeEventKey;
    setHasMore(
      Boolean(
        panel.articleHasMore &&
          panel.articleNextBeforeBlockHeight != null &&
          panel.articleNextBeforeEventKey
      )
    );
    setMoreFailed(false);
  }, [
    panel.accountId,
    panel.articleHasMore,
    panel.articleNextBeforeBlockHeight,
    panel.articleNextBeforeEventKey,
  ]);

  useEffect(() => {
    if (panel.articles.length === 0) return;
    let cancelled = false;
    const os = createReadOnlyOnSocialClient();
    void hydrateWritingArticleCovers(panel.articles, os)
      .then((hints) => {
        if (!cancelled) setLiveHints((current) => ({ ...current, ...hints }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [panel.accountId, panel.articles]);

  useEffect(() => {
    markPortfolioClientReady();
    return () => unmarkPortfolioClientReady();
  }, []);

  useEffect(() => {
    let match: PostRow | null = null;
    for (const post of panel.articles) {
      if (consumeEssayReopen(post.accountId, post.postId)) {
        match = post;
        break;
      }
    }
    if (!match) return;
    const id = window.setTimeout(() => openShelfArticleRef.current(match!), 0);
    return () => window.clearTimeout(id);
  }, [panel.articles]);
  /* Overlay: mood wash lives on the glass sheet — keep the screen clear. */
  const moodId = embedded ? null : mood.id;
  const moodStyle = embedded
    ? undefined
    : portfolioMoodShellStyle(mood.cssVars);
  const matchCount = useMemo(
    () =>
      articles.filter((post) => articleMatchesQuery(post, listQuery)).length,
    [articles, listQuery]
  );
  const shelfCount = resolveWritingShelfCount(
    articles.length,
    matchCount,
    listQuery
  );

  const loadMoreArticles = useCallback(() => {
    if (!hasMore || loadingMore) return;
    const before = nextBeforeBlockHeightRef.current;
    const beforeKey = nextBeforeEventKeyRef.current;
    if (before == null || !beforeKey) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void (async () => {
      try {
        const os = createReadOnlyOnSocialClient();
        const page = await fetchAuthorArticleWindow(
          os,
          panel.accountId,
          { beforeBlockHeight: before, beforePostKey: beforeKey },
          WRITING_SHELF_FETCH_LIMIT
        );
        const hints =
          page.articles.length > 0
            ? await hydrateWritingArticleCovers(page.articles, os)
            : {};
        setMoreArticles((current) => [...current, ...page.articles]);
        setMoreHints((current) => ({ ...current, ...hints }));
        setHasMore(page.hasMore);
        nextBeforeBlockHeightRef.current = page.nextBeforeBlockHeight;
        nextBeforeEventKeyRef.current = page.nextBeforeEventKey;
      } catch {
        setMoreFailed(true);
      } finally {
        setLoadingMore(false);
      }
    })();
  }, [hasMore, loadingMore, panel.accountId]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled: hasMore && !loadingMore && !moreFailed,
    onIntersect: loadMoreArticles,
  });

  return (
    <OsAppScreen
      title="Writing"
      compactChrome
      glassChrome
      scrollTuck="search"
      leading={null}
      dockBack
      onDockBack={onDockBack}
      backFallbackHref={portfolioPath(panel.accountId)}
      moodId={moodId}
      moodStyle={moodStyle}
      scrollRootRef={scrollRootRef}
      feedSession={columnSession}
      embedded={embedded}
      heading={
        <WritingSearchHeading
          query={query}
          onQueryChange={search.setDraft}
          onFocus={search.onFocus}
          onBlur={search.onBlur}
        />
      }
      toolbar={
        <WritingIdentityToolbar
          accountId={panel.accountId}
          titleLabel={panel.titleLabel}
          avatarUrl={panel.avatarUrl}
          articleCount={shelfCount}
        />
      }
    >
      <PortfolioPersonalComposer
        pageAccountId={panel.accountId}
        dockPen="article"
      />
      <OsPageBodyAppear>
        <PortfolioWritingList
          {...panel}
          articles={articles}
          coverHints={coverHints}
          query={listQuery}
          showSearch={showSearch}
          onOpenArticle={openShelfArticle}
        />
      </OsPageBodyAppear>
      {loadingMore ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
      {moreFailed ? (
        <OsChromeListAlert
          message="Couldn’t load more."
          retryLabel="Retry"
          onRetry={loadMoreArticles}
        />
      ) : null}
      {hasMore ? (
        <div
          ref={loadMoreRef}
          className="standing-panel-sentinel"
          aria-hidden
        />
      ) : null}
    </OsAppScreen>
  );
}

/** Hard refresh / shared Writing URL. */
export function PortfolioWritingScreen({
  mood,
  ...panel
}: PortfolioWritingPanelProps & { mood: ResolvedMood }) {
  const onDockBack = useWritingShelfDockBack(panel.accountId);
  return (
    <PortfolioWritingShelf mood={mood} onDockBack={onDockBack} {...panel} />
  );
}

/** Soft-nav Writing overlay — same compact chrome as hard refresh. */
export function PortfolioWritingOverlay({
  mood,
  ...panel
}: PortfolioWritingPanelProps & { mood: ResolvedMood }) {
  const dismiss = useOverlayDismiss();

  useLayoutEffect(() => {
    markWritingShelfArrived();
    const hideFaceMs = 320;
    const id = window.setTimeout(() => endPortfolioShelfHop(), hideFaceMs);
    return () => {
      window.clearTimeout(id);
      if (!window.location.pathname.includes('/writing')) {
        endPortfolioShelfHop();
      }
    };
  }, []);

  return (
    <>
      <OverlayPanelChrome ariaTitle="Writing" hideTitle />
      <PortfolioWritingShelf
        mood={mood}
        embedded
        onDockBack={dismiss}
        {...panel}
      />
    </>
  );
}
