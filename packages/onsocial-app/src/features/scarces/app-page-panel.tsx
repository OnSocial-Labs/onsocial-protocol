'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Divider,
  InformationCircleIcon,
  IpfsImg,
  ipfsImgSrcSet,
  PulsingDots,
  replaceSheet,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import {
  APP_COLUMN_HERO_SIZES,
  SCARCE_HERO_WIDTHS,
} from '@/lib/hero-img-variants';
import { useImmersiveTitleHandoff } from '@/hooks/use-immersive-title-handoff';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useRegisterComposeAction } from '@/contexts/compose-launcher-context';
import {
  appVolumeNearLabel,
  canCreateInApp,
  creatorAccessShort,
  hubUsesCreatorRoster,
  fetchApp,
  fetchAppIndexerRow,
  fetchAppStats,
  isAppAuthority,
  isAppOwner,
  type AppStatsView,
  type AppView,
} from '@/features/scarces/apps-data';
import { buildHubRosterManageContext } from '@/features/scarces/hub-roster-row-actions';
import { CollectiblesHoldingRow } from '@/features/collectibles/collectibles-holding-row';
import { HeldEditionFollow } from '@/features/collectibles/held-edition-follow';
import { GuildDescriptionClamp } from '@/features/guilds/guild-description-clamp';
import { GuildFacepile } from '@/features/guilds/guild-facepile';
import { guildCoverStyle } from '@/features/guilds/guild-visual';
import {
  fetchOwnedScarcesPage,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { hubCategoryLabel } from '@/features/scarces/hub-categories';
import {
  HubCreatorsSheet,
  HubFactsSheet,
} from '@/features/scarces/hub-info-sheets';
import {
  HubAccessSheet,
  HubLookSheet,
  HubTransferSheet,
  type HubManageSheetId,
} from '@/features/scarces/hub-manage-sheets';
import { HubPageSkeleton } from '@/features/scarces/hub-page-skeleton';
import {
  hubActivityMeta,
  hubCatalogShell,
  hubPageBackHref,
  hubRouteYieldsLoadingSkeleton,
  hubUseFirst,
  ownedItemsInHub,
  peekHeldHubItems,
} from '@/features/scarces/hub-page-view';
import {
  HubHeroActions,
  hubHeroActionVisibility,
} from '@/features/scarces/hub-hero-actions';
import { HubPublishAccessSheet } from '@/features/scarces/hub-publish-access-sheet';
import { HubPublishRequestsSheet } from '@/features/scarces/hub-publish-requests-sheet';
import { HubSettingsSheet } from '@/features/scarces/hub-settings-sheet';
import { useHubDaoOwnerPropose } from '@/hooks/use-hub-dao-owner-propose';
import {
  fetchCollectionsByAppPage,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import { groupSeriesDrops } from '@/features/scarces/series-catalog';
import { heldCollectionIdSet } from '@/features/scarces/series-page-view';
import { SeriesShopGroupList } from '@/features/scarces/series-page-panel';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { fetchPublishRequests } from '@/features/scarces/hub-publish-access';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import {
  APP_APPS_PATH,
  APP_DROP_CREATE_PATH,
  MARKET_APP_PARAM,
} from '@/lib/app-routes';
import { MARKET_PAGE_CLASS, osChromePageClassName } from '@/lib/os-chrome-page';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsRowAction } from '@/lib/os-row-action';
import { accountIdsEqual } from '@/lib/account-match';
import { INDEXER_SOFT_RETRY_MS } from '@/lib/indexer-soft-retry';
import { portfolioCollectiblesPath, portfolioPath } from '@/lib/overlay-routes';
import {
  groupHoldingsForRail,
  ownedScarceFromPeek,
  toPortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';
import { displayName } from '@/lib/profile-display';

const clientMountedSubscribe = () => () => {};
const getClientMountedSnapshot = () => true;
const getServerMountedSnapshot = () => false;

/** Two-letter monogram from the store name for the logo fallback. */
function monogram(title: string): string {
  const parts = title.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function AppPagePanel({
  appId,
  initial,
  initialStats = null,
  initialDrops = null,
  initialDropsFetched,
}: {
  appId: string;
  initial: AppView | null;
  initialStats?: AppStatsView | null;
  initialDrops?: CollectionView[] | null;
  /** Raw rows behind `initialDrops`. Falls back to the filtered length. */
  initialDropsFetched?: number;
}) {
  const router = useRouter();
  const { accountId: viewerAccountId, isConnected, connect } = useAppWallet();
  const clientMounted = useSyncExternalStore(
    clientMountedSubscribe,
    getClientMountedSnapshot,
    getServerMountedSnapshot
  );
  const [app, setApp] = useState<AppView | null>(initial);
  const [notFound, setNotFound] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [stats, setStats] = useState<AppStatsView | null>(() => initialStats);
  const [nowMs] = useState(() => Date.now());
  const ssrMiss = initialDrops == null || initialDrops.length === 0;
  const [drops, setDrops] = useState<CollectionView[]>(
    () => initialDrops ?? []
  );
  const seededFetched =
    initialDrops == null ? 0 : (initialDropsFetched ?? initialDrops.length);
  const [dropsHasMore, setDropsHasMore] = useState(seededFetched >= 48);
  const [dropsOffset, setDropsOffset] = useState(seededFetched);
  const [dropsLoadingMore, setDropsLoadingMore] = useState(false);
  const [dropsLoadMoreFailed, setDropsLoadMoreFailed] = useState(false);
  const dropsSentinelRef = useRef<HTMLDivElement | null>(null);
  const [catalogSettled, setCatalogSettled] = useState(!ssrMiss);
  const [fetchedOwned, setFetchedOwned] = useState<{
    key: string;
    items: OwnedScarceItem[];
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [publishAccessOpen, setPublishAccessOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [editionPick, setEditionPick] = useState<{
    title: string;
    editions: OwnedScarceItem[];
  } | null>(null);
  const [creatorsOpen, setCreatorsOpen] = useState(false);
  const [pendingPublishSnapshot, setPendingPublishSnapshot] = useState<{
    appId: string;
    count: number;
  } | null>(null);
  const [manageSheet, setManageSheet] = useState<HubManageSheetId | null>(null);
  const [transferPrefill, setTransferPrefill] = useState('');
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const heroTitleRef = useRef<HTMLHeadingElement | null>(null);
  const dropsKey = `${appId}:${refreshKey}`;
  const hasApp = app != null;
  const collectionIds = useMemo(
    () => drops.map((drop) => drop.collectionId).filter(Boolean),
    [drops]
  );
  const holdMatch = useMemo(
    () => ({ appId, collectionIds }),
    [appId, collectionIds]
  );
  const holdKey = `${viewerAccountId ?? ''}:${appId}:${collectionIds.join(',')}`;

  // Indexer paints the hero first when the server had nothing cached.
  useEffect(() => {
    if (initial || app) return;
    let cancelled = false;
    void fetchAppIndexerRow(appId).then((row) => {
      if (cancelled || !row) return;
      setApp((prev) => prev ?? row);
    });
    return () => {
      cancelled = true;
    };
  }, [appId, initial, app]);

  // Contract record reconciles roster / commission / access (ACL truth).
  useEffect(() => {
    let cancelled = false;
    void fetchApp(appId).then((next) => {
      if (cancelled) return;
      if (next) {
        setApp(next);
        setNotFound(false);
      } else {
        setApp((prev) => {
          if (!prev) setNotFound(true);
          return prev;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [appId, refreshKey]);

  // Rolled-up hub stats — soft refresh after SSR seed.
  useEffect(() => {
    if (refreshKey === 0 && initialStats != null) return;
    let cancelled = false;
    void fetchAppStats(appId).then((next) => {
      if (!cancelled) setStats(next);
    });
    return () => {
      cancelled = true;
    };
  }, [appId, refreshKey, initialStats]);

  useEffect(() => {
    // SSR drops already painted — refetch only after publish / refresh.
    if (refreshKey === 0 && initialDrops != null) {
      if (initialDrops.length > 0) return;
      // Empty seed: soft indexer catch-up below.
    }

    let cancelled = false;
    const timers: number[] = [];

    async function load(): Promise<CollectionView[]> {
      try {
        const page = await fetchCollectionsByAppPage(appId, {
          limit: 48,
          offset: 0,
        });
        if (cancelled) return [];
        setDrops(page.views);
        setDropsOffset(page.fetched);
        setDropsHasMore(page.fetched >= 48);
        return page.views;
      } catch {
        if (cancelled) return [];
        setDrops([]);
        return [];
      }
    }

    void load().then((next) => {
      if (!cancelled) setCatalogSettled(true);
      if (cancelled || next.length > 0) return;
      INDEXER_SOFT_RETRY_MS.forEach((delay) => {
        timers.push(
          window.setTimeout(() => {
            void load();
          }, delay)
        );
      });
    });

    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [appId, dropsKey, initialDrops, refreshKey]);

  // Title handoff: the bar name tracks scroll. No React state — a render here jumps the page.
  useImmersiveTitleHandoff(
    scrollRootRef,
    heroTitleRef,
    hasApp,
    app?.appId ?? null
  );

  const walletOwner = useMemo(
    () => (app ? isAppOwner(app, viewerAccountId ?? null) : false),
    [app, viewerAccountId]
  );
  const { canProposeAsOwner, propose: hubDaoPropose } = useHubDaoOwnerPropose(
    app?.ownerId,
    viewerAccountId
  );
  // DAO council Call path uses the same owner/authority tools as wallet owner.
  const owner = walletOwner || canProposeAsOwner;
  const authority = useMemo(
    () =>
      (app ? isAppAuthority(app, viewerAccountId ?? null) : false) ||
      canProposeAsOwner,
    [app, canProposeAsOwner, viewerAccountId]
  );
  const rosterManageContext = useMemo(
    () =>
      app
        ? buildHubRosterManageContext(
            viewerAccountId ?? null,
            owner,
            authority,
            hubUsesCreatorRoster(app.creatorAccess)
          )
        : null,
    [app, authority, owner, viewerAccountId]
  );
  const canCreate = useMemo(
    () => (app ? canCreateInApp(app, viewerAccountId ?? null) : false),
    [app, viewerAccountId]
  );

  const rosterIds = useMemo(() => {
    if (!app) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const id of [
      app.ownerId,
      ...app.moderators,
      ...(hubUsesCreatorRoster(app.creatorAccess) ? app.approvedCreators : []),
    ]) {
      const trimmed = id.trim();
      if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
      seen.add(trimmed.toLowerCase());
      ids.push(trimmed);
    }
    return ids;
  }, [app]);
  const rosterProfiles = usePostAuthorProfiles(rosterIds.slice(0, 4));

  const onManaged = useCallback(() => setRefreshKey((k) => k + 1), []);

  const openHubTransferTo = useCallback((accountId: string) => {
    setTransferPrefill(accountId.trim());
    replaceSheet();
    setCreatorsOpen(false);
    setFactsOpen(false);
    setSettingsOpen(false);
    setManageSheet('transfer');
  }, []);

  const canReviewRequests = Boolean(
    authority && app?.creatorAccess === 'approval'
  );
  const reviewAppId = canReviewRequests && app ? app.appId : null;
  const pendingPublishCount =
    reviewAppId && pendingPublishSnapshot?.appId === reviewAppId
      ? pendingPublishSnapshot.count
      : 0;

  // Soft mailbox count for the settings gear / Publish requests row.
  useEffect(() => {
    if (!reviewAppId) return;
    let cancelled = false;
    void fetchPublishRequests(reviewAppId, 'pending')
      .then((rows) => {
        if (cancelled) return;
        setPendingPublishSnapshot({
          appId: reviewAppId,
          count: rows.length,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setPendingPublishSnapshot({ appId: reviewAppId, count: 0 });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reviewAppId, refreshKey]);

  // Dock stars only when the viewer can create drops. Approval visitors
  // ask from the hero plus. Staff open settings from the hero gear.
  const heroActions = hubHeroActionVisibility({
    creatorAccess: app?.creatorAccess ?? 'open',
    canCreate,
    isAuthority: authority,
    isOwner: owner,
  });
  const createHref = `${APP_DROP_CREATE_PATH}?${MARKET_APP_PARAM}=${encodeURIComponent(appId)}`;
  const openDropCreate = useCallback(() => {
    router.push(createHref);
  }, [createHref, router]);
  const openPublishAccess = useCallback(() => {
    if (!isConnected) {
      void connect().catch(() => undefined);
      return;
    }
    setPublishAccessOpen(true);
  }, [connect, isConnected]);
  useRegisterComposeAction(canCreate ? openDropCreate : null, 'drop');

  useEffect(() => {
    if (!viewerAccountId) return;
    let cancelled = false;
    void fetchOwnedScarcesPage(viewerAccountId)
      .then((page) => {
        if (cancelled) return;
        setFetchedOwned({
          key: holdKey,
          items: ownedItemsInHub(page.items, holdMatch),
        });
      })
      .catch(() => {
        /* Keep the vault peek — a failed owned fetch must not flash shop chrome. */
      });
    return () => {
      cancelled = true;
    };
  }, [viewerAccountId, holdKey, holdMatch]);

  const ownedInHub =
    fetchedOwned?.key === holdKey
      ? fetchedOwned.items
      : peekHeldHubItems(viewerAccountId, holdMatch);
  const holdsEditionInHub =
    ownedInHub.length > 0 ? true : viewerAccountId ? null : false;
  const useFirst = hubUseFirst({ holdsEditionInHub });
  const hubBackHref = hubPageBackHref({
    useFirst,
    viewerAccountId,
  });
  const onHubDockBack = useOsDockBack(hubBackHref);
  const vaultHref = viewerAccountId
    ? portfolioCollectiblesPath(viewerAccountId)
    : null;
  const heldIds = useMemo(() => heldCollectionIdSet(ownedInHub), [ownedInHub]);
  const heldRows = useMemo(
    () => groupHoldingsForRail(ownedInHub.map(toPortfolioHoldingPeek)),
    [ownedInHub]
  );
  const storeDrops = useMemo(
    () => drops.filter((drop) => !heldIds.has(drop.collectionId)),
    [drops, heldIds]
  );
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
  const catalogShell = hubCatalogShell({
    hasCatalog: drops.length > 0,
    hasHeld: heldRows.length > 0,
    ssrMiss,
    clientSettled: catalogSettled,
  });

  const loadMoreDrops = useCallback(() => {
    if (!dropsHasMore || dropsLoadingMore) return;
    const offset = dropsOffset;
    setDropsLoadingMore(true);
    setDropsLoadMoreFailed(false);
    void fetchCollectionsByAppPage(appId, { limit: 48, offset })
      .then((page) => {
        setDrops((current) => {
          const seen = new Set(current.map((drop) => drop.collectionId));
          const next = page.views.filter(
            (drop) => !seen.has(drop.collectionId)
          );
          return next.length > 0 ? [...current, ...next] : current;
        });
        setDropsOffset(offset + page.fetched);
        setDropsHasMore(page.fetched >= 48);
      })
      .catch(() => {
        setDropsLoadMoreFailed(true);
      })
      .finally(() => {
        setDropsLoadingMore(false);
      });
  }, [appId, dropsHasMore, dropsLoadingMore, dropsOffset]);

  useEffect(() => {
    if (!catalogSettled || storeDrops.length > 0) return;
    if (!dropsHasMore || dropsLoadingMore || dropsLoadMoreFailed || !app)
      return;
    const id = window.setTimeout(() => {
      loadMoreDrops();
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    app,
    catalogSettled,
    dropsHasMore,
    dropsLoadMoreFailed,
    dropsLoadingMore,
    loadMoreDrops,
    storeDrops.length,
  ]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: dropsSentinelRef,
    enabled:
      dropsHasMore &&
      storeDrops.length > 0 &&
      !dropsLoadingMore &&
      !dropsLoadMoreFailed &&
      Boolean(app),
    onIntersect: loadMoreDrops,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  if (notFound && !app) {
    return (
      <OsAppScreen
        title="Hub"
        dockBack
        onDockBack={onHubDockBack}
        backFallbackHref={hubBackHref}
      >
        <div className={MARKET_PAGE_CLASS}>
          <div className="market-page-empty">
            <p className="market-page-empty-copy">
              This hub isn&rsquo;t available.
            </p>
            <OsEmptyAction href={APP_APPS_PATH}>Browse hubs</OsEmptyAction>
          </div>
        </div>
      </OsAppScreen>
    );
  }

  if (!app) {
    if (hubRouteYieldsLoadingSkeleton(clientMounted)) {
      return null;
    }
    return (
      <OsAppScreen
        title="Hub"
        dockBack
        onDockBack={onHubDockBack}
        backFallbackHref={hubBackHref}
        immersiveHeader
      >
        <HubPageSkeleton />
      </OsAppScreen>
    );
  }

  const creatorCount = rosterIds.length;
  const bannerSrcSet = ipfsImgSrcSet(app.bannerUrl, SCARCE_HERO_WIDTHS);
  const logoSrcSet = ipfsImgSrcSet(app.mediaUrl, [128, 384]);
  const activityMeta =
    stats != null
      ? hubActivityMeta({
          dropsTotal: stats.dropsTotal,
          mintedTotal: stats.mintedTotal,
          uniqueHolders: stats.uniqueHolders,
          volumeNearLabel: appVolumeNearLabel(stats.salesVolumeYocto),
        })
      : '';

  return (
    <OsAppScreen
      title={app.title}
      dockBack
      onDockBack={onHubDockBack}
      backFallbackHref={hubBackHref}
      immersiveHeader
      scrollRootRef={scrollRootRef}
    >
      <div aria-hidden className="os-chrome-glass" />
      <div
        className={osChromePageClassName(
          'app-page',
          useFirst && 'is-use-first'
        )}
        data-hub-use-first={useFirst ? '' : undefined}
        data-hub-back={hubBackHref}
      >
        <section className="app-page-hero" aria-label="Hub profile">
          <div
            className={`app-hub-cover${
              app.bannerUrl ? '' : ' guild-hero-cover--fallback'
            }`}
            style={guildCoverStyle(app.bannerUrl, app.appId)}
            aria-hidden
          >
            {app.bannerUrl ? (
              <IpfsImg
                src={app.bannerUrl}
                srcSet={bannerSrcSet}
                sizes={bannerSrcSet ? APP_COLUMN_HERO_SIZES : undefined}
                alt=""
                decoding="async"
              />
            ) : null}
          </div>

          <header className="app-page-head app-page-head--overlap">
            <span
              className={`app-page-logo${app.mediaUrl ? ' has-media' : ''}`}
              aria-hidden
            >
              {app.mediaUrl ? (
                <IpfsImg
                  src={app.mediaUrl}
                  srcSet={logoSrcSet}
                  sizes={logoSrcSet ? '80px' : undefined}
                  alt=""
                  decoding="async"
                />
              ) : (
                <span className="app-page-monogram">{monogram(app.title)}</span>
              )}
            </span>
            <div className="app-page-headings">
              <h2 className="app-page-title" ref={heroTitleRef}>
                {app.title}
              </h2>
              <Link
                href={portfolioPath(app.ownerId)}
                scroll={false}
                className="app-page-owner"
              >
                by {displayName(app.ownerId)}
              </Link>
            </div>
          </header>

          <div className="guild-hero-meta">
            <div className="guild-hero-meta-main">
              <GuildFacepile
                memberIds={rosterIds}
                profiles={rosterProfiles}
                memberCount={creatorCount}
                countUnit={{ one: 'creator', other: 'creators' }}
                onClick={() => setCreatorsOpen(true)}
              />
              <span className="guild-hero-mode-row">
                <span className="guild-hero-mode">
                  {creatorAccessShort(app.creatorAccess)}
                </span>
                <button
                  type="button"
                  className="guild-hero-facts-button"
                  aria-label="Hub facts"
                  onClick={() => setFactsOpen(true)}
                >
                  <InformationCircleIcon
                    className="guild-hero-facts-icon"
                    aria-hidden
                  />
                </button>
              </span>
            </div>
            {heroActions.showPublishRequest || heroActions.showSettings ? (
              <div className="guild-hero-meta-end">
                <HubHeroActions
                  showPublishRequest={heroActions.showPublishRequest}
                  showSettings={heroActions.showSettings}
                  requestCount={canReviewRequests ? pendingPublishCount : 0}
                  onRequestPublish={openPublishAccess}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
              </div>
            ) : null}
          </div>

          {app.categories.length > 0 ? (
            <div className="guild-hero-tags" aria-label="Hub categories">
              {app.categories.map((category) => (
                <span key={category}>
                  {hubCategoryLabel(category) ?? category}
                </span>
              ))}
            </div>
          ) : null}

          {activityMeta && !useFirst ? (
            <p className="series-hero-meta" aria-label="Hub activity">
              {activityMeta}
            </p>
          ) : null}

          {app.description ? (
            <GuildDescriptionClamp text={app.description} />
          ) : null}

          {useFirst && vaultHref ? (
            <div className="series-use-actions">
              <OsRowAction href={vaultHref}>Open Collectibles</OsRowAction>
            </div>
          ) : null}
        </section>

        {catalogShell === 'skeleton' &&
        !hubRouteYieldsLoadingSkeleton(clientMounted) ? (
          <HubPageSkeleton listOnly />
        ) : catalogShell === 'ready' || catalogShell === 'empty' ? (
          <>
            {catalogShell === 'ready' && heldRows.length > 0 ? (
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
                      viewerAccountId &&
                        item.ownerId &&
                        accountIdsEqual(item.ownerId, viewerAccountId)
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

            {catalogShell === 'ready' && storeDrops.length > 0 ? (
              <>
                {heldRows.length > 0 ? (
                  <Divider variant="item" className="series-hero-divider" />
                ) : null}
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
                      <SeriesShopGroupList
                        drops={group.drops}
                        nowMs={nowMs}
                        showCreator
                      />
                    </section>
                  ))}
                </div>
                {dropsLoadingMore ? (
                  <div className="list-append-pending">
                    <PulsingDots size="sm" label="Loading more" />
                  </div>
                ) : null}
                {dropsLoadMoreFailed ? (
                  <OsChromeListAlert
                    message="Couldn’t load more."
                    retryLabel="Retry"
                    onRetry={loadMoreDrops}
                  />
                ) : null}
                {dropsHasMore && !dropsLoadMoreFailed ? (
                  <div
                    ref={dropsSentinelRef}
                    className="standing-panel-sentinel"
                    aria-hidden
                  />
                ) : null}
              </>
            ) : null}

            {catalogShell === 'ready' &&
            storeDrops.length === 0 &&
            dropsLoadMoreFailed ? (
              <OsChromeListAlert
                message="Couldn’t load more."
                retryLabel="Retry"
                onRetry={loadMoreDrops}
              />
            ) : null}

            {(catalogShell === 'ready' || catalogShell === 'empty') &&
            storeDrops.length === 0 &&
            dropsHasMore &&
            !dropsLoadMoreFailed ? (
              <MarketListSkeleton rows={2} variant="drops" />
            ) : null}

            {catalogShell === 'empty' && !dropsHasMore ? (
              <OsPageBodyAppear>
                <div className="standing-panel-empty-block is-centered">
                  <div className="standing-panel-empty-state">
                    <p className="standing-panel-empty-primary">
                      No drops in this hub yet.
                    </p>
                    {canCreate ? (
                      <>
                        <p className="standing-panel-empty-secondary">
                          Start the next drop here from Create.
                        </p>
                        <OsEmptyAction
                          href={createHref}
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
        ) : null}
      </div>

      {heroActions.showPublishRequest ? (
        <HubPublishAccessSheet
          open={publishAccessOpen}
          appId={app.appId}
          onClose={() => setPublishAccessOpen(false)}
        />
      ) : null}

      <>
        <HubFactsSheet
          open={factsOpen}
          onClose={() => setFactsOpen(false)}
          app={app}
          stats={stats}
          onOpenCreators={() => setCreatorsOpen(true)}
          onHandoffCreators={() => {
            replaceSheet();
            setFactsOpen(false);
            setCreatorsOpen(true);
          }}
        />

        <HubCreatorsSheet
          open={creatorsOpen}
          onClose={() => setCreatorsOpen(false)}
          app={app}
          manageContext={rosterManageContext}
          daoPropose={hubDaoPropose}
          onRosterChanged={onManaged}
          onRequestTransfer={owner ? openHubTransferTo : undefined}
        />

        {heroActions.showSettings ? (
          <HubSettingsSheet
            open={settingsOpen}
            hubName={app.title}
            showOwnerTools={owner}
            showPublishRequests={canReviewRequests}
            publishRequestCount={pendingPublishCount}
            onClose={() => {
              setSettingsOpen(false);
            }}
            onOpenSheet={() => undefined}
            onHandoff={(sheet) => {
              replaceSheet();
              setSettingsOpen(false);
              setManageSheet(sheet);
            }}
          />
        ) : null}

        {canReviewRequests ? (
          <HubPublishRequestsSheet
            open={manageSheet === 'publish-requests'}
            appId={app.appId}
            daoPropose={hubDaoPropose}
            onClose={() => setManageSheet(null)}
            onChanged={onManaged}
          />
        ) : null}

        {owner ? (
          <HubTransferSheet
            open={manageSheet === 'transfer'}
            app={app}
            initialRecipient={transferPrefill}
            daoPropose={hubDaoPropose}
            onClose={() => {
              setManageSheet(null);
              setTransferPrefill('');
            }}
            onChanged={onManaged}
          />
        ) : null}
      </>

      {owner ? (
        <HubLookSheet
          open={manageSheet === 'look'}
          app={app}
          daoPropose={hubDaoPropose}
          onClose={() => setManageSheet(null)}
          onChanged={onManaged}
        />
      ) : null}

      {owner ? (
        <HubAccessSheet
          open={manageSheet === 'access'}
          app={app}
          daoPropose={hubDaoPropose}
          onClose={() => setManageSheet(null)}
          onChanged={onManaged}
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
