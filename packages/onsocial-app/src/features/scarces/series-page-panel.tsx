'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import Link from 'next/link';
import {
  Divider,
  EditPenIcon,
  OsIconAction,
  PulsingDots,
  ShopFillIcon,
} from '@onsocial/ui';
import { MediaFaceIdentity } from '@/components/profile/media-face-identity';
import { collectionCreatorNameLine } from '@/features/scarces/collection-creator-face';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useImmersiveTitleHandoff } from '@/hooks/use-immersive-title-handoff';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { CollectiblesHoldingRow } from '@/features/collectibles/collectibles-holding-row';
import { HeldEditionFollow } from '@/features/collectibles/held-edition-follow';
import {
  fetchOwnedScarcesPage,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import {
  fetchCollectionsByCreatorPage,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import {
  groupSeriesDrops,
  walkCreatorSeriesMatches,
} from '@/features/scarces/series-catalog';
import { SeriesEditSheet } from '@/features/scarces/series-edit-sheet';
import {
  fetchSeriesBrandingCached,
  seedSeriesBrandingCache,
  type SeriesBranding,
} from '@/features/scarces/series-data';
import { SeriesPageSkeleton } from '@/features/scarces/series-page-skeleton';
import {
  heldCollectionIdSet,
  ownedItemsInSeries,
  peekHeldSeriesItems,
  seriesCatalogShell,
  seriesDisplayTitle,
  seriesPageBackHref,
  seriesUseFirst,
} from '@/features/scarces/series-page-view';
import { SeriesShopRow } from '@/features/scarces/series-shop-row';
import { accountIdsEqual } from '@/lib/account-match';
import { dropCreatePath, marketCreatorPath } from '@/lib/app-routes';
import { osChromePageClassName } from '@/lib/os-chrome-page';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsRowAction } from '@/lib/os-row-action';
import { portfolioCollectiblesPath, portfolioPath } from '@/lib/overlay-routes';
import {
  groupHoldingsForRail,
  ownedScarceFromPeek,
  toPortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';

interface SeriesPagePanelProps {
  creatorId: string;
  seriesId: string;
  initialBranding: SeriesBranding | null;
  /** Creator profile avatar — Series by row only, not the series mark. */
  creatorAvatarUrl: string | null;
  /** Creator display name when known (SSR profile shell). */
  creatorDisplayName?: string | null;
  /** The creator's drops in this series, newest first (SSR). */
  drops: CollectionView[];
  /** Creator catalog continues past the first page. */
  creatorHasMore?: boolean;
}

const SERIES_CREATOR_PAGE = 48;

/** One series shop bucket list, windowed per bucket. */
export function SeriesShopGroupList({
  drops,
  nowMs,
  showCreator = false,
}: {
  drops: readonly CollectionView[];
  nowMs: number;
  showCreator?: boolean;
}) {
  const keys = useMemo(() => drops.map((drop) => drop.collectionId), [drops]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys,
      hostRef: listRef,
      anchorQuery: CATALOG_ANCHOR_QUERY,
      estimate: 112,
    });

  return (
    <div ref={listRef} className="market-listing-list" role="list">
      {windowed && topSpacer > 0 ? (
        <div
          style={{ height: topSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="top"
        />
      ) : null}
      {drops.slice(start, end).map((drop) => (
        <div
          key={drop.collectionId}
          ref={registerRow(drop.collectionId)}
          data-catalog-key={drop.collectionId}
        >
          <SeriesShopRow view={drop} nowMs={nowMs} showCreator={showCreator} />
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
  );
}

/** Public series page — use-first when held, shop catalog for visitors. */
export function SeriesPagePanel({
  creatorId,
  seriesId,
  initialBranding,
  creatorAvatarUrl,
  creatorDisplayName = null,
  drops,
  creatorHasMore = false,
}: SeriesPagePanelProps) {
  const { accountId } = useAppWallet();
  const [branding, setBranding] = useState(initialBranding);
  const [editing, setEditing] = useState(false);
  const [nowMs] = useState(() => Date.now());
  const ssrMiss = drops.length === 0;
  const [catalog, setCatalog] = useState(drops);
  const [catalogSettled, setCatalogSettled] = useState(!ssrMiss);
  const [seriesHasMore, setSeriesHasMore] = useState(creatorHasMore);
  const [seriesOffset, setSeriesOffset] = useState(
    creatorHasMore ? SERIES_CREATOR_PAGE : 0
  );
  const [seriesLoadingMore, setSeriesLoadingMore] = useState(false);
  const [seriesLoadMoreFailed, setSeriesLoadMoreFailed] = useState(false);
  const [editionPick, setEditionPick] = useState<{
    title: string;
    editions: OwnedScarceItem[];
  } | null>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const heroTitleRef = useRef<HTMLHeadingElement | null>(null);
  const seriesSentinelRef = useRef<HTMLDivElement | null>(null);
  const handoffKey = `${creatorId}:${seriesId}`;
  const collectionIds = useMemo(
    () => catalog.map((drop) => drop.collectionId).filter(Boolean),
    [catalog]
  );
  const holdMatch = useMemo(
    () => ({ creatorId, seriesId, collectionIds }),
    [collectionIds, creatorId, seriesId]
  );
  /** Owned fetch is per wallet + series — not per catalog append. */
  const holdKey = `${accountId ?? ''}:${creatorId}:${seriesId}`;
  const [fetchedOwned, setFetchedOwned] = useState<{
    key: string;
    items: OwnedScarceItem[];
  } | null>(null);

  useEffect(() => {
    seedSeriesBrandingCache(creatorId, seriesId, initialBranding);
  }, [creatorId, initialBranding, seriesId]);

  // Brand lives on chain (`social.get`); soft-fill if SSR missed it.
  useEffect(() => {
    if (initialBranding) return;
    let cancelled = false;
    void fetchSeriesBrandingCached(creatorId, seriesId).then((next) => {
      if (!cancelled && next) setBranding(next);
    });
    return () => {
      cancelled = true;
    };
  }, [creatorId, initialBranding, seriesId]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void fetchOwnedScarcesPage(accountId)
      .then((page) => {
        if (cancelled) return;
        // Keep the full first page; filter with the live catalog so appends
        // re-match without another owned round-trip.
        setFetchedOwned({
          key: holdKey,
          items: page.items,
        });
      })
      .catch(() => {
        /* Keep the vault peek — a failed owned fetch must not flash shop chrome. */
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, holdKey]);

  useEffect(() => {
    if (!ssrMiss) return;
    let cancelled = false;
    void fetchCollectionsByCreatorPage(creatorId, {
      limit: SERIES_CREATOR_PAGE,
    })
      .then((page) => {
        if (cancelled) return;
        setCatalog(page.views.filter((view) => view.seriesId === seriesId));
        setSeriesOffset(page.fetched);
        setSeriesHasMore(page.fetched >= SERIES_CREATOR_PAGE);
      })
      .finally(() => {
        if (!cancelled) setCatalogSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [creatorId, seriesId, ssrMiss]);

  const ownedSource =
    fetchedOwned?.key === holdKey
      ? fetchedOwned.items
      : peekHeldSeriesItems(accountId, holdMatch);
  // Fetched pages are unfiltered; vault peek is already series-matched.
  const ownedInSeries =
    fetchedOwned?.key === holdKey
      ? ownedItemsInSeries(ownedSource, holdMatch)
      : ownedSource;
  const isOwner = accountId != null && accountIdsEqual(accountId, creatorId);
  const holdsEditionInSeries =
    ownedInSeries.length > 0 ? true : accountId ? null : false;
  const useFirst = seriesUseFirst({ isOwner, holdsEditionInSeries });
  const fallbackTitle = catalog.find((drop) => drop.seriesTitle)?.seriesTitle;
  const title = seriesDisplayTitle({
    brandingTitle: branding?.title,
    dropSeriesTitle: fallbackTitle,
    seriesId,
  });
  // No series logo: the initial on a plain square. The creator face stays on Series by.
  const logoUrl = branding?.logoUrl ?? null;
  const shopHref = marketCreatorPath(creatorId);
  const seriesBackHref = seriesPageBackHref({
    useFirst,
    viewerAccountId: accountId,
    shopHref,
  });
  const vaultHref = accountId ? portfolioCollectiblesPath(accountId) : null;
  const heldIds = useMemo(
    () => heldCollectionIdSet(ownedInSeries),
    [ownedInSeries]
  );
  const heldRows = useMemo(
    () => groupHoldingsForRail(ownedInSeries.map(toPortfolioHoldingPeek)),
    [ownedInSeries]
  );
  const storeDrops = useMemo(
    () => catalog.filter((drop) => !heldIds.has(drop.collectionId)),
    [catalog, heldIds]
  );
  const dropCount = catalog.length > 0 ? catalog.length : heldRows.length;
  const dropCountLabel = `${dropCount} ${dropCount === 1 ? 'drop' : 'drops'}`;
  const groups = useMemo(
    () => groupSeriesDrops(storeDrops, nowMs),
    [nowMs, storeDrops]
  );
  const showSectionLabels = groups.length > 1;
  const heldKeys = useMemo(
    () => heldRows.map((row) => row.tokenId),
    [heldRows]
  );
  const heldListRef = useRef<HTMLDivElement | null>(null);
  const heldWindow = useFeedWindow({
    keys: heldKeys,
    hostRef: heldListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  const creatorNameLine = collectionCreatorNameLine(
    creatorId,
    creatorDisplayName
  );
  const needsBrand =
    isOwner && !branding?.description?.trim() && !branding?.logo;
  const catalogShell = seriesCatalogShell({
    hasCatalog: catalog.length > 0,
    hasHeld: heldRows.length > 0,
    ssrMiss,
    clientSettled: catalogSettled,
  });
  const catalogReady = catalogShell !== 'skeleton';
  useImmersiveTitleHandoff(
    scrollRootRef,
    heroTitleRef,
    catalogReady,
    handoffKey
  );

  const loadMoreSeries = useCallback(() => {
    if (!seriesHasMore || seriesLoadingMore) return;
    setSeriesLoadingMore(true);
    setSeriesLoadMoreFailed(false);
    void (async () => {
      const walked = await walkCreatorSeriesMatches({
        seriesId,
        startOffset: seriesOffset,
        pageSize: SERIES_CREATOR_PAGE,
        fetchPage: (offset) =>
          fetchCollectionsByCreatorPage(creatorId, {
            limit: SERIES_CREATOR_PAGE,
            offset,
          }),
      });
      setCatalog((current) => {
        const seen = new Set(current.map((drop) => drop.collectionId));
        const next = walked.matches.filter(
          (drop) => !seen.has(drop.collectionId)
        );
        return next.length > 0 ? [...current, ...next] : current;
      });
      setSeriesOffset(walked.nextOffset);
      setSeriesHasMore(walked.hasMore);
    })()
      .catch(() => {
        setSeriesLoadMoreFailed(true);
      })
      .finally(() => {
        setSeriesLoadingMore(false);
      });
  }, [creatorId, seriesHasMore, seriesId, seriesLoadingMore, seriesOffset]);

  useEffect(() => {
    if (!catalogSettled || catalogShell === 'skeleton') return;
    if (storeDrops.length > 0 || heldRows.length > 0) return;
    if (!seriesHasMore || seriesLoadingMore || seriesLoadMoreFailed) return;
    const id = window.setTimeout(() => {
      loadMoreSeries();
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    catalogSettled,
    catalogShell,
    heldRows.length,
    loadMoreSeries,
    seriesHasMore,
    seriesLoadingMore,
    seriesLoadMoreFailed,
    storeDrops.length,
  ]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: seriesSentinelRef,
    enabled:
      seriesHasMore &&
      !seriesLoadingMore &&
      !seriesLoadMoreFailed &&
      catalogShell !== 'skeleton',
    onIntersect: loadMoreSeries,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  return (
    <OsAppScreen
      title={title}
      dockBack
      dockBackHidden={editing}
      backFallbackHref={seriesBackHref}
      immersiveHeader
      scrollRootRef={scrollRootRef}
      actions={
        catalogReady ? (
          <>
            <OsIconAction asChild ariaLabel="Shop this creator">
              <Link href={shopHref} scroll={false}>
                <ShopFillIcon aria-hidden className="glass-sheet-close-icon" />
              </Link>
            </OsIconAction>
            {isOwner ? (
              <OsIconAction
                ariaLabel="Edit series"
                onClick={() => setEditing(true)}
              >
                <EditPenIcon aria-hidden className="glass-sheet-close-icon" />
              </OsIconAction>
            ) : null}
          </>
        ) : undefined
      }
    >
      <div aria-hidden className="os-chrome-glass" />
      <div
        className={osChromePageClassName(
          'market-page',
          'series-page',
          catalogReady && useFirst && 'is-use-first'
        )}
        data-series-use-first={catalogReady && useFirst ? '' : undefined}
        data-series-back={seriesBackHref}
      >
        <OsRouteSettle
          // SSR catalog hit paints opaque (collection seededHotOpen). Cold miss
          // keeps managed settle + skeleton until the client catalog lands.
          settle={ssrMiss}
          ready={ssrMiss ? catalogReady : undefined}
          skeleton={<SeriesPageSkeleton />}
        >
          <>
            <header className="series-hero">
              <div className="series-hero-identity">
                <span
                  className={`series-hero-logo${logoUrl ? ' has-media' : ''}`}
                >
                  {logoUrl ? (
                    <img src={logoUrl} alt="" />
                  ) : (
                    <span aria-hidden>{title.slice(0, 1).toUpperCase()}</span>
                  )}
                </span>
                <div className="series-hero-copy">
                  <h2 ref={heroTitleRef} className="series-hero-title">
                    {title}
                  </h2>
                  <p className="series-hero-meta">{dropCountLabel}</p>
                </div>
              </div>

              <div className="series-hero-creator">
                <MediaFaceIdentity
                  accountId={creatorId}
                  profileName={creatorNameLine}
                  avatarUrl={creatorAvatarUrl}
                  size="md"
                  copyLeading={
                    <span className="series-hero-creator-role">Series by</span>
                  }
                />
              </div>

              {branding?.description ? (
                <p className="series-hero-description">
                  {branding.description}
                </p>
              ) : needsBrand ? (
                <button
                  type="button"
                  className="series-hero-brand-hint"
                  onClick={() => setEditing(true)}
                >
                  Add a logo and story for this series
                </button>
              ) : null}
              {useFirst && vaultHref ? (
                <div className="series-use-actions">
                  <OsRowAction href={vaultHref}>Open Collectibles</OsRowAction>
                </div>
              ) : null}
            </header>

            {heldRows.length > 0 ? (
              <div
                ref={heldListRef}
                className="series-held-list market-listing-list"
                role="list"
              >
                {heldWindow.windowed && heldWindow.topSpacer > 0 ? (
                  <div
                    style={{ height: heldWindow.topSpacer }}
                    aria-hidden="true"
                    data-feed-window-spacer="top"
                  />
                ) : null}
                {heldRows
                  .slice(heldWindow.start, heldWindow.end)
                  .map((item) => {
                    const viewerHolds = Boolean(
                      accountId &&
                        item.ownerId &&
                        accountIdsEqual(item.ownerId, accountId)
                    );
                    return (
                      <div
                        key={item.tokenId}
                        ref={heldWindow.registerRow(item.tokenId)}
                        data-catalog-key={item.tokenId}
                      >
                        <CollectiblesHoldingRow
                          item={item}
                          editionCount={item.editionCount}
                          viewerHolds={viewerHolds}
                          isSelf={viewerHolds}
                          hideCreator
                          onOpenEditions={
                            item.editionCount > 1
                              ? () =>
                                  setEditionPick({
                                    title: item.title,
                                    editions:
                                      item.editions.map(ownedScarceFromPeek),
                                  })
                              : undefined
                          }
                        />
                      </div>
                    );
                  })}
                {heldWindow.windowed && heldWindow.bottomSpacer > 0 ? (
                  <div
                    style={{ height: heldWindow.bottomSpacer }}
                    aria-hidden="true"
                    data-feed-window-spacer="bottom"
                  />
                ) : null}
              </div>
            ) : null}

            {storeDrops.length > 0 ? (
              <>
                <Divider variant="item" className="series-hero-divider" />
                <div className="series-catalog">
                  {groups.map((group) => (
                    <section
                      key={group.bucket}
                      className="series-catalog-section"
                      aria-label={group.label}
                    >
                      {showSectionLabels ? (
                        <p className="collection-section-label">
                          {group.label}
                        </p>
                      ) : null}
                      <SeriesShopGroupList drops={group.drops} nowMs={nowMs} />
                    </section>
                  ))}
                </div>
                {seriesLoadingMore ? (
                  <div className="list-append-pending">
                    <PulsingDots size="sm" label="Loading more" />
                  </div>
                ) : null}
                {seriesLoadMoreFailed ? (
                  <OsChromeListAlert
                    message="Couldn’t load more."
                    retryLabel="Retry"
                    onRetry={loadMoreSeries}
                  />
                ) : null}
                {seriesHasMore && !seriesLoadMoreFailed ? (
                  <div
                    ref={seriesSentinelRef}
                    className="standing-panel-sentinel"
                    aria-hidden
                  />
                ) : null}
              </>
            ) : null}

            {storeDrops.length === 0 &&
            heldRows.length === 0 &&
            seriesLoadMoreFailed ? (
              <OsChromeListAlert
                message="Couldn’t load more."
                retryLabel="Retry"
                onRetry={loadMoreSeries}
              />
            ) : null}

            {storeDrops.length === 0 &&
            heldRows.length === 0 &&
            seriesHasMore &&
            !seriesLoadMoreFailed ? (
              <MarketListSkeleton rows={2} variant="drops" />
            ) : null}

            {storeDrops.length === 0 &&
            heldRows.length === 0 &&
            !seriesHasMore ? (
              <OsPageBodyAppear>
                <div className="standing-panel-empty-block is-centered">
                  <div className="standing-panel-empty-state">
                    <p className="standing-panel-empty-primary">
                      No drops in this series yet.
                    </p>
                    {isOwner ? (
                      <>
                        <p className="standing-panel-empty-secondary">
                          Start the next drop in this line from Create.
                        </p>
                        <OsEmptyAction
                          href={dropCreatePath({ series: title })}
                          className="series-empty-create"
                        >
                          Create a drop
                        </OsEmptyAction>
                      </>
                    ) : null}
                  </div>
                </div>
              </OsPageBodyAppear>
            ) : null}
          </>
        </OsRouteSettle>
      </div>

      {isOwner ? (
        <SeriesEditSheet
          open={editing}
          creatorId={creatorId}
          seriesId={seriesId}
          branding={branding}
          fallbackTitle={title}
          onClose={() => setEditing(false)}
          onSaved={setBranding}
        />
      ) : null}
      <HeldEditionFollow
        open={editionPick != null}
        title={editionPick?.title ?? ''}
        editions={editionPick?.editions ?? []}
        onClose={() => setEditionPick(null)}
      />
    </OsAppScreen>
  );
}
