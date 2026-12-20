'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { feedColumnSession } from '@/components/providers/feed-column-session';
import { CollectiblesHeaderActions } from '@/features/collectibles/collectibles-header-actions';
import { usePlaceDepth } from '@/features/home/post-thread-layer';
import { CollectiblesHoldingRowMenu } from '@/features/collectibles/collectibles-holding-row-menu';
import { CollectiblesVaultLibrary } from '@/features/collectibles/collectibles-vault-library';
import {
  CollectiblesFilterToolbar,
  CollectiblesSearchHeading,
} from '@/features/collectibles/collectibles-page-chrome';
import {
  VAULT_OWNED_MAX_TOKENS,
  fetchOwnedScarcesAll,
  fetchOwnedScarcesPage,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import {
  collectionCreatorNameLine,
  type CollectionCreatorFace,
} from '@/features/scarces/collection-creator-face';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { accountIdsEqual } from '@/lib/account-match';
import {
  forgetCollectiblesPlace,
  registerCollectiblesForget,
} from '@/lib/catalog-trade';
import {
  invalidateOwnedVaultCache,
  peekOwnedVaultFaces,
  peekOwnedVaultPage,
  putOwnedVaultPage,
} from '@/features/market/owned-vault-cache';
import {
  rememberCollectiblesHeldKinds,
  resolveCollectiblesHeldKinds,
} from '@/lib/collectibles-held-kinds';
import { sheetZIndexOverCopyList } from '@/features/collectibles/edition-sheet-stack';
import { ScarceSellSheet } from '@/features/scarces/scarce-sell-sheet';
import { ScarceTransferSheet } from '@/features/scarces/scarce-transfer-sheet';
import { useScarceTransferCopies } from '@/features/scarces/use-scarce-transfer-copies';
import { normalizeDropFacetMedium } from '@/features/scarces/drop-facets';
import { CollectiblesLibrarySkeleton } from '@/features/collectibles/collectibles-library-skeleton';
import { COLLECTIBLES_CONNECT_HINT } from '@/features/collectibles/collectibles-vault-voice';
import type { MarketAudioFormatFilter } from '@/features/market/market-audio-format';
import {
  MARKET_MEDIUM_FILTERS,
  type MarketMediumFilter,
} from '@/features/market/market-medium';
import {
  APP_DROP_CREATE_PATH,
  APP_HOME_PATH,
  APP_MARKET_PATH,
  COLLECTIBLES_SEARCH_PARAM,
} from '@/lib/app-routes';
import { VAULT_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import { emptyCopy } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsLoadMore } from '@/lib/os-load-more';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { usePlaceScroll } from '@/hooks/use-place-scroll';
import {
  SEARCH_DRAFT_DEBOUNCE_MS,
  useSearchDraft,
} from '@/hooks/use-search-draft';
import {
  CATALOG_PLACE_MEMORY_TTL_MS,
  mergeCatalogHead,
} from '@/lib/catalog-place-memory';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import { warmDropPanel } from '@/lib/thread-first-page';
import {
  listOfflineAlbums,
  offlineAlbumToHoldingPeek,
} from '@/lib/collectibles-offline';
import {
  EMPTY_COLLECTIBLES_PAGE_QUERY,
  collectiblesQueryPath,
  collectiblesSeedParamsKey,
  type CollectiblesPageData,
  type CollectiblesPageQuery,
} from '@/lib/load-collectibles-page';
import { usePortfolioVaultDockBack } from '@/hooks/use-portfolio-vault-dock-back';
import { portfolioCollectionDrawerPath } from '@/features/collectibles/collectibles-vault-leave';
import {
  COLLECTIBLES_CREATOR_OTHER,
  COLLECTIBLES_LIBRARY_JUMP_MIN,
  filterHoldingsByMedium,
  groupHoldingsLibrary,
  holdingsMatchCreator,
  holdingsMatchQuery,
  holdingsMatchSeries,
  sortHoldingsLibrary,
  toPortfolioHoldingPeek,
  vaultInventoryCreators,
  vaultInventorySeries,
  type PortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';

/** Debounce search URL writes so seed-key sync does not wipe in-progress typing. */
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface HoldingsState {
  items: PortfolioHoldingPeek[];
  owned: OwnedScarceItem[];
  nextFromEnd: number;
  hasMore: boolean;
  /** `${accountId}:${retryKey}` this payload belongs to. */
  loadKey: string | null;
  failed: boolean;
}

const EMPTY_HOLDINGS: HoldingsState = {
  items: [],
  owned: [],
  nextFromEnd: 0,
  hasMore: false,
  loadKey: null,
  failed: false,
};

type CollectiblesPlaceEntry = {
  at: number;
  holdings: HoldingsState;
};

/** Full vault list for this tab. Page-zero peek stays the short Market cache. */
const collectiblesPlaces = new Map<string, CollectiblesPlaceEntry>();
/** Accounts whose snapshot must not be rewritten until the next successful fetch. */
const collectiblesVaultDirty = new Set<string>();

function collectiblesPlaceKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function peekCollectiblesPlace(accountId: string): HoldingsState | null {
  const key = collectiblesPlaceKey(accountId);
  if (!key) return null;
  const hit = collectiblesPlaces.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CATALOG_PLACE_MEMORY_TTL_MS) {
    collectiblesPlaces.delete(key);
    return null;
  }
  return hit.holdings;
}

function writeCollectiblesPlace(
  accountId: string,
  holdings: HoldingsState
): void {
  const key = collectiblesPlaceKey(accountId);
  if (!key || holdings.failed || holdings.items.length === 0) return;
  if (collectiblesVaultDirty.has(key)) return;
  collectiblesPlaces.set(key, { at: Date.now(), holdings });
}

registerCollectiblesForget((accountId) => {
  const key = collectiblesPlaceKey(accountId);
  if (!key) return;
  collectiblesVaultDirty.add(key);
  collectiblesPlaces.delete(key);
});

function holdingsStateFromItems(
  items: OwnedScarceItem[],
  nextFromEnd: number,
  hasMore: boolean,
  loadKey: string
): HoldingsState {
  return {
    items: items.map(toPortfolioHoldingPeek),
    owned: items,
    nextFromEnd,
    hasMore,
    loadKey,
    failed: false,
  };
}

export function CollectiblesPagePanel({
  /** Account whose holdings to show. Portfolio routes pass this; OS vault omits. */
  pageAccountId = null,
  seedQuery = EMPTY_COLLECTIBLES_PAGE_QUERY,
  seedPromise = null,
  seedHeldKinds = null,
  /**
   * Portfolio PanelPage vault — merged search header + scroll-fold filters.
   * OS `/collectibles` uses `os` until connected, then redirects to portfolio.
   */
  shell = 'os' as 'portfolio' | 'os',
  embedded = false,
}: {
  pageAccountId?: string | null;
  seedQuery?: CollectiblesPageQuery;
  seedPromise?: Promise<CollectiblesPageData> | null;
  /** Last held kinds from the cookie — skeleton chrome before inventory. */
  seedHeldKinds?: MarketMediumFilter[] | null;
  /** @deprecated Use `shell="portfolio"` */
  embedded?: boolean;
  shell?: 'portfolio' | 'os';
} = {}) {
  const resolvedShell = embedded ? 'portfolio' : shell;
  const { accountId: viewerAccountId, isConnected, connect } = useAppWallet();
  const placeDepth = usePlaceDepth();
  const columnSession = feedColumnSession(placeDepth);
  const router = useRouter();
  const seedKey = collectiblesSeedParamsKey(seedQuery);
  const [pageQuery, setPageQuery] = useState<CollectiblesPageQuery>(seedQuery);
  const {
    draft: searchQuery,
    setDraft: setSearchDraft,
    committed: settledSearch,
    onFocus: onSearchFocus,
    onBlur: onSearchBlur,
    replace: replaceSearch,
  } = useSearchDraft(seedQuery.q, {
    debounceMs: SEARCH_DRAFT_DEBOUNCE_MS,
    adoptExternal: false,
  });
  const mediumFilter = pageQuery.kind;
  const facetMedium = normalizeDropFacetMedium(mediumFilter);
  const selectedFacets = pageQuery.facets;
  const audioFormatFilter: MarketAudioFormatFilter = pageQuery.audioFormat;
  const creatorFilter = pageQuery.creator;
  const seriesFilter = pageQuery.series;
  const librarySort = pageQuery.sort;
  // Chrome can follow draft; full-vault fetch waits for settled `q`.
  const urlDiscoveryActive =
    searchQuery.trim().length > 0 ||
    mediumFilter !== 'all' ||
    selectedFacets.length > 0 ||
    Boolean(audioFormatFilter) ||
    Boolean(creatorFilter) ||
    Boolean(seriesFilter);
  const discoveryFetchActive =
    settledSearch.trim().length > 0 ||
    mediumFilter !== 'all' ||
    selectedFacets.length > 0 ||
    Boolean(audioFormatFilter) ||
    Boolean(creatorFilter) ||
    Boolean(seriesFilter);

  const ownerAccountId = (pageAccountId ?? viewerAccountId)?.trim() || null;
  const isSelf =
    Boolean(ownerAccountId) &&
    Boolean(viewerAccountId) &&
    accountIdsEqual(ownerAccountId!, viewerAccountId!);

  const [retryKey, setRetryKey] = useState(0);
  const [holdings, setHoldings] = useState<HoldingsState>(() => {
    const account = ownerAccountId;
    if (!account) return EMPTY_HOLDINGS;
    const loadKey = `${account}:0`;
    const place = peekCollectiblesPlace(account);
    if (place && place.items.length > 0 && !place.failed) {
      return { ...place, loadKey, failed: false };
    }
    const cached = peekOwnedVaultPage(account);
    if (cached) {
      return holdingsStateFromItems(
        cached.items,
        cached.nextFromEnd,
        cached.hasMore,
        loadKey
      );
    }
    return EMPTY_HOLDINGS;
  });
  const [loadingMore, setLoadingMore] = useState(false);
  /** Mid-list refresh / append failure — overlay, never blank painted rows. */
  const [liveListError, setLiveListError] = useState<string | null>(null);
  const [offlineHoldings, setOfflineHoldings] = useState<
    PortfolioHoldingPeek[]
  >([]);
  const [offlineReady, setOfflineReady] = useState(false);
  const [creatorFaces, setCreatorFaces] = useState<
    Map<string, CollectionCreatorFace>
  >(() => (ownerAccountId ? peekOwnedVaultFaces(ownerAccountId) : new Map()));
  const [sellItem, setSellItem] = useState<OwnedScarceItem | null>(null);
  const [sellOpen, setSellOpen] = useState(false);
  const [editionListOpen, setEditionListOpen] = useState(false);
  const [transferItem, setTransferItem] = useState<OwnedScarceItem | null>(
    null
  );
  const collectiblesTransferItems = useMemo(
    () => (isSelf ? holdings.owned : []),
    [holdings.owned, isSelf]
  );
  const collectiblesTransferCopies = useScarceTransferCopies({
    items: collectiblesTransferItems,
    ownerAccountId: viewerAccountId,
    supplied: holdings.owned,
    suppliedComplete: !holdings.hasMore && !holdings.failed,
  });
  const [transferOpen, setTransferOpen] = useState(false);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  usePlaceScroll(
    `collectibles:${ownerAccountId ?? ''}`,
    scrollRootRef,
    holdings.items.length
  );
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [scrollTuckPinned, setScrollTuckPinned] = useState(false);
  const holdingsRef = useRef(holdings);
  const pageQueryRef = useRef(pageQuery);
  const pushedSearchRef = useRef(seedQuery.q.trim());

  useEffect(() => {
    holdingsRef.current = holdings;
  });
  useEffect(() => {
    warmDropPanel();
  }, []);
  useEffect(() => {
    return registerCollectiblesForget((accountId) => {
      if (!ownerAccountId || !accountIdsEqual(accountId, ownerAccountId)) {
        return;
      }
      setRetryKey((n) => n + 1);
    });
  }, [ownerAccountId]);
  useEffect(() => {
    return () => {
      const snap = holdingsRef.current;
      const mark = snap.loadKey?.lastIndexOf(':') ?? -1;
      const account = mark > 0 ? snap.loadKey!.slice(0, mark) : '';
      if (!account) return;
      writeCollectiblesPlace(account, snap);
    };
  }, []);
  useEffect(() => {
    pageQueryRef.current = pageQuery;
  });

  const loadKey = ownerAccountId ? `${ownerAccountId}:${retryKey}` : null;
  const trimmedSearch = searchQuery.trim();

  useEffect(() => {
    setPageQuery(() => {
      // A replace we started can land behind the latest published text.
      // Keep that text. Back applies through popstate.
      if (seedQuery.q.trim() !== pushedSearchRef.current) {
        return { ...seedQuery, q: pushedSearchRef.current };
      }
      return seedQuery;
    });
    // Key-only: a new seedQuery object with the same URL must not wipe an
    // optimistic kind hop before router.replace lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seedKey gates URL sync
  }, [seedKey]);

  useEffect(() => {
    const onPop = () => {
      const q =
        new URLSearchParams(window.location.search)
          .get(COLLECTIBLES_SEARCH_PARAM)
          ?.trim() ?? '';
      pushedSearchRef.current = q;
      replaceSearch(q);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [replaceSearch]);

  useEffect(() => {
    const q = settledSearch;
    if (pageQueryRef.current.q === q) {
      pushedSearchRef.current = q;
      return;
    }
    const next = { ...pageQueryRef.current, q };
    pushedSearchRef.current = q;
    pageQueryRef.current = next;
    setPageQuery(next);
    router.replace(collectiblesQueryPath(pageAccountId, next), {
      scroll: false,
    });
  }, [pageAccountId, router, settledSearch]);

  const replacePageQuery = useCallback(
    (next: CollectiblesPageQuery) => {
      pushedSearchRef.current = next.q.trim();
      pageQueryRef.current = next;
      setPageQuery(next);
      router.replace(collectiblesQueryPath(pageAccountId, next), {
        scroll: false,
      });
    },
    [router, pageAccountId]
  );

  const setMediumFilter = useCallback(
    (next: MarketMediumFilter) => {
      replacePageQuery({
        ...pageQuery,
        kind: next,
        facets: [],
        audioFormat: null,
      });
    },
    [replacePageQuery, pageQuery]
  );

  const clearDiscovery = useCallback(() => {
    replacePageQuery({
      ...pageQuery,
      kind: 'all',
      facets: [],
      audioFormat: null,
      creator: null,
      series: null,
      sort: 'newest',
    });
  }, [replacePageQuery, pageQuery]);

  const replaceDiscoveryParams = useCallback(
    (next: {
      facets?: string[];
      audioFormat?: MarketAudioFormatFilter;
      creator?: string | null;
      series?: string | null;
    }) => {
      replacePageQuery({
        ...pageQuery,
        facets: next.facets !== undefined ? next.facets : selectedFacets,
        audioFormat:
          next.audioFormat !== undefined ? next.audioFormat : audioFormatFilter,
        creator: next.creator !== undefined ? next.creator : creatorFilter,
        series: next.series !== undefined ? next.series : seriesFilter,
      });
    },
    [
      replacePageQuery,
      pageQuery,
      selectedFacets,
      audioFormatFilter,
      creatorFilter,
      seriesFilter,
    ]
  );

  useEffect(() => {
    if (!ownerAccountId || !loadKey) {
      return;
    }

    const current = holdingsRef.current;
    const sameKeyReady =
      current.loadKey === loadKey &&
      !current.failed &&
      current.items.length > 0;
    // Client-side filter is enough once this owner's vault is fully in memory.
    if (sameKeyReady && (!discoveryFetchActive || !current.hasMore)) {
      return;
    }
    if (current.items.length === 0 && !current.failed) {
      const place = peekCollectiblesPlace(ownerAccountId);
      if (place && place.items.length > 0 && !place.failed) {
        const restored = { ...place, loadKey, failed: false as const };
        holdingsRef.current = restored;
        setHoldings(restored);
        if (!discoveryFetchActive || !restored.hasMore) return;
      }
    }

    let cancelled = false;
    setLiveListError(null);
    const applyPage = (
      items: OwnedScarceItem[],
      nextFromEnd: number,
      hasMore: boolean,
      faces?: Map<string, CollectionCreatorFace>
    ) => {
      if (cancelled) return;
      setLiveListError(null);
      if (faces && faces.size > 0) {
        setCreatorFaces((prev) => {
          const next = new Map(prev);
          for (const [id, face] of faces) next.set(id, face);
          return next;
        });
      }
      rememberCollectiblesHeldKinds(ownerAccountId, items);
      putOwnedVaultPage(
        ownerAccountId,
        {
          items,
          nextFromEnd,
          hasMore,
        },
        faces && faces.size > 0 ? Object.fromEntries(faces) : undefined
      );
      setHoldings((prev) => {
        const keepTail =
          !discoveryFetchActive &&
          prev.loadKey?.startsWith(`${ownerAccountId}:`) &&
          prev.items.length > items.length;
        const next = keepTail
          ? {
              items: mergeCatalogHead(
                prev.items,
                items.map(toPortfolioHoldingPeek),
                (item) => item.tokenId
              ),
              owned: mergeCatalogHead(
                prev.owned,
                items,
                (item) => item.tokenId
              ),
              nextFromEnd: prev.nextFromEnd,
              hasMore: prev.hasMore,
              loadKey,
              failed: false,
            }
          : holdingsStateFromItems(items, nextFromEnd, hasMore, loadKey);
        collectiblesVaultDirty.delete(collectiblesPlaceKey(ownerAccountId));
        writeCollectiblesPlace(ownerAccountId, next);
        return next;
      });
    };

    const facesForItems = async (
      items: OwnedScarceItem[]
    ): Promise<Map<string, CollectionCreatorFace>> => {
      const ids = [
        ...new Set(
          items
            .map((item) => item.creatorId?.trim())
            .filter((id): id is string => Boolean(id))
        ),
      ];
      if (ids.length === 0) return new Map();
      const { fetchCollectionCreatorFaces } = await import(
        '@/features/scarces/collection-creator-face'
      );
      return fetchCollectionCreatorFaces(createReadOnlyOnSocialClient(), ids);
    };

    void (async () => {
      if (seedPromise && retryKey === 0) {
        const data = await seedPromise;
        if (cancelled) return;
        if (
          data.holdings &&
          data.holdings.items.length > 0 &&
          data.accountId &&
          data.accountId === ownerAccountId
        ) {
          const seedFaces = new Map(Object.entries(data.creatorFaces ?? {}));
          const faces =
            seedFaces.size > 0
              ? seedFaces
              : await facesForItems(data.holdings.items);
          if (cancelled) return;
          applyPage(
            data.holdings.items,
            data.holdings.nextFromEnd,
            data.holdings.hasMore,
            faces
          );
          if (!discoveryFetchActive || !data.holdings.hasMore) return;
        }
      }

      try {
        const page = discoveryFetchActive
          ? await fetchOwnedScarcesAll(ownerAccountId, {
              maxTokens: VAULT_OWNED_MAX_TOKENS,
              bypassCache: true,
            })
          : await fetchOwnedScarcesPage(ownerAccountId);
        if (cancelled) return;
        const faces = await facesForItems(page.items);
        if (cancelled) return;
        applyPage(page.items, page.nextFromEnd, page.hasMore, faces);
      } catch {
        if (cancelled) return;
        const prev = holdingsRef.current;
        if (
          prev.items.length > 0 &&
          prev.loadKey?.startsWith(`${ownerAccountId}:`)
        ) {
          setLiveListError(
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? emptyCopy.youreOffline
              : discoveryFetchActive && settledSearch.trim()
                ? emptyCopy.couldntSearch
                : 'Couldn’t refresh collectibles.'
          );
          return;
        }
        setLiveListError(null);
        setHoldings({
          ...EMPTY_HOLDINGS,
          loadKey,
          failed: true,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    discoveryFetchActive,
    ownerAccountId,
    loadKey,
    seedPromise,
    retryKey,
    settledSearch,
  ]);

  useEffect(() => {
    if (!isSelf) {
      return;
    }
    let cancelled = false;
    void listOfflineAlbums()
      .then((albums) => {
        if (cancelled) return;
        setOfflineHoldings(albums.map(offlineAlbumToHoldingPeek));
        setOfflineReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setOfflineHoldings([]);
        setOfflineReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [retryKey, isSelf]);

  const status: LoadStatus = !ownerAccountId
    ? 'idle'
    : holdings.loadKey !== loadKey
      ? 'loading'
      : holdings.failed
        ? 'error'
        : 'ready';

  const loadMore = useCallback(() => {
    if (!ownerAccountId || !holdings.hasMore || loadingMore) return;
    setLoadingMore(true);
    setLiveListError(null);
    void fetchOwnedScarcesPage(ownerAccountId, {
      fromEnd: holdings.nextFromEnd,
    })
      .then((page) => {
        setLiveListError(null);
        setHoldings((prev) => {
          const seen = new Set(prev.items.map((item) => item.tokenId));
          const ownedSeen = new Set(prev.owned.map((item) => item.tokenId));
          const nextItems = [...prev.items];
          const nextOwned = [...prev.owned];
          for (const row of page.items) {
            const peek = toPortfolioHoldingPeek(row);
            if (!seen.has(peek.tokenId)) {
              seen.add(peek.tokenId);
              nextItems.push(peek);
            }
            if (!ownedSeen.has(row.tokenId)) {
              ownedSeen.add(row.tokenId);
              nextOwned.push(row);
            }
          }
          const next = {
            ...prev,
            items: nextItems,
            owned: nextOwned,
            nextFromEnd: page.nextFromEnd,
            hasMore: page.hasMore,
          };
          writeCollectiblesPlace(ownerAccountId, next);
          return next;
        });
      })
      .catch(() => {
        setLiveListError('Couldn’t load more.');
      })
      .finally(() => setLoadingMore(false));
  }, [
    ownerAccountId,
    holdings.hasMore,
    holdings.nextFromEnd,
    loadingMore,
    setHoldings,
    setLoadingMore,
  ]);

  const sameOwnerHoldings =
    Boolean(ownerAccountId) &&
    holdings.loadKey != null &&
    holdings.loadKey.startsWith(`${ownerAccountId}:`) &&
    holdings.items.length > 0;
  /** Offline library is owner-vault only — skip when browsing someone else. */
  const selfOfflineHoldings = useMemo(
    () => (isSelf ? offlineHoldings : []),
    [isSelf, offlineHoldings]
  );
  const selfOfflineReady = isSelf ? offlineReady : true;
  const vaultItems = useMemo(
    () =>
      sameOwnerHoldings ? holdings.items : isSelf ? selfOfflineHoldings : [],
    [sameOwnerHoldings, holdings.items, isSelf, selfOfflineHoldings]
  );
  const usingOfflineLibrary =
    isSelf && !sameOwnerHoldings && selfOfflineHoldings.length > 0;
  const hasPaintedRows = vaultItems.length > 0;
  const loadingPresentation = loadingMore
    ? resolveAppLoadingPresentation('appending', { hasPaintedRows })
    : status === 'loading'
      ? resolveAppLoadingPresentation(hasPaintedRows ? 'refreshing' : 'cold', {
          hasPaintedRows,
        })
      : null;
  const errorPresentation =
    status === 'error' || liveListError
      ? resolveAppLoadingPresentation('error', { hasPaintedRows })
      : null;
  const showVaultSkeleton =
    loadingPresentation === 'skeleton' ||
    (!pageAccountId && !selfOfflineReady && !viewerAccountId);
  const showRefreshOverlay = errorPresentation === 'overlay';
  const showStateError = errorPresentation === 'state';
  const showLibrary = loadingPresentation !== 'skeleton';

  const filtered = useMemo(() => {
    let byKind = filterHoldingsByMedium(vaultItems, mediumFilter);
    if (facetMedium === 'audio' && audioFormatFilter) {
      byKind = byKind.filter((item) => item.audioFormat === audioFormatFilter);
    }
    if (selectedFacets.length > 0) {
      byKind = byKind.filter((item) =>
        selectedFacets.some((facet) => item.facets?.includes(facet))
      );
    }
    if (creatorFilter) {
      byKind = byKind.filter((item) =>
        holdingsMatchCreator(item, creatorFilter)
      );
    }
    if (seriesFilter) {
      byKind = byKind.filter((item) => holdingsMatchSeries(item, seriesFilter));
    }
    if (!trimmedSearch) return byKind;
    return byKind.filter((item) => {
      const creatorId = item.creatorId?.trim();
      return holdingsMatchQuery(item, trimmedSearch, {
        creatorDisplayName: creatorId
          ? collectionCreatorNameLine(
              creatorId,
              creatorFaces.get(creatorId)?.displayName
            )
          : null,
      });
    });
  }, [
    vaultItems,
    mediumFilter,
    facetMedium,
    audioFormatFilter,
    selectedFacets,
    creatorFilter,
    seriesFilter,
    trimmedSearch,
    creatorFaces,
  ]);

  const creatorIdsKey = useMemo(() => {
    const ids = [
      ...new Set(
        vaultItems
          .map((item) => item.creatorId?.trim())
          .filter((id): id is string => Boolean(id))
      ),
    ].sort();
    return ids.join('|');
  }, [vaultItems]);

  useEffect(() => {
    if (!creatorIdsKey) {
      setCreatorFaces(new Map());
      return;
    }
    const ids = creatorIdsKey.split('|');
    let cancelled = false;
    void (async () => {
      const missing = ids.filter((id) => !creatorFaces.has(id));
      if (missing.length === 0) return;
      const { fetchCollectionCreatorFaces } = await import(
        '@/features/scarces/collection-creator-face'
      );
      const faces = await fetchCollectionCreatorFaces(
        createReadOnlyOnSocialClient(),
        missing
      );
      if (cancelled) return;
      setCreatorFaces((prev) => {
        const next = new Map(prev);
        for (const [id, face] of faces) next.set(id, face);
        if (ownerAccountId) {
          const cached = peekOwnedVaultPage(ownerAccountId);
          if (cached) {
            putOwnedVaultPage(ownerAccountId, cached, Object.fromEntries(next));
          }
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // Face map is read for a missing-id skip; holdings apply writes it first.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- creatorIdsKey gates fetch
  }, [creatorIdsKey, ownerAccountId]);

  const displayNames = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const [id, face] of creatorFaces) {
      map.set(id, collectionCreatorNameLine(id, face.displayName));
    }
    return map;
  }, [creatorFaces]);

  const displayGroups = useMemo(
    () =>
      sortHoldingsLibrary(
        groupHoldingsLibrary(filtered),
        librarySort,
        displayNames
      ),
    [filtered, librarySort, displayNames]
  );
  const inventorySource = useMemo(
    () => filterHoldingsByMedium(vaultItems, mediumFilter),
    [vaultItems, mediumFilter]
  );
  const vaultCreators = useMemo(() => {
    return vaultInventoryCreators(inventorySource).map((entry) => ({
      id: entry.id,
      label:
        entry.id === COLLECTIBLES_CREATOR_OTHER
          ? 'Other'
          : collectionCreatorNameLine(
              entry.id,
              creatorFaces.get(entry.id)?.displayName
            ),
    }));
  }, [inventorySource, creatorFaces]);
  const vaultSeries = useMemo(() => {
    return vaultInventorySeries(inventorySource).map((entry) => ({
      id: entry.id,
      label: entry.label,
    }));
  }, [inventorySource]);
  const showCreatorHeadings =
    displayGroups.length > 1 || Boolean(creatorFilter);
  const jumpCreators = useMemo(
    () =>
      displayGroups.length >= COLLECTIBLES_LIBRARY_JUMP_MIN
        ? displayGroups.map((group) => ({
            id: group.creatorKey,
            label: group.creatorId
              ? collectionCreatorNameLine(
                  group.creatorId,
                  creatorFaces.get(group.creatorId)?.displayName
                )
              : 'Other',
          }))
        : [],
    [displayGroups, creatorFaces]
  );
  const ownedByToken = useMemo(() => {
    const map = new Map<string, OwnedScarceItem>();
    for (const row of holdings.owned) {
      map.set(row.tokenId, row);
    }
    return map;
  }, [holdings.owned]);

  const refreshOwned = useCallback(() => {
    if (!viewerAccountId) return;
    invalidateOwnedVaultCache(viewerAccountId);
    forgetCollectiblesPlace(viewerAccountId);
  }, [viewerAccountId]);

  const clientDiscoveryFilterActive =
    trimmedSearch.length > 0 ||
    mediumFilter !== 'all' ||
    (facetMedium != null &&
      (selectedFacets.length > 0 || Boolean(audioFormatFilter))) ||
    Boolean(creatorFilter) ||
    Boolean(seriesFilter);
  const facetOrFormatActive =
    (facetMedium != null &&
      (selectedFacets.length > 0 || Boolean(audioFormatFilter))) ||
    Boolean(creatorFilter) ||
    Boolean(seriesFilter);

  /** OS vault entry with no wallet — portfolio routes always have pageAccountId. */
  const showConnectPrompt =
    !pageAccountId &&
    selfOfflineReady &&
    (!isConnected || !viewerAccountId) &&
    !usingOfflineLibrary;
  const hasVaultItems = vaultItems.length > 0;
  const emptyVault =
    !usingOfflineLibrary &&
    status === 'ready' &&
    Boolean(ownerAccountId) &&
    holdings.items.length === 0;
  const showDiscoveryChrome =
    !showConnectPrompt &&
    !emptyVault &&
    (hasVaultItems || Boolean(pageAccountId) || urlDiscoveryActive);
  const searching = trimmedSearch.length > 0;
  // Settled miss, or soft-hold while draft still misses after a published `q`.
  const emptySearch =
    vaultItems.length > 0 &&
    searching &&
    filtered.length === 0 &&
    !holdings.hasMore &&
    !loadingMore &&
    (settledSearch === trimmedSearch || settledSearch.length > 0);
  const emptyFilter =
    vaultItems.length > 0 &&
    !trimmedSearch &&
    clientDiscoveryFilterActive &&
    filtered.length === 0 &&
    !holdings.hasMore &&
    !loadingMore;
  const clearSearch = useCallback(() => {
    setSearchDraft('');
  }, [setSearchDraft]);
  const vaultErrorMessage =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching || settledSearch.trim()
        ? emptyCopy.couldntSearch
        : isSelf
          ? 'Couldn’t load your collectibles.'
          : 'Couldn’t load collectibles.';
  const vaultRefreshErrorMessage =
    liveListError ??
    (typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching || settledSearch.trim()
        ? emptyCopy.couldntSearch
        : isSelf
          ? 'Couldn’t refresh your collectibles.'
          : 'Couldn’t refresh collectibles.');
  const showOfflineOnly =
    usingOfflineLibrary &&
    (!viewerAccountId || status === 'error' || status === 'idle');
  const emptyFilterLabel =
    MARKET_MEDIUM_FILTERS.find((tab) => tab.id === mediumFilter)?.label ??
    'items';

  const filterAwaitingLoad =
    clientDiscoveryFilterActive &&
    filtered.length === 0 &&
    holdings.hasMore &&
    !emptyFilter &&
    !emptySearch &&
    vaultItems.length > 0 &&
    (status === 'ready' || usingOfflineLibrary);

  const showLoadMore =
    holdings.hasMore &&
    (status === 'ready' || usingOfflineLibrary) &&
    (filtered.length > 0 || !clientDiscoveryFilterActive || filterAwaitingLoad);

  const loadMoreLabel = loadingMore
    ? 'Loading…'
    : filterAwaitingLoad && filtered.length === 0
      ? emptyCopy.lookingForMatches
      : 'Show more';

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreSentinelRef,
    enabled: showLoadMore && !clientDiscoveryFilterActive,
    onIntersect: loadMore,
  });

  const portfolioBackHref =
    resolvedShell === 'portfolio' && pageAccountId
      ? portfolioCollectionDrawerPath(pageAccountId)
      : null;
  const dockBackHref = portfolioBackHref ?? APP_HOME_PATH;
  const onDockBack = usePortfolioVaultDockBack(
    resolvedShell === 'portfolio' ? pageAccountId : null,
    dockBackHref
  );

  const body = (
    <div className={VAULT_PAGE_CLASS} data-collectibles-back={dockBackHref}>
      {/*
       * One-pane frost owner — zero-height sticky band; its ::before sheets
       * the header zone + one strip slot below the rail, so a docking account
       * glides into frost that is already there (no seam, no grow-snap).
       * The library sets --collectibles-strip-slot on the page root.
       */}
      <div className="collectibles-chrome-glass" aria-hidden />
      {showVaultSkeleton ? (
        <section
          className="market-section collectibles-library"
          aria-busy="true"
          aria-label="Collectibles"
        >
          <p className="sr-only">Loading collectibles…</p>
          <CollectiblesLibrarySkeleton />
        </section>
      ) : showLibrary &&
        filtered.length > 0 &&
        (status === 'ready' ||
          usingOfflineLibrary ||
          loadingPresentation === 'preserve') ? (
        <>
          {ownerAccountId && !usingOfflineLibrary && showRefreshOverlay ? (
            <OsChromeListAlert
              message={vaultRefreshErrorMessage}
              onRetry={() => {
                if (liveListError === 'Couldn’t load more.') {
                  loadMore();
                  return;
                }
                setRetryKey((n) => n + 1);
              }}
            />
          ) : null}
          {showOfflineOnly ? (
            <CatalogStatusLine>
              Downloaded music — available offline.
            </CatalogStatusLine>
          ) : null}
          <CollectiblesVaultLibrary
            groups={displayGroups}
            ownedByToken={ownedByToken}
            showCreatorHeadings={showCreatorHeadings}
            selectedCreator={creatorFilter}
            creatorFaces={creatorFaces}
            refreshing={loadingPresentation === 'preserve'}
            onSelectCreator={(creatorKey) =>
              replaceDiscoveryParams({
                creator: creatorFilter === creatorKey ? null : creatorKey,
              })
            }
            renderOwnerMenu={
              isSelf
                ? (owned) => (
                    <CollectiblesHoldingRowMenu
                      item={owned}
                      onList={() => {
                        setSellItem(owned);
                        setSellOpen(true);
                      }}
                      onTransfer={() => {
                        setTransferItem(owned);
                        setTransferOpen(true);
                      }}
                      onDelisted={refreshOwned}
                    />
                  )
                : undefined
            }
            onTransferEdition={
              isSelf
                ? (owned) => {
                    setTransferItem(owned);
                    setTransferOpen(true);
                  }
                : undefined
            }
            onSellEdition={
              isSelf
                ? (owned) => {
                    setSellItem(owned);
                    setSellOpen(true);
                  }
                : undefined
            }
            onEditionListOpenChange={setEditionListOpen}
          />
        </>
      ) : (
        <OsPageBodyAppear>
          {showConnectPrompt ? (
            <div className="market-page-empty">
              <p className="market-page-empty-copy">
                {COLLECTIBLES_CONNECT_HINT}
              </p>
              <div className="collectibles-empty-actions">
                <OsEmptyAction onClick={() => void connect()}>
                  Connect
                </OsEmptyAction>
                <OsEmptyAction href={APP_MARKET_PATH}>
                  Browse Market
                </OsEmptyAction>
              </div>
            </div>
          ) : null}

          {ownerAccountId && !usingOfflineLibrary && showStateError ? (
            <ListLoadError
              message={vaultErrorMessage}
              onRetry={() => setRetryKey((n) => n + 1)}
            />
          ) : null}

          {showOfflineOnly ? (
            <CatalogStatusLine>
              Downloaded music — available offline.
            </CatalogStatusLine>
          ) : null}

          {emptyVault ? (
            <div className="market-page-empty">
              <p className="market-page-empty-copy">
                {isSelf
                  ? 'Nothing in your vault yet. Collect a scarce on Market, or release your own drop.'
                  : 'Nothing held yet.'}
              </p>
              {isSelf ? (
                <div className="collectibles-empty-actions">
                  <OsEmptyAction href={APP_MARKET_PATH}>
                    Browse Market
                  </OsEmptyAction>
                  <OsEmptyAction href={APP_DROP_CREATE_PATH}>
                    Create a drop
                  </OsEmptyAction>
                </div>
              ) : (
                <div className="collectibles-empty-actions">
                  <OsEmptyAction href={APP_MARKET_PATH}>
                    Browse Market
                  </OsEmptyAction>
                </div>
              )}
            </div>
          ) : null}

          {emptySearch ? (
            <>
              <CatalogStatusLine>{emptyCopy.noMatches}</CatalogStatusLine>
              <div className="standing-panel-empty-actions">
                <OsEmptyAction onClick={clearSearch}>
                  Clear search
                </OsEmptyAction>
              </div>
            </>
          ) : null}

          {emptyFilter ? (
            <div className="market-page-empty">
              <p className="market-page-empty-copy">
                {facetOrFormatActive
                  ? emptyCopy.noMatchesForFilters
                  : isSelf
                    ? `No ${emptyFilterLabel.toLowerCase()} in your vault.`
                    : `No ${emptyFilterLabel.toLowerCase()} held.`}
              </p>
              <div className="collectibles-empty-actions">
                <OsEmptyAction onClick={clearDiscovery}>Show all</OsEmptyAction>
              </div>
            </div>
          ) : null}

          {filterAwaitingLoad ? (
            <CatalogStatusLine>{emptyCopy.lookingForMatches}</CatalogStatusLine>
          ) : null}
        </OsPageBodyAppear>
      )}

      {showLoadMore ? (
        <>
          <OsLoadMore
            onClick={loadMore}
            pending={loadingMore}
            disabled={loadingMore}
          >
            {loadMoreLabel}
          </OsLoadMore>
          <div ref={loadMoreSentinelRef} aria-hidden />
        </>
      ) : null}
    </div>
  );

  return (
    <>
      <OsAppScreen
        title="Collectibles"
        compactChrome
        scrollTuck="search"
        scrollTuckPinned={scrollTuckPinned}
        dockBack
        leading={null}
        onDockBack={onDockBack}
        backFallbackHref={dockBackHref}
        glassChrome
        feedSession={columnSession}
        scrollRootRef={scrollRootRef}
        actions={<CollectiblesHeaderActions pageAccountId={ownerAccountId} />}
        heading={
          showDiscoveryChrome ? (
            <CollectiblesSearchHeading
              query={searchQuery}
              onQueryChange={setSearchDraft}
              onFocus={onSearchFocus}
              onBlur={onSearchBlur}
            />
          ) : undefined
        }
        toolbar={
          showDiscoveryChrome ? (
            <CollectiblesFilterToolbar
              ready
              medium={mediumFilter}
              audioFormat={audioFormatFilter}
              selectedFacets={selectedFacets}
              heldKinds={resolveCollectiblesHeldKinds({
                items: vaultItems,
                selected: mediumFilter,
                accountId: ownerAccountId,
                seedHeldKinds,
              })}
              vaultCreators={vaultCreators}
              vaultSeries={vaultSeries}
              selectedCreator={creatorFilter}
              selectedSeries={seriesFilter}
              sort={librarySort}
              jumpCreators={jumpCreators}
              onSortChange={(sort) => replacePageQuery({ ...pageQuery, sort })}
              onMediumChange={setMediumFilter}
              onAudioFormatChange={(format) =>
                replaceDiscoveryParams({ audioFormat: format })
              }
              onFacetsChange={(facets) => replaceDiscoveryParams({ facets })}
              onCreatorChange={(creator) => replaceDiscoveryParams({ creator })}
              onSeriesChange={(series) => replaceDiscoveryParams({ series })}
              onClear={clearDiscovery}
              onMenuOpenChange={setScrollTuckPinned}
            />
          ) : undefined
        }
      >
        {body}
      </OsAppScreen>
      {isSelf ? (
        <>
          <ScarceSellSheet
            open={sellOpen && sellItem != null}
            item={sellItem}
            sellerAccountId={viewerAccountId}
            zIndex={sheetZIndexOverCopyList(editionListOpen)}
            onOpenChange={(open) => {
              setSellOpen(open);
              if (!open) setSellItem(null);
            }}
            onListed={() => {
              setSellOpen(false);
              setSellItem(null);
              refreshOwned();
            }}
          />
          <ScarceTransferSheet
            open={transferOpen && transferItem != null}
            item={transferItem}
            copies={collectiblesTransferCopies(transferItem)}
            ownerAccountId={viewerAccountId}
            zIndex={sheetZIndexOverCopyList(editionListOpen)}
            onOpenChange={(open) => {
              setTransferOpen(open);
              if (!open) setTransferItem(null);
            }}
            onTransferred={() => {
              refreshOwned();
            }}
          />
        </>
      ) : null}
    </>
  );
}
