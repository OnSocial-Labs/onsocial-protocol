'use client';

import { compareHasuraInt, indexerTimestampMs } from '@onsocial/sdk';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePlaceScroll } from '@/hooks/use-place-scroll';
import {
  SEARCH_DRAFT_DEBOUNCE_MS,
  useSearchDraft,
} from '@/hooks/use-search-draft';
import {
  CATALOG_PLACE_MEMORY_TTL_MS,
  mergeCatalogHead,
} from '@/lib/catalog-place-memory';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { MultiplyIcon, PulsingDots, StarMovingFillIcon } from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { MarketSearchHeading } from '@/features/market/market-heading';
import { MarketCreatorShop } from '@/features/market/market-creator-shop';
import { useCatalogDockBack } from '@/hooks/use-catalog-dock-back';
import { warmDropPanel } from '@/lib/thread-first-page';
import {
  listedCollectionIdSet,
  marketCreatorBackHref,
  marketCreatorBrowseLabel,
  marketCreatorCatalogShell,
  marketCreatorDocumentTitle,
  marketCreatorDropMatchesMedium,
  marketCreatorDropMatchesQuery,
  marketCreatorEmptyCopy,
  marketCreatorScreenTitle,
  marketCreatorSearchPlaceholder,
} from '@/features/market/market-creator-view';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import { emptyCopy } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsRowAction } from '@/lib/os-row-action';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import { marketBrowseColdPending } from '@/features/market/market-browse-settle';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import { partitionMarketListingsLiveFirst } from '@/features/market/market-listing-rank';
import { MarketListingRow } from '@/features/market/market-listing-row';
import type { MarketAudioFormatFilter } from '@/features/market/market-audio-format';
import {
  listingFilterFromSort,
  type MarketListingFilter,
} from '@/features/market/market-listing-filter';
import { MarketListingToolbar } from '@/features/market/market-listing-toolbar';
import {
  MARKET_MEDIUM_FILTERS,
  type MarketMediumFilter,
} from '@/features/market/market-medium';
import {
  EMPTY_MARKET_PAGE_QUERY,
  marketBrowseParamsKey,
  marketQueryPath,
  marketSeedParamsKey,
  parseMarketPageQueryFromSearch,
  type MarketPageData,
  type MarketPageQuery,
} from '@/lib/load-market-page';
import {
  auctionExpiresAtMs,
  collectionIdFromTokenId,
  fetchMarketListings,
  fetchMarketSales,
  fetchOwnedScarcesPage,
  excludeOwnedNativeListings,
  ownedListedItemsFromViewerListings,
  invalidateLiveListingsCache,
  isPrimaryThoughtListing,
  listingCreatorAccountId,
  marketListingRowKey,
  fetchScarceTokenMeta,
  viewerOwnsRelatedEdition,
  type MarketListingItem,
  type MarketListingsPage,
  type MarketListingSort,
  type MarketSaleItem,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { peekOwnedVaultPage } from '@/features/market/owned-vault-cache';
import {
  refreshOwnedHoldings,
  sentTransferTokenIds,
} from '@/lib/owned-holdings-refresh';
import {
  forgetMarketListing,
  marketListingMatches,
  registerDropForget,
  registerDropReprice,
  registerMarketForget,
  registerMarketReprice,
} from '@/lib/catalog-trade';
import { MarketOfferRow } from '@/features/market/market-offer-row';
import {
  MarketOwnedRow,
  ownedAuthorAccountId,
} from '@/features/market/market-owned-row';
import {
  arePostAuthorProfilesResolved,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import {
  MarketSaleRow,
  salePartyAccountId,
} from '@/features/market/market-sale-row';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import type { ScarceBidSuccessDetail } from '@/features/scarces/scarce-bid-form';
import {
  executeListingAction,
  type ListingActionItem,
} from '@/features/scarces/listing-actions';
import {
  ScarceBidSheet,
  type ScarceBidListing,
} from '@/features/scarces/scarce-bid-sheet';
import {
  ScarceBuySheet,
  type ScarceBuyListing,
} from '@/features/scarces/scarce-buy-sheet';
import {
  postScarceKey,
  setScarceEmbedOverride,
} from '@/features/scarces/scarce-embed-ledger';
import {
  ScarceOfferSheet,
  type ScarceOfferListing,
} from '@/features/scarces/scarce-offer-sheet';
import type { ScarceOfferSuccessDetail } from '@/features/scarces/scarce-offer-form';
import {
  fetchLiveListingTokenIds,
  fetchMyOpenTokenOffers,
  fetchOfferSummariesByTokenIds,
  fetchTokenOwnerId,
  offersWithoutLiveListing,
  type MyOpenTokenOffer,
  type TokenOfferSummary,
} from '@/features/scarces/scarce-offers';
import { ScarceOffersSheet } from '@/features/scarces/scarce-offers-sheet';
import { SCARCE_Z } from '@/features/scarces/scarce-overlay-z';
import { ScarceSellSheet } from '@/features/scarces/scarce-sell-sheet';
import { ScarceTransferSheet } from '@/features/scarces/scarce-transfer-sheet';
import { useScarceTransferCopies } from '@/features/scarces/use-scarce-transfer-copies';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { fetchCollectionsByCreatorPage } from '@/features/scarces/collections-data';
import { normalizeDropFacetMedium } from '@/features/scarces/drop-facets';
import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';
import { collectionToProfileStoreDrop } from '@/lib/profile-store-map';
import { filterDropsNotListed } from '@/lib/profile-store-available';
import type { ProfileStoreDrop } from '@/lib/profile-store-types';
import { APP_DROPS_PATH, APP_HOME_PATH, appPath } from '@/lib/app-routes';
import { MARKET_INDEX_PAGE_CLASS } from '@/lib/os-chrome-page';
import { portfolioCollectiblesPath } from '@/lib/overlay-routes';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

type LoadStatus = 'loading' | 'ready' | 'error';

/** Initial Recent sales rows; expand shows the rest of the fetched window. */
const RECENT_SALES_PREVIEW = 8;

/** Catalog page size for infinite scroll. */
const LISTINGS_PAGE_SIZE = 40;
/** Creator shop drops. A full page means older drops still exist. */
const CREATOR_DROPS_PAGE = 48;
/** Mute last rows only if the live check is still in flight — skip flicker on fast hits. */
const CATALOG_REFRESH_MUTE_MS = 160;
/** Same lifetime as the scroll line for this tab. */
const CATALOG_CACHE_TTL_MS = CATALOG_PLACE_MEMORY_TTL_MS;
const CATALOG_CACHE_MAX_ENTRIES = 12;

/**
 * Survives leaving Market so a return paints the pages already loaded.
 * Entries keep their own `at`: a strip or reprice rewrite must not extend
 * the lifetime of the pages it edits.
 */
const marketCatalogPages = createAppCache<MarketCatalogCacheEntry>({
  name: 'market-catalog-pages',
  max: CATALOG_CACHE_MAX_ENTRIES,
  ttlMs: CATALOG_CACHE_TTL_MS,
  idleMs: CATALOG_CACHE_TTL_MS,
});

function marketCatalogEntries(): Array<[string, MarketCatalogCacheEntry]> {
  const out: Array<[string, MarketCatalogCacheEntry]> = [];
  for (const key of marketCatalogPages.keys()) {
    const entry = peekFreshMarketCatalog(key);
    if (entry) out.push([key, entry]);
  }
  return out;
}

function writeMarketCatalog(key: string, entry: MarketCatalogCacheEntry): void {
  marketCatalogPages.set(key, entry);
}

function peekFreshMarketCatalog(
  key: string,
  now: number = Date.now()
): MarketCatalogCacheEntry | null {
  const hit = marketCatalogPages.peek(key);
  if (!hit) return null;
  if (now - hit.at > CATALOG_CACHE_TTL_MS) {
    marketCatalogPages.delete(key);
    return null;
  }
  return hit;
}

function stripMarketCatalog(target: {
  tokenId?: string;
  listingId?: string;
}): void {
  for (const [key, entry] of marketCatalogEntries()) {
    const items = entry.items.filter(
      (item) => !marketListingMatches(item, target)
    );
    if (items.length === entry.items.length) continue;
    if (items.length === 0) marketCatalogPages.delete(key);
    else writeMarketCatalog(key, { ...entry, items });
  }
}

function repriceMarketCatalog(target: {
  tokenId?: string;
  listingId?: string;
  priceNear: string;
}): void {
  for (const [key, entry] of marketCatalogEntries()) {
    let changed = false;
    const items = entry.items.map((item) => {
      if (
        !marketListingMatches(item, target) ||
        item.priceNear === target.priceNear
      ) {
        return item;
      }
      changed = true;
      return { ...item, priceNear: target.priceNear };
    });
    if (changed) writeMarketCatalog(key, { ...entry, items });
  }
}

registerMarketForget(stripMarketCatalog);
registerMarketReprice(repriceMarketCatalog);

type MarketCatalogCacheEntry = {
  items: MarketListingItem[];
  nextOffset: number;
  hasMore: boolean;
  at: number;
};

/** Cache key omits retry — Retry always bypasses the map. */
function marketCatalogCacheKey(opts: {
  listingFilter: MarketListingFilter;
  listingSort: MarketListingSort;
  search: string;
  creatorFilter: string;
  appFilter: string;
  discoveryParamsKey: string;
}): string {
  return [
    opts.listingFilter,
    opts.listingSort,
    opts.search,
    opts.creatorFilter,
    opts.appFilter,
    opts.discoveryParamsKey,
  ].join('|');
}

/** Server catalog pages for the current filter / sort / search params. */
interface ListingsState {
  /** Params key the loaded pages belong to; null until the first page lands. */
  paramsKey: string | null;
  items: MarketListingItem[];
  nextOffset: number;
  hasMore: boolean;
  failed: boolean;
}

const EMPTY_LISTINGS: ListingsState = {
  paramsKey: null,
  items: [],
  nextOffset: 0,
  hasMore: false,
  failed: false,
};

function seedMarketListings(seed: MarketPageQuery): ListingsState {
  const sort = seed.sort;
  const listingFilter = seed.creator ? 'all' : listingFilterFromSort(sort);
  const discoveryParamsKey = `${seed.kind}|${seed.facets.join(',')}|${seed.audioFormat ?? ''}`;
  const cacheKey = marketCatalogCacheKey({
    listingFilter,
    listingSort: sort,
    search: '',
    creatorFilter: seed.creator ?? '',
    appFilter: seed.app ?? '',
    discoveryParamsKey,
  });
  const cached = peekFreshMarketCatalog(cacheKey);
  if (!cached || cached.items.length === 0) return EMPTY_LISTINGS;
  return {
    paramsKey: marketBrowseParamsKey({
      retryKey: 0,
      listingFilter,
      sort,
      search: '',
      creator: seed.creator,
      app: seed.app,
      kind: seed.kind,
      facets: seed.facets,
      audioFormat: seed.audioFormat,
    }),
    items: cached.items,
    nextOffset: cached.nextOffset,
    hasMore: cached.hasMore,
    failed: false,
  };
}

/** Newest-first pages of wallet-owned scarces (RPC, capped). */
interface OwnedState {
  accountId: string | null;
  items: OwnedScarceItem[];
  nextFromEnd: number;
  hasMore: boolean;
  loaded: boolean;
}

const EMPTY_OWNED: OwnedState = {
  accountId: null,
  items: [],
  nextFromEnd: 0,
  hasMore: false,
  loaded: false,
};

function ownedVaultMatchesViewer(
  ownedAccountId: string | null,
  viewerAccountId: string | null
): boolean {
  if (!ownedAccountId || !viewerAccountId) return false;
  return ownedAccountId.toLowerCase() === viewerAccountId.toLowerCase();
}

function ownedStateFromPage(
  accountId: string,
  page: Pick<OwnedState, 'items' | 'nextFromEnd' | 'hasMore'>
): OwnedState {
  return {
    accountId,
    items: page.items,
    nextFromEnd: page.nextFromEnd,
    hasMore: page.hasMore,
    loaded: true,
  };
}

function filterToKinds(
  filter: MarketListingFilter
): ('lazy' | 'native' | 'auction')[] | undefined {
  if (filter === 'auctions') return ['auction'];
  if (filter === 'fixed') return ['lazy', 'native'];
  return undefined;
}

function dedupeListings(items: MarketListingItem[]): MarketListingItem[] {
  const byKey = new Map<string, MarketListingItem>();
  for (const item of items) byKey.set(marketListingRowKey(item), item);
  return [...byKey.values()];
}

function catalogPageMatches(
  current: ListingsState,
  page: MarketListingsPage,
  paramsKey: string
): boolean {
  if (current.paramsKey !== paramsKey) return false;
  if (current.hasMore !== page.hasMore) return false;
  if (current.nextOffset !== page.nextOffset) return false;
  if (current.items.length !== page.items.length) return false;
  return current.items.every(
    (item, index) =>
      marketListingRowKey(item) === marketListingRowKey(page.items[index]!)
  );
}

function sourcePostCoords(
  path: string | undefined
): { author: string; postId: string } | null {
  if (!path?.trim()) return null;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  if (!match?.[1] || !match[2]) return null;
  return { author: match[1], postId: match[2] };
}

/** Suspense boundary — soft nav reads `useSearchParams` before RSC seed. */
export function MarketPagePanel(
  props: {
    seedQuery?: MarketPageQuery;
    seedPromise?: Promise<MarketPageData | null> | null;
  } = {}
) {
  return (
    <Suspense fallback={null}>
      <MarketPagePanelInner {...props} />
    </Suspense>
  );
}

function MarketPagePanelInner({
  seedQuery = EMPTY_MARKET_PAGE_QUERY,
  seedPromise = null,
}: {
  seedQuery?: MarketPageQuery;
  seedPromise?: Promise<MarketPageData | null> | null;
} = {}) {
  const {
    accountId: viewerAccountId,
    getSigningWallet,
    isLoading: walletLoading,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const router = useRouter();
  const searchParams = useSearchParams();
  const seedKey = marketSeedParamsKey(seedQuery);
  const [query, setQuery] = useState<MarketPageQuery>(seedQuery);
  const creatorFilter = query.creator;
  const shopMode = Boolean(creatorFilter);
  const urlSearch = searchParams?.toString() ?? '';
  const urlQuery = useMemo(
    () => parseMarketPageQueryFromSearch(urlSearch ? `?${urlSearch}` : ''),
    [urlSearch]
  );
  const urlKey = marketSeedParamsKey(urlQuery);
  const appFilter = query.app;
  const mediumFilter = query.kind;
  const facetMedium = normalizeDropFacetMedium(mediumFilter);
  const selectedFacets = query.facets;
  const audioFormatFilter = query.audioFormat;
  const urlSort = query.sort;
  const [retryKey, setRetryKey] = useState(0);
  const [listingsState, setListingsState] = useState<ListingsState>(() =>
    seedMarketListings(seedQuery)
  );
  const [creatorDrops, setCreatorDrops] = useState<ProfileStoreDrop[]>([]);
  const [creatorDropsHasMore, setCreatorDropsHasMore] = useState(false);
  const [creatorDropOffset, setCreatorDropOffset] = useState(0);
  const [creatorDropsLoadingMore, setCreatorDropsLoadingMore] = useState(false);
  const [creatorDropsLoadMoreFailed, setCreatorDropsLoadMoreFailed] =
    useState(false);
  const [creatorDropsSettled, setCreatorDropsSettled] = useState(
    !seedQuery.creator
  );
  const [creatorFace, setCreatorFace] = useState<{
    displayName: string | null;
    avatarUrl: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [listingsError, setListingsError] = useState<string | null>(null);
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const [sales, setSales] = useState<MarketSaleItem[] | null>(null);
  const [ownedState, setOwnedState] = useState<OwnedState>(() => {
    if (!viewerAccountId) return EMPTY_OWNED;
    const cached = peekOwnedVaultPage(viewerAccountId);
    if (!cached) return EMPTY_OWNED;
    return ownedStateFromPage(viewerAccountId, cached);
  });
  const [ownedLoadingMore, setOwnedLoadingMore] = useState(false);
  const [ownedLoadMoreFailed, setOwnedLoadMoreFailed] = useState(false);
  const [buyListing, setBuyListing] = useState<ScarceBuyListing | null>(null);
  const [bidListing, setBidListing] = useState<ScarceBidListing | null>(null);
  const [offerListing, setOfferListing] = useState<ScarceOfferListing | null>(
    null
  );
  const [sellItem, setSellItem] = useState<OwnedScarceItem | null>(null);
  const [transferItem, setTransferItem] = useState<OwnedScarceItem | null>(
    null
  );
  const [offersItem, setOffersItem] = useState<OwnedScarceItem | null>(null);
  const [cancelRowKey, setCancelRowKey] = useState<string | null>(null);
  const [settleTokenId, setSettleTokenId] = useState<string | null>(null);
  const [listingFilter, setListingFilter] = useState<MarketListingFilter>(() =>
    listingFilterFromSort(urlSort)
  );
  const [listingSort, setListingSort] = useState<MarketListingSort>(
    () => urlSort
  );
  const pushedSearchRef = useRef(seedQuery.q.trim());
  const {
    draft: listingQuery,
    setDraft: setListingDraft,
    committed: debouncedQuery,
    onFocus: onListingSearchFocus,
    onBlur: onListingSearchBlur,
    replace: replaceListingSearch,
  } = useSearchDraft(seedQuery.q, {
    debounceMs: SEARCH_DRAFT_DEBOUNCE_MS,
    adoptExternal: false,
  });
  const [salesVisibleCount, setSalesVisibleCount] = useState(
    RECENT_SALES_PREVIEW
  );
  const salesSentinelRef = useRef<HTMLDivElement | null>(null);
  // Prefetch drop place chunk so listing taps are not blank.
  useEffect(() => {
    warmDropPanel();
  }, []);
  // Soft nav (shell leave → ?creator=) — flip shop mode with the URL before
  // RSC seed arrives so the cover sheet does not reveal browse Market.
  useLayoutEffect(() => {
    const locationQ =
      new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    if (
      locationQ === urlQuery.q.trim() &&
      locationQ !== pushedSearchRef.current
    ) {
      pushedSearchRef.current = locationQ;
      replaceListingSearch(locationQ);
    }
    setQuery(() => {
      if (urlQuery.q.trim() !== pushedSearchRef.current) {
        return { ...urlQuery, q: pushedSearchRef.current };
      }
      return urlQuery;
    });
    setListingSort((current) =>
      current === urlQuery.sort ? current : urlQuery.sort
    );
    if (urlQuery.creator) {
      setListingFilter('all');
    } else if (urlQuery.sort === 'ending') {
      setListingFilter('auctions');
    }
  }, [urlKey, urlQuery, replaceListingSearch]);
  useEffect(() => {
    const locationQ =
      new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    if (
      locationQ === seedQuery.q.trim() &&
      locationQ !== pushedSearchRef.current
    ) {
      pushedSearchRef.current = locationQ;
      replaceListingSearch(locationQ);
    }
    setQuery(() => {
      if (seedQuery.q.trim() !== pushedSearchRef.current) {
        return { ...seedQuery, q: pushedSearchRef.current };
      }
      return seedQuery;
    });
    setListingSort((current) =>
      current === seedQuery.sort ? current : seedQuery.sort
    );
    if (seedQuery.creator) {
      setListingFilter('all');
    } else if (seedQuery.sort === 'ending') {
      setListingFilter('auctions');
    }
  }, [seedKey, seedQuery, replaceListingSearch]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [offerByToken, setOfferByToken] = useState<
    Map<string, TokenOfferSummary>
  >(() => new Map());
  const [myOffers, setMyOffers] = useState<MyOpenTokenOffer[]>([]);
  const [offerLiveTokenIds, setOfferLiveTokenIds] = useState<Set<string>>(
    () => new Set()
  );
  const [offerLiveReady, setOfferLiveReady] = useState(false);
  const [offerTokenMeta, setOfferTokenMeta] = useState<
    Map<string, { title: string; mediaUrl?: string | null }>
  >(() => new Map());
  const [offersRevision, setOffersRevision] = useState(0);
  const listingsSentinelRef = useRef<HTMLDivElement | null>(null);
  const ownedSentinelRef = useRef<HTMLDivElement | null>(null);
  const creatorDropsSentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  /** Bumped on each first-page fetch so in-flight loadMore cannot append stale pages. */
  const listingsFetchGenRef = useRef(0);
  /** Last non-search catalog — restore instantly when the field X clears a miss. */
  const lastBrowseCatalogRef = useRef<Omit<
    MarketCatalogCacheEntry,
    'at'
  > | null>(null);
  const normalizedListingQuery = listingQuery.trim().toLowerCase();
  const searching = normalizedListingQuery.length > 0;

  const writeCatalogCache = useCallback(
    (key: string, entry: Omit<MarketCatalogCacheEntry, 'at'>) => {
      writeMarketCatalog(key, { ...entry, at: Date.now() });
    },
    []
  );

  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  });

  const replaceQuery = useCallback(
    (next: MarketPageQuery) => {
      pushedSearchRef.current = next.q.trim();
      queryRef.current = next;
      setQuery(next);
      router.replace(marketQueryPath(next), { scroll: false });
    },
    [router]
  );

  useEffect(() => {
    const q = debouncedQuery;
    if (queryRef.current.q === q) {
      pushedSearchRef.current = q;
      return;
    }
    replaceQuery({ ...queryRef.current, q });
  }, [debouncedQuery, replaceQuery]);

  const replaceSortInUrl = useCallback(
    (nextSort: MarketListingSort) => {
      replaceQuery({ ...query, sort: nextSort });
    },
    [query, replaceQuery]
  );

  const setFilter = useCallback(
    (next: MarketListingFilter) => {
      setListingFilter(next);
      if (next === 'fixed') {
        setListingSort((current) => {
          if (current !== 'ending') return current;
          replaceSortInUrl('newest');
          return 'newest';
        });
      }
    },
    [replaceSortInUrl]
  );

  // Ending soon is auction clocks only — keep the Auctions tab in sync.
  const setSort = useCallback(
    (next: MarketListingSort) => {
      setListingSort(next);
      if (next === 'ending') {
        setListingFilter('auctions');
      }
      replaceSortInUrl(next);
    },
    [replaceSortInUrl]
  );

  const shopListingFilter: MarketListingFilter = shopMode
    ? 'all'
    : listingFilter;

  useEffect(() => {
    if (!creatorFilter) return;
    const named = marketCreatorDocumentTitle({
      displayName: creatorFace?.displayName,
      creatorId: creatorFilter,
    });
    document.title = `${named} • OnSocial`;
  }, [creatorFilter, creatorFace?.displayName]);

  const discoveryParamsKey = `${mediumFilter}|${selectedFacets.join(',')}|${audioFormatFilter ?? ''}`;
  const listingsParamsKey = marketBrowseParamsKey({
    retryKey,
    listingFilter: shopListingFilter,
    sort: listingSort,
    search: debouncedQuery,
    creator: creatorFilter,
    app: appFilter,
    kind: mediumFilter,
    facets: selectedFacets,
    audioFormat: audioFormatFilter,
  });
  const catalogCacheKey = marketCatalogCacheKey({
    listingFilter: shopListingFilter,
    listingSort,
    search: debouncedQuery.toLowerCase(),
    creatorFilter,
    appFilter,
    discoveryParamsKey,
  });
  usePlaceScroll(
    `market:${catalogCacheKey}`,
    scrollRootRef,
    listingsState.items.length
  );
  const catalogLeaveRef = useRef({
    key: catalogCacheKey,
    items: listingsState.items,
    nextOffset: listingsState.nextOffset,
    hasMore: listingsState.hasMore,
  });
  useEffect(() => {
    catalogLeaveRef.current = {
      key: catalogCacheKey,
      items: listingsState.items,
      nextOffset: listingsState.nextOffset,
      hasMore: listingsState.hasMore,
    };
  });
  useEffect(() => {
    return () => {
      const snap = catalogLeaveRef.current;
      if (!snap.key || snap.items.length === 0) return;
      writeCatalogCache(snap.key, {
        items: snap.items,
        nextOffset: snap.nextOffset,
        hasMore: snap.hasMore,
      });
    };
  }, [writeCatalogCache]);
  useEffect(() => {
    const unforget = registerMarketForget((target) => {
      const strip = (items: MarketListingItem[]) =>
        items.filter((row) => !marketListingMatches(row, target));
      const browse = lastBrowseCatalogRef.current;
      if (browse) {
        const items = strip(browse.items);
        lastBrowseCatalogRef.current =
          items.length > 0 ? { ...browse, items } : null;
      }
      const leave = catalogLeaveRef.current;
      catalogLeaveRef.current = { ...leave, items: strip(leave.items) };
      setListingsState((current) => {
        const items = strip(current.items);
        return items.length === current.items.length
          ? current
          : { ...current, items };
      });
    });
    const unreprice = registerMarketReprice((target) => {
      const retag = (items: MarketListingItem[]) => {
        let changed = false;
        const next = items.map((row) => {
          if (
            !marketListingMatches(row, target) ||
            row.priceNear === target.priceNear
          ) {
            return row;
          }
          changed = true;
          return { ...row, priceNear: target.priceNear };
        });
        return changed ? next : items;
      };
      const browse = lastBrowseCatalogRef.current;
      if (browse) {
        const items = retag(browse.items);
        if (items !== browse.items) {
          lastBrowseCatalogRef.current = { ...browse, items };
        }
      }
      const leave = catalogLeaveRef.current;
      const leaveItems = retag(leave.items);
      if (leaveItems !== leave.items) {
        catalogLeaveRef.current = { ...leave, items: leaveItems };
      }
      setListingsState((current) => {
        const items = retag(current.items);
        return items === current.items ? current : { ...current, items };
      });
    });
    const unforgetDrop = registerDropForget((collectionId) => {
      setCreatorDrops((current) =>
        current.filter((drop) => drop.collectionId !== collectionId)
      );
    });
    const unrepriceDrop = registerDropReprice((collectionId, priceNear) => {
      setCreatorDrops((current) =>
        current.map((drop) =>
          drop.collectionId === collectionId ? { ...drop, priceNear } : drop
        )
      );
    });
    return () => {
      unforget();
      unreprice();
      unforgetDrop();
      unrepriceDrop();
    };
  }, []);
  const browseListingsParamsKey = marketBrowseParamsKey({
    retryKey,
    listingFilter: shopListingFilter,
    sort: listingSort,
    search: '',
    creator: creatorFilter,
    app: appFilter,
    kind: mediumFilter,
    facets: selectedFacets,
    audioFormat: audioFormatFilter,
  });
  const browseCatalogCacheKey = marketCatalogCacheKey({
    listingFilter: shopListingFilter,
    listingSort,
    search: '',
    creatorFilter,
    appFilter,
    discoveryParamsKey,
  });

  const rememberBrowseCatalog = useCallback(
    (entry: Omit<MarketCatalogCacheEntry, 'at'>) => {
      lastBrowseCatalogRef.current = {
        items: entry.items,
        nextOffset: entry.nextOffset,
        hasMore: entry.hasMore,
      };
    },
    []
  );

  const handleListingQueryChange = useCallback(
    (next: string) => {
      setListingDraft(next);
      if (next.trim()) return;
      const cached = peekFreshMarketCatalog(browseCatalogCacheKey);
      const snap = cached ?? lastBrowseCatalogRef.current;
      if (!snap) return;
      setListingsState({
        paramsKey: browseListingsParamsKey,
        items: snap.items,
        nextOffset: snap.nextOffset,
        hasMore: snap.hasMore,
        failed: false,
      });
      setCatalogRefreshing(false);
    },
    [browseCatalogCacheKey, browseListingsParamsKey, setListingDraft]
  );

  const clearNarrowFilter = useCallback(() => {
    replaceQuery({
      ...EMPTY_MARKET_PAGE_QUERY,
      sort: query.sort,
    });
  }, [query.sort, replaceQuery]);

  const setMediumFilter = useCallback(
    (next: MarketMediumFilter) => {
      replaceQuery({
        ...query,
        kind: next,
        facets: [],
        audioFormat: null,
      });
    },
    [query, replaceQuery]
  );

  const replaceDiscoveryParams = useCallback(
    (next: { facets?: string[]; audioFormat?: MarketAudioFormatFilter }) => {
      replaceQuery({
        ...query,
        facets: next.facets !== undefined ? next.facets : query.facets,
        audioFormat:
          next.audioFormat !== undefined ? next.audioFormat : query.audioFormat,
      });
    },
    [query, replaceQuery]
  );

  // First catalog page. Last rows stay up (muted if the check is slow);
  // live page replaces them. Skeleton only when we have nothing to show.
  useEffect(() => {
    const gen = ++listingsFetchGenRef.current;
    setLoadingMore(false);
    setLoadMoreFailed(false);
    setListingsError(null);

    const bypassCache = retryKey > 0;
    const cached = bypassCache ? null : peekFreshMarketCatalog(catalogCacheKey);
    const cacheFresh = cached != null;
    const browseSnap = lastBrowseCatalogRef.current;

    let paintedRows = false;
    if (cacheFresh && cached) {
      if (!debouncedQuery) {
        rememberBrowseCatalog(cached);
      }
      setListingsState({
        paramsKey: listingsParamsKey,
        items: cached.items,
        nextOffset: cached.nextOffset,
        hasMore: cached.hasMore,
        failed: false,
      });
      paintedRows = cached.items.length > 0;
    } else if (!debouncedQuery && browseSnap && browseSnap.items.length > 0) {
      setListingsState((current) =>
        current.items.length > 0
          ? current
          : {
              paramsKey: listingsParamsKey,
              items: browseSnap.items,
              nextOffset: browseSnap.nextOffset,
              hasMore: browseSnap.hasMore,
              failed: false,
            }
      );
      paintedRows = true;
    }

    let cancelled = false;
    let muteTimer: number | null = null;
    const finishRefresh = () => {
      if (muteTimer != null) {
        window.clearTimeout(muteTimer);
        muteTimer = null;
      }
      setCatalogRefreshing(false);
    };

    if (paintedRows) {
      setCatalogRefreshing(false);
      muteTimer = window.setTimeout(() => {
        if (!cancelled) setCatalogRefreshing(true);
      }, CATALOG_REFRESH_MUTE_MS);
    } else {
      setCatalogRefreshing(true);
    }

    const applyPage = (page: MarketListingsPage) => {
      if (cancelled || gen !== listingsFetchGenRef.current) return;
      setListingsError(null);
      setListingsState((current) => {
        const sameCatalog = current.paramsKey === listingsParamsKey;
        const items = sameCatalog
          ? mergeCatalogHead(current.items, page.items, marketListingRowKey)
          : page.items;
        const next = {
          items,
          nextOffset: page.nextOffset,
          hasMore: page.hasMore,
        };
        writeCatalogCache(catalogCacheKey, next);
        if (!debouncedQuery) rememberBrowseCatalog(next);
        if (
          sameCatalog &&
          catalogPageMatches(current, { ...page, items }, listingsParamsKey)
        ) {
          return current.failed ? { ...current, failed: false } : current;
        }
        return {
          paramsKey: listingsParamsKey,
          ...next,
          failed: false,
        };
      });
      finishRefresh();
    };

    const applyFail = () => {
      if (cancelled || gen !== listingsFetchGenRef.current) return;
      finishRefresh();
      setListingsError(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? emptyCopy.youreOffline
          : debouncedQuery.trim()
            ? emptyCopy.couldntSearch
            : "Couldn't load listings."
      );
      if (cacheFresh && cached) return;
      setListingsState((current) => ({
        ...current,
        paramsKey: listingsParamsKey,
        failed: current.items.length === 0,
      }));
    };

    const runClientFetch = () => {
      const kinds =
        listingSort === 'ending'
          ? (['auction'] as const)
          : filterToKinds(shopListingFilter);
      return fetchMarketListings({
        limit: LISTINGS_PAGE_SIZE,
        ...(kinds ? { kinds: [...kinds] } : {}),
        ...(debouncedQuery ? { search: debouncedQuery } : {}),
        ...(creatorFilter ? { sellerId: creatorFilter } : {}),
        ...(appFilter ? { appId: appFilter } : {}),
        ...(mediumFilter !== 'all' ? { mediumKind: mediumFilter } : {}),
        ...(selectedFacets.length ? { facets: selectedFacets } : {}),
        ...(audioFormatFilter ? { audioFormat: audioFormatFilter } : {}),
        ...(mediumFilter === 'all' ? { excludePrimaryThoughts: true } : {}),
        sort: listingSort,
      }).then(applyPage, applyFail);
    };

    // Committed search always re-queries the browser indexer path — never SSR
    // seed (e2e stubs miss custom Playwright rows once `q` is on the URL).
    const useSeed =
      Boolean(seedPromise) &&
      listingsParamsKey === seedKey &&
      !debouncedQuery.trim();
    if (useSeed && seedPromise) {
      void seedPromise.then(
        (data) => {
          if (cancelled || gen !== listingsFetchGenRef.current) return;
          if (data) {
            applyPage(data.listings);
            return;
          }
          void runClientFetch();
        },
        () => {
          void runClientFetch();
        }
      );
    } else {
      void runClientFetch();
    }

    return () => {
      cancelled = true;
      if (muteTimer != null) {
        window.clearTimeout(muteTimer);
      }
    };
  }, [
    listingsParamsKey,
    catalogCacheKey,
    shopListingFilter,
    listingSort,
    debouncedQuery,
    creatorFilter,
    appFilter,
    mediumFilter,
    selectedFacets,
    audioFormatFilter,
    retryKey,
    seedPromise,
    seedKey,
    writeCatalogCache,
    rememberBrowseCatalog,
  ]);

  const listingsReady = listingsState.paramsKey === listingsParamsKey;
  const listingsFailed = listingsReady && listingsState.failed;

  const loadMoreListings = useCallback(() => {
    if (!listingsReady || listingsState.failed) return;
    if (!listingsState.hasMore || loadingMore) return;
    const gen = listingsFetchGenRef.current;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    const kinds =
      listingSort === 'ending'
        ? (['auction'] as const)
        : filterToKinds(shopListingFilter);
    fetchMarketListings({
      limit: LISTINGS_PAGE_SIZE,
      offset: listingsState.nextOffset,
      ...(kinds ? { kinds: [...kinds] } : {}),
      ...(debouncedQuery ? { search: debouncedQuery } : {}),
      ...(creatorFilter ? { sellerId: creatorFilter } : {}),
      ...(appFilter ? { appId: appFilter } : {}),
      ...(mediumFilter !== 'all' ? { mediumKind: mediumFilter } : {}),
      ...(selectedFacets.length ? { facets: selectedFacets } : {}),
      ...(audioFormatFilter ? { audioFormat: audioFormatFilter } : {}),
      ...(mediumFilter === 'all' ? { excludePrimaryThoughts: true } : {}),
      sort: listingSort,
    })
      .then((page) => {
        if (gen !== listingsFetchGenRef.current) return;
        setLoadMoreFailed(false);
        setListingsState((current) => {
          if (current.paramsKey !== listingsParamsKey) return current;
          const items = dedupeListings([...current.items, ...page.items]);
          const next = {
            ...current,
            items,
            nextOffset: page.nextOffset,
            hasMore: page.hasMore,
          };
          writeCatalogCache(catalogCacheKey, {
            items: next.items,
            nextOffset: next.nextOffset,
            hasMore: next.hasMore,
          });
          return next;
        });
      })
      .catch(() => {
        if (gen !== listingsFetchGenRef.current) return;
        // Keep hasMore so Retry can page again; loaded rows stay usable.
        setLoadMoreFailed(true);
      })
      .finally(() => {
        if (gen === listingsFetchGenRef.current) {
          setLoadingMore(false);
        }
      });
  }, [
    listingsReady,
    listingsState.failed,
    listingsState.hasMore,
    listingsState.nextOffset,
    loadingMore,
    shopListingFilter,
    listingSort,
    debouncedQuery,
    creatorFilter,
    appFilter,
    mediumFilter,
    selectedFacets,
    audioFormatFilter,
    listingsParamsKey,
    catalogCacheKey,
    writeCatalogCache,
  ]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: listingsSentinelRef,
    enabled:
      listingsReady &&
      !listingsState.failed &&
      listingsState.hasMore &&
      !loadingMore &&
      !loadMoreFailed &&
      !catalogRefreshing,
    onIntersect: loadMoreListings,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  // Soft-fill creator faces when SSR/page load missed them (same as Drops).
  useEffect(() => {
    const missing = listingsState.items.filter((item) => {
      const id = listingCreatorAccountId(item);
      return (
        id &&
        item.creatorAvatarUrl === undefined &&
        item.creatorDisplayName === undefined
      );
    });
    if (missing.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { fetchCollectionCreatorFaces } = await import(
        '@/features/scarces/collection-creator-face'
      );
      const { createReadOnlyOnSocialClient } = await import(
        '@/lib/create-readonly-onsocial-client'
      );
      const faces = await fetchCollectionCreatorFaces(
        createReadOnlyOnSocialClient(),
        missing.map((item) => listingCreatorAccountId(item))
      );
      if (cancelled) return;
      setListingsState((current) => ({
        ...current,
        items: current.items.map((item) => {
          const face = faces.get(listingCreatorAccountId(item));
          if (!face) return item;
          if (
            item.creatorAvatarUrl !== undefined ||
            item.creatorDisplayName !== undefined
          ) {
            return item;
          }
          return {
            ...item,
            creatorAvatarUrl: face.avatarUrl,
            creatorDisplayName: face.displayName,
          };
        }),
      }));
    })();
    return () => {
      cancelled = true;
    };
  }, [listingsState.items]);

  useEffect(() => {
    let cancelled = false;
    setSalesVisibleCount(RECENT_SALES_PREVIEW);

    const applySales = (rows: MarketSaleItem[]) => {
      if (!cancelled) setSales(rows);
    };
    const applyEmpty = () => {
      if (!cancelled) setSales([]);
    };

    // Seller / app browse hides Recent sales — don't fetch a list we never show.
    if (creatorFilter || appFilter) {
      applyEmpty();
      return () => {
        cancelled = true;
      };
    }

    // First paint: the page seed already includes sales for the open catalog.
    if (retryKey === 0 && seedPromise) {
      void seedPromise.then((data) => {
        if (cancelled) return;
        if (data) {
          applySales(data.sales);
          return;
        }
        fetchMarketSales().then(applySales, applyEmpty);
      }, applyEmpty);
    } else {
      fetchMarketSales().then(applySales, applyEmpty);
    }

    return () => {
      cancelled = true;
    };
  }, [retryKey, seedPromise, creatorFilter, appFilter]);

  useEffect(() => {
    if (!creatorFilter) {
      setCreatorDrops([]);
      setCreatorDropsHasMore(false);
      setCreatorDropOffset(0);
      setCreatorDropsLoadMoreFailed(false);
      setCreatorDropsSettled(true);
      setCreatorFace(null);
      return;
    }
    let cancelled = false;
    setCreatorDropsSettled(false);
    const apply = (drops: ProfileStoreDrop[], fetched: number) => {
      if (cancelled) return;
      setCreatorDrops(drops);
      setCreatorDropOffset(fetched);
      setCreatorDropsHasMore(fetched >= CREATOR_DROPS_PAGE);
      setCreatorDropsSettled(true);
    };
    const fetchClient = () =>
      fetchCollectionsByCreatorPage(creatorFilter, {
        limit: CREATOR_DROPS_PAGE,
      })
        .then((page) =>
          apply(page.views.map(collectionToProfileStoreDrop), page.fetched)
        )
        .catch(() => apply([], 0));

    if (retryKey === 0 && seedPromise && seedQuery.creator === creatorFilter) {
      void seedPromise.then((data) => {
        if (cancelled) return;
        if (data?.drops && data.drops.length > 0) {
          apply(data.drops, data.drops.length);
          return;
        }
        void fetchClient();
      }, fetchClient);
    } else {
      void fetchClient();
    }
    return () => {
      cancelled = true;
    };
  }, [creatorFilter, retryKey, seedPromise, seedQuery.creator]);

  const loadMoreCreatorDrops = useCallback(() => {
    if (
      !creatorFilter ||
      !creatorDropsHasMore ||
      creatorDropsLoadingMore ||
      creatorDropOffset <= 0
    ) {
      return;
    }
    const offset = creatorDropOffset;
    setCreatorDropsLoadingMore(true);
    setCreatorDropsLoadMoreFailed(false);
    void fetchCollectionsByCreatorPage(creatorFilter, {
      limit: CREATOR_DROPS_PAGE,
      offset,
    })
      .then((page) => {
        setCreatorDrops((current) => {
          const seen = new Set(current.map((drop) => drop.collectionId));
          const next = page.views
            .map(collectionToProfileStoreDrop)
            .filter((drop) => !seen.has(drop.collectionId));
          return next.length > 0 ? [...current, ...next] : current;
        });
        setCreatorDropOffset(offset + page.fetched);
        setCreatorDropsHasMore(page.fetched >= CREATOR_DROPS_PAGE);
      })
      .catch(() => {
        setCreatorDropsLoadMoreFailed(true);
      })
      .finally(() => {
        setCreatorDropsLoadingMore(false);
      });
  }, [
    creatorDropOffset,
    creatorDropsHasMore,
    creatorDropsLoadingMore,
    creatorFilter,
  ]);

  useEffect(() => {
    if (!creatorFilter) return;
    let cancelled = false;
    void (async () => {
      const { fetchCollectionCreatorFaces } = await import(
        '@/features/scarces/collection-creator-face'
      );
      const { createReadOnlyOnSocialClient } = await import(
        '@/lib/create-readonly-onsocial-client'
      );
      const faces = await fetchCollectionCreatorFaces(
        createReadOnlyOnSocialClient(),
        [creatorFilter]
      );
      if (cancelled) return;
      const face = faces.get(creatorFilter);
      if (face) {
        setCreatorFace({
          displayName: face.displayName ?? null,
          avatarUrl: face.avatarUrl ?? null,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creatorFilter]);

  // “Yours” loads independently so a slow RPC vault never blocks browse.
  // Keep the last page up while refetching — blanking it puts own listings
  // back in the catalog with Offers / Manage for a frame.
  useEffect(() => {
    let cancelled = false;
    if (!viewerAccountId) {
      setOwnedState({ ...EMPTY_OWNED, loaded: true });
      return;
    }
    const cached = peekOwnedVaultPage(viewerAccountId);
    if (cached) {
      setOwnedState(ownedStateFromPage(viewerAccountId, cached));
    } else {
      setOwnedState({
        ...EMPTY_OWNED,
        accountId: viewerAccountId,
        loaded: false,
      });
    }
    fetchOwnedScarcesPage(viewerAccountId, {
      bypassCache: retryKey > 0,
    }).then(
      (page) => {
        if (cancelled) return;
        setOwnedState(ownedStateFromPage(viewerAccountId, page));
      },
      () => {
        if (!cancelled) {
          setOwnedState((current) =>
            ownedVaultMatchesViewer(current.accountId, viewerAccountId) &&
            current.items.length > 0
              ? { ...current, loaded: true }
              : {
                  ...EMPTY_OWNED,
                  accountId: viewerAccountId,
                  loaded: true,
                }
          );
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [retryKey, viewerAccountId]);

  const loadMoreOwned = useCallback(() => {
    if (
      !viewerAccountId ||
      !ownedVaultMatchesViewer(ownedState.accountId, viewerAccountId) ||
      !ownedState.hasMore ||
      ownedLoadingMore
    ) {
      return;
    }
    setOwnedLoadingMore(true);
    setOwnedLoadMoreFailed(false);
    fetchOwnedScarcesPage(viewerAccountId, {
      fromEnd: ownedState.nextFromEnd,
    })
      .then((page) => {
        setOwnedState((current) =>
          ownedVaultMatchesViewer(current.accountId, viewerAccountId)
            ? {
                ...current,
                items: [...current.items, ...page.items],
                nextFromEnd: page.nextFromEnd,
                hasMore: page.hasMore,
              }
            : current
        );
      })
      .catch(() => {
        setOwnedLoadMoreFailed(true);
      })
      .finally(() => {
        setOwnedLoadingMore(false);
      });
  }, [
    ownedLoadingMore,
    ownedState.accountId,
    ownedState.hasMore,
    ownedState.nextFromEnd,
    viewerAccountId,
  ]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: ownedSentinelRef,
    enabled:
      Boolean(viewerAccountId) &&
      ownedVaultMatchesViewer(ownedState.accountId, viewerAccountId) &&
      ownedState.hasMore &&
      !ownedLoadingMore &&
      !ownedLoadMoreFailed,
    onIntersect: loadMoreOwned,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: creatorDropsSentinelRef,
    enabled:
      Boolean(creatorFilter) &&
      creatorDropsHasMore &&
      !creatorDropsLoadingMore &&
      !creatorDropsLoadMoreFailed &&
      creatorDropsSettled,
    onIntersect: loadMoreCreatorDrops,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  const status: LoadStatus =
    listingsState.paramsKey === null
      ? 'loading'
      : listingsFailed && (sales?.length ?? 0) === 0
        ? 'error'
        : 'ready';
  const listings = listingsState.items;
  // Yours paints the vault first page only — never drip catalog-listed rows
  // in first (that was the couple-then-rest jump).
  const ownedForViewer =
    viewerAccountId &&
    ownedVaultMatchesViewer(ownedState.accountId, viewerAccountId)
      ? ownedState
      : viewerAccountId
        ? { ...EMPTY_OWNED, accountId: viewerAccountId }
        : { ...EMPTY_OWNED, loaded: true };
  const owned = ownedForViewer.items;
  const marketTransferCopies = useScarceTransferCopies({
    items: owned,
    ownerAccountId: viewerAccountId,
    supplied: owned,
    suppliedComplete: ownedForViewer.loaded && !ownedForViewer.hasMore,
  });
  const catalogListedOwned = useMemo(
    () => ownedListedItemsFromViewerListings(listings, viewerAccountId),
    [listings, viewerAccountId]
  );
  const ownedAuthorIds = useMemo(
    () =>
      Array.from(
        new Set(
          owned
            .map((item) => ownedAuthorAccountId(item))
            .filter((id) => id.length > 0)
        )
      ),
    [owned]
  );
  const ownedAuthorProfiles = usePostAuthorProfiles(ownedAuthorIds);
  const salesRows = sales ?? [];
  // Hide own live listings from browse while the vault seat is still loading
  // so they do not flash Manage in the catalog above an empty Yours skeleton.
  const ownedTokenIdSet = useMemo(() => {
    const ids = new Set(owned.map((item) => item.tokenId));
    for (const row of catalogListedOwned) ids.add(row.tokenId);
    return ids;
  }, [owned, catalogListedOwned]);
  // Default All = drops + secondary. Primary thought post-mints live under Thoughts.
  const browseListings = excludeOwnedNativeListings(
    mediumFilter === 'all'
      ? listings.filter((item) => !isPrimaryThoughtListing(item))
      : listings,
    ownedTokenIdSet
  );

  const listedTokenIdsForOffers = useMemo(() => {
    const ids = new Set(offerLiveTokenIds);
    for (const item of listings) {
      const tokenId = item.tokenId?.trim();
      if (tokenId && (item.kind === 'native' || item.kind === 'auction')) {
        ids.add(tokenId);
      }
    }
    return ids;
  }, [listings, offerLiveTokenIds]);
  const manageOffers = offersWithoutLiveListing(
    myOffers,
    listedTokenIdsForOffers
  );

  useEffect(() => {
    if (status !== 'ready') return;
    const tokenIds = [
      ...owned.map((item) => item.tokenId),
      ...listings.map((item) => item.tokenId?.trim() ?? '').filter(Boolean),
    ];
    if (tokenIds.length === 0) return;
    let cancelled = false;
    void fetchOfferSummariesByTokenIds(tokenIds).then((summaries) => {
      if (cancelled || summaries == null) return;
      setOfferByToken(summaries);
    });
    return () => {
      cancelled = true;
    };
  }, [retryKey, offersRevision, status, owned, listings]);

  useEffect(() => {
    if (!viewerAccountId) {
      setMyOffers([]);
      setOfferLiveTokenIds(new Set());
      setOfferLiveReady(false);
      return;
    }
    let cancelled = false;
    setMyOffers([]);
    setOfferLiveTokenIds(new Set());
    setOfferLiveReady(false);
    void (async () => {
      const mine = await fetchMyOpenTokenOffers(viewerAccountId);
      if (cancelled) return;
      if (mine == null) {
        setMyOffers([]);
        setOfferLiveTokenIds(new Set());
        setOfferLiveReady(true);
        return;
      }
      setMyOffers(mine);
      const live = await fetchLiveListingTokenIds(
        mine.map((offer) => offer.tokenId)
      );
      if (cancelled) return;
      setOfferLiveTokenIds(live ?? new Set());
      setOfferLiveReady(true);
      const listed = live ?? new Set<string>();
      const orphans = offersWithoutLiveListing(mine, listed);
      const metaEntries = await Promise.all(
        orphans.map(async (offer) => {
          const meta = await fetchScarceTokenMeta(offer.tokenId);
          if (!meta?.title && !meta?.mediaUrl) return null;
          return [
            offer.tokenId,
            {
              title: meta.title?.trim() || `Scarce · ${offer.tokenId}`,
              mediaUrl: meta.mediaUrl,
            },
          ] as const;
        })
      );
      if (cancelled) return;
      const next = new Map<
        string,
        { title: string; mediaUrl?: string | null }
      >();
      for (const entry of metaEntries) {
        if (entry) next.set(entry[0], entry[1]);
      }
      if (next.size > 0) setOfferTokenMeta(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [retryKey, viewerAccountId, offersRevision]);

  // Server pages arrive filtered + sorted; the client only re-applies
  // the same rules so stale items behave while a params change is in flight.
  // All then sinks ended Settle after live Buy / Bid / Mint.
  const typedListings =
    shopListingFilter === 'auctions'
      ? browseListings.filter((item) => item.kind === 'auction')
      : shopListingFilter === 'fixed'
        ? browseListings.filter((item) => item.kind !== 'auction')
        : browseListings;
  // Server already filters by committed `q` — no draft-local filter (wrong flash).
  const filteredListings = typedListings;
  // Medium / facets / audioFormat are server-filtered via activeListings.
  // Thought primaries are stripped client-side when medium is All (above).
  const discoveryFilteredListings = filteredListings;
  const { live: liveBrowseListings, ended: endedBrowseListings } =
    partitionMarketListingsLiveFirst(discoveryFilteredListings, nowMs);
  const showEndedGroupLabel =
    liveBrowseListings.length > 0 && endedBrowseListings.length > 0;

  const liveBrowseKeys = liveBrowseListings.map((item) =>
    marketListingRowKey(item)
  );
  const endedBrowseKeys = endedBrowseListings.map((item) =>
    marketListingRowKey(item)
  );
  const ownedKeys = useMemo(() => owned.map((item) => item.tokenId), [owned]);
  const liveBrowseListRef = useRef<HTMLDivElement | null>(null);
  const endedBrowseListRef = useRef<HTMLDivElement | null>(null);
  const ownedListRef = useRef<HTMLDivElement | null>(null);
  const liveBrowseWindow = useFeedWindow({
    keys: liveBrowseKeys,
    hostRef: liveBrowseListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  const endedBrowseWindow = useFeedWindow({
    keys: endedBrowseKeys,
    hostRef: endedBrowseListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  const ownedWindow = useFeedWindow({
    keys: ownedKeys,
    hostRef: ownedListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  // Hold last committed needle while typing — no draft-local drop flash.
  const dropSearchNeedle = debouncedQuery.trim().toLowerCase();
  const shopDrops = !creatorFilter
    ? []
    : filterDropsNotListed(
        creatorDrops,
        listedCollectionIdSet(browseListings)
      ).filter(
        (drop) =>
          marketCreatorDropMatchesQuery(drop, dropSearchNeedle) &&
          marketCreatorDropMatchesMedium(drop, mediumFilter)
      );
  const creatorShopShell = marketCreatorCatalogShell({
    hasDrops: shopDrops.length > 0,
    hasListings: discoveryFilteredListings.length > 0,
    ssrMiss: Boolean(creatorFilter),
    clientSettled: creatorDropsSettled && listingsReady,
  });

  const clientDiscoveryFilterActive =
    searching ||
    shopListingFilter !== 'all' ||
    mediumFilter !== 'all' ||
    (facetMedium != null &&
      (selectedFacets.length > 0 || Boolean(audioFormatFilter)));

  const hasLiveAuctionClocks =
    discoveryFilteredListings.some(
      (item) =>
        item.kind === 'auction' &&
        item.expiresAtNs != null &&
        compareHasuraInt(item.expiresAtNs, 0) > 0
    ) ||
    owned.some(
      (item) =>
        item.listingKind === 'auction' &&
        item.expiresAtNs != null &&
        compareHasuraInt(item.expiresAtNs, 0) > 0
    );

  useEffect(() => {
    if (!hasLiveAuctionClocks || status !== 'ready') return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [hasLiveAuctionClocks, status]);

  const handleBuy = useCallback(
    (item: MarketListingItem) => {
      const isOwn =
        Boolean(viewerAccountId) &&
        accountIdsEqual(viewerAccountId!, item.creatorId);
      const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
      const auctionEnded =
        item.kind === 'auction' && endsAtMs != null && endsAtMs <= Date.now();
      const alreadyOwns = viewerOwnsRelatedEdition(item, owned);
      const listingCollectionId =
        item.collectionId?.trim() ||
        (item.tokenId ? collectionIdFromTokenId(item.tokenId) : null) ||
        undefined;
      const viewerOfferNear = item.tokenId
        ? myOffers.find((offer) => offer.tokenId === item.tokenId)?.amountNear
        : undefined;
      // Own live listings aren't buyable; ended own auctions open settle.
      if (isOwn && !auctionEnded) {
        return;
      }
      if (item.kind === 'auction') {
        const tokenId = item.tokenId?.trim();
        if (!tokenId) return;
        setBidListing({
          tokenId,
          title: item.title,
          ...(item.description ? { description: item.description } : {}),
          mediaUrl: item.mediaUrl,
          sellerId: item.creatorId,
          priceNear: item.priceNear,
          ...(item.mediumKind ? { mediumKind: item.mediumKind } : {}),
          ...(item.artistId?.trim() ? { artistId: item.artistId.trim() } : {}),
          ...(item.sourcePostPath
            ? { sourcePostPath: item.sourcePostPath }
            : {}),
          ...(item.postHref ? { postHref: item.postHref } : {}),
          ...(item.playable ? { playable: item.playable } : {}),
          ...(item.playables?.length ? { playables: item.playables } : {}),
          ...(indexerTimestampMs(item.blockTimestamp) > 0
            ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
            : {}),
        });
        return;
      }
      if (isOwn) return;
      if (item.kind === 'native' && item.tokenId) {
        setBuyListing({
          tokenId: item.tokenId,
          status: 'listed',
          priceNear: item.priceNear,
          ...(item.usdE6?.trim() ? { usdE6: item.usdE6.trim() } : {}),
          title: item.title,
          ...(item.description ? { description: item.description } : {}),
          mediaUrl: item.mediaUrl,
          creatorId: item.creatorId,
          ...(item.mediumKind ? { mediumKind: item.mediumKind } : {}),
          ...(listingCollectionId ? { collectionId: listingCollectionId } : {}),
          ...(item.artistId?.trim() ? { artistId: item.artistId.trim() } : {}),
          ...(item.cardBg ? { cardBg: item.cardBg } : {}),
          ...(item.sourcePostPath
            ? { sourcePostPath: item.sourcePostPath }
            : {}),
          ...(item.postHref ? { postHref: item.postHref } : {}),
          ...(item.playable ? { playable: item.playable } : {}),
          ...(item.playables?.length ? { playables: item.playables } : {}),
          ...(indexerTimestampMs(item.blockTimestamp) > 0
            ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
            : {}),
          alreadyOwnsEdition: alreadyOwns,
          ...(viewerOfferNear ? { viewerOfferNear } : {}),
        });
        return;
      }
      if (!item.listingId) return;
      setBuyListing({
        listingId: item.listingId,
        status: 'lazy_listing',
        priceNear: item.priceNear,
        ...(item.usdE6?.trim() ? { usdE6: item.usdE6.trim() } : {}),
        title: item.title,
        ...(item.description ? { description: item.description } : {}),
        mediaUrl: item.mediaUrl,
        creatorId: item.creatorId,
        ...(item.mediumKind ? { mediumKind: item.mediumKind } : {}),
        ...(listingCollectionId ? { collectionId: listingCollectionId } : {}),
        ...(item.artistId?.trim() ? { artistId: item.artistId.trim() } : {}),
        ...(item.cardBg ? { cardBg: item.cardBg } : {}),
        copies: item.copies,
        remaining: item.remaining,
        ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
        ...(item.postHref ? { postHref: item.postHref } : {}),
        ...(item.playable ? { playable: item.playable } : {}),
        ...(item.playables?.length ? { playables: item.playables } : {}),
        ...(indexerTimestampMs(item.blockTimestamp) > 0
          ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
          : {}),
        alreadyOwnsEdition: alreadyOwns,
        ...(viewerOfferNear ? { viewerOfferNear } : {}),
      });
    },
    [myOffers, owned, viewerAccountId]
  );

  const handleMintDrop = useCallback(
    (drop: ProfileStoreDrop) => {
      if (!creatorFilter) return;
      const alreadyOwns = owned.some((row) => {
        const ownedCollection =
          row.collectionId?.trim() ||
          collectionIdFromTokenId(row.tokenId) ||
          '';
        return ownedCollection === drop.collectionId;
      });
      setBuyListing({
        status: 'drop',
        collectionId: drop.collectionId,
        priceNear: drop.priceNear ?? '0',
        title: drop.title,
        mediaUrl: drop.mediaUrl,
        creatorId: creatorFilter,
        ...(drop.mediumKind ? { mediumKind: drop.mediumKind } : {}),
        ...(drop.totalSupply > 0 ? { copies: drop.totalSupply } : {}),
        ...(drop.remaining >= 0 ? { remaining: drop.remaining } : {}),
        alreadyOwnsEdition: alreadyOwns,
      });
    },
    [creatorFilter, owned]
  );

  const handlePurchased = useCallback(
    (detail?: { tokenId?: string }) => {
      setBuyListing(null);
      if (viewerAccountId) {
        refreshOwnedHoldings(viewerAccountId, {
          arrivedTokenIds: detail?.tokenId ? [detail.tokenId] : undefined,
        });
      }
      setRetryKey((value) => value + 1);
    },
    [viewerAccountId]
  );

  const handleBid = useCallback(
    (detail?: ScarceBidSuccessDetail) => {
      const listing = bidListing;
      setBidListing(null);
      if (
        detail?.settled &&
        detail.tokenId &&
        viewerAccountId &&
        listing?.tokenId === detail.tokenId
      ) {
        setListingsState((current) => ({
          ...current,
          items: current.items.filter((row) => row.tokenId !== detail.tokenId),
        }));
        setOwnedState((current) => {
          if (!ownedVaultMatchesViewer(current.accountId, viewerAccountId)) {
            return current;
          }
          const alreadyOwned = current.items.some(
            (row) => row.tokenId === detail.tokenId
          );
          if (alreadyOwned) return current;
          return {
            ...current,
            items: [
              {
                tokenId: detail.tokenId!,
                title: listing.title?.trim() || 'Scarce',
                mediaUrl: listing.mediaUrl,
                ownerId: viewerAccountId,
                listingKind: null,
                listedPriceNear: null,
              },
              ...current.items,
            ],
          };
        });
      }
      setRetryKey((value) => value + 1);
    },
    [bidListing, viewerAccountId]
  );

  const handleOffered = useCallback((detail?: ScarceOfferSuccessDetail) => {
    setOfferListing(null);
    setOffersRevision((value) => value + 1);
    if (!detail?.tokenId) return;
    setBuyListing((current) => {
      if (!current || current.tokenId !== detail.tokenId) return current;
      if (detail.canceled) {
        return { ...current, viewerOfferNear: null };
      }
      const amount = detail.amountNear?.trim();
      if (!amount) return current;
      return { ...current, viewerOfferNear: amount };
    });
  }, []);

  const handleListed = useCallback(() => {
    setSellItem(null);
    if (viewerAccountId) refreshOwnedHoldings(viewerAccountId);
    setRetryKey((value) => value + 1);
  }, [viewerAccountId]);

  const handleTransferred = useCallback(
    (detail: {
      tokenId: string;
      sent?: ReadonlyArray<{ tokenId: string }>;
    }) => {
      const tokenIds = sentTransferTokenIds(detail);
      if (viewerAccountId) {
        refreshOwnedHoldings(viewerAccountId, { goneTokenIds: tokenIds });
        setOwnedState((current) =>
          ownedVaultMatchesViewer(current.accountId, viewerAccountId)
            ? {
                ...current,
                items: current.items.filter(
                  (row) => !tokenIds.includes(row.tokenId)
                ),
              }
            : current
        );
      }
      setTransferItem(null);
      setRetryKey((value) => value + 1);
    },
    [viewerAccountId]
  );

  const handleCancel = useCallback(
    async (item: MarketListingItem) => {
      const rowKey = marketListingRowKey(item);
      if (cancelRowKey) return;
      setCancelRowKey(rowKey);
      try {
        const { accountId, wallet } = await getSigningWallet();
        const client = createAppScarcesWalletClient(accountId, wallet);
        const response =
          item.kind === 'auction' && item.tokenId
            ? await client.scarces.auctions.cancel(item.tokenId)
            : item.kind === 'native' && item.tokenId
              ? await client.scarces.market.delist(item.tokenId)
              : item.listingId
                ? await client.scarces.lazy.cancel(item.listingId)
                : null;
        if (!response) return;

        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: txToastConfirming.cancelingScarceListing,
          successMessage: txToastSuccess.scarceListingCanceled,
          failureMessage: txToastError.cancelScarceListingFailed,
        });
        if (!confirmed) return;

        forgetMarketListing({
          tokenId: item.tokenId,
          listingId: item.listingId,
        });
        if (viewerAccountId) refreshOwnedHoldings(viewerAccountId);
        setListingsState((current) => ({
          ...current,
          items: current.items.filter(
            (row) => marketListingRowKey(row) !== rowKey
          ),
        }));
        setOwnedState((current) => ({
          ...current,
          items: ownedVaultMatchesViewer(current.accountId, viewerAccountId)
            ? current.items.map((row) =>
                item.tokenId && row.tokenId === item.tokenId
                  ? {
                      ...row,
                      listingKind: null,
                      listedPriceNear: null,
                      listedUsdE6: null,
                    }
                  : row
              )
            : current.items,
        }));

        invalidateLiveListingsCache(item.creatorId);
        refreshOwnedHoldings(item.creatorId);
        const coords = sourcePostCoords(item.sourcePostPath);
        if (coords && item.kind === 'lazy') {
          setScarceEmbedOverride(postScarceKey(coords.author, coords.postId), {
            status: 'none',
            events: [],
          });
        }
      } catch (cause) {
        if (isWalletUserCancellation(cause)) return;
        setTxResult({
          type: 'error',
          msg:
            cause instanceof Error
              ? cause.message
              : txToastError.cancelScarceListingFailed,
        });
      } finally {
        setCancelRowKey(null);
      }
    },
    [
      cancelRowKey,
      getSigningWallet,
      setTxResult,
      trackTransaction,
      viewerAccountId,
    ]
  );

  const handleSettleOwned = useCallback(
    async (item: OwnedScarceItem) => {
      if (settleTokenId) return;
      const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
      if (
        item.listingKind !== 'auction' ||
        (item.bidCount ?? 0) <= 0 ||
        endsAtMs == null ||
        endsAtMs > Date.now()
      ) {
        setTxResult({
          type: 'error',
          msg: 'This auction isn’t ready to complete yet.',
        });
        return;
      }
      setSettleTokenId(item.tokenId);
      try {
        const { accountId, wallet } = await getSigningWallet();
        const action: ListingActionItem = {
          id: `complete_sale:${item.tokenId}`,
          kind: 'complete_sale',
          title: item.title,
          tokenId: item.tokenId,
          sellerId: item.ownerId,
          priceNear: item.listedPriceNear ?? null,
          bidCount: item.bidCount ?? 0,
          expiresAtNs: item.expiresAtNs ?? null,
          ended: true,
        };
        const confirmed = await executeListingAction({
          item: action,
          accountId,
          wallet,
          trackTransaction,
        });
        if (!confirmed) return;
        setOwnedState((current) => ({
          ...current,
          items: ownedVaultMatchesViewer(current.accountId, viewerAccountId)
            ? current.items.map((row) =>
                row.tokenId === item.tokenId
                  ? {
                      ...row,
                      listingKind: null,
                      listedPriceNear: null,
                      listedUsdE6: null,
                      bidCount: undefined,
                      expiresAtNs: undefined,
                    }
                  : row
              )
            : current.items,
        }));
        setRetryKey((value) => value + 1);
      } catch (cause) {
        if (isWalletUserCancellation(cause)) return;
        setTxResult({
          type: 'error',
          msg:
            cause instanceof Error
              ? cause.message
              : txToastError.settleScarceAuctionFailed,
        });
      } finally {
        setSettleTokenId(null);
      }
    },
    [
      getSigningWallet,
      setTxResult,
      settleTokenId,
      trackTransaction,
      viewerAccountId,
    ]
  );

  const showEmptyBrowse =
    status === 'ready' &&
    listingsReady &&
    !listingsFailed &&
    !searching &&
    !walletLoading &&
    !catalogRefreshing &&
    !loadingMore &&
    !creatorFilter &&
    !appFilter &&
    listingFilter === 'all' &&
    mediumFilter === 'all' &&
    browseListings.length === 0 &&
    owned.length === 0 &&
    ownedForViewer.loaded;
  const searchDraftSettled =
    !searching || listingQuery.trim() === debouncedQuery;
  const searchFetchPending =
    searching &&
    searchDraftSettled &&
    (!listingsReady || catalogRefreshing || loadingMore);
  const searchListEmpty =
    discoveryFilteredListings.length === 0 && shopDrops.length === 0;
  // Looking only after debounce while fetch is in flight on an empty seat.
  const showLookingSearch =
    searching &&
    searchDraftSettled &&
    searchFetchPending &&
    searchListEmpty &&
    !listingsFailed;
  const showEmptySearch =
    status === 'ready' &&
    searching &&
    searchListEmpty &&
    !listingsFailed &&
    !showLookingSearch &&
    (searchDraftSettled
      ? listingsReady &&
        !catalogRefreshing &&
        !loadingMore &&
        !listingsState.hasMore
      : true);
  const clearSearch = useCallback(() => {
    handleListingQueryChange('');
  }, [handleListingQueryChange]);
  const listingsLoadErrorMessage =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching
        ? emptyCopy.couldntSearch
        : "Couldn't load listings.";
  const showEmptyFilter =
    status === 'ready' &&
    listingsReady &&
    !listingsFailed &&
    !showEmptyBrowse &&
    clientDiscoveryFilterActive &&
    !searching &&
    discoveryFilteredListings.length === 0 &&
    shopDrops.length === 0 &&
    !listingsState.hasMore &&
    !loadingMore;
  const facetOrFormatActive =
    facetMedium != null &&
    (selectedFacets.length > 0 || Boolean(audioFormatFilter));
  const visibleSales = salesRows.slice(0, salesVisibleCount);
  const hasMoreSales = salesRows.length > visibleSales.length;
  const salePartyIds = useMemo(() => {
    const ids: string[] = [];
    for (const sale of visibleSales) {
      const id = salePartyAccountId(sale);
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  }, [visibleSales]);
  const saleProfiles = usePostAuthorProfiles(salePartyIds);
  const saleFacesReady = arePostAuthorProfilesResolved(salePartyIds);
  const salesSettled = sales !== null;
  const ownedSettled =
    !walletLoading && (!viewerAccountId || ownedForViewer.loaded);
  const browseColdPending = marketBrowseColdPending({
    listingsReady,
    salesSettled,
    ownedSettled,
  });
  // Rows already on screen stay painted — never flip back to a full-page
  // skeleton when params/refresh briefly unset `listingsReady`.
  const hasPaintedRows = listings.length > 0;
  // Cold empty only: hold one skeleton until browse + Yours + sales settle.
  // Once any listing row exists, keep it and reserve section seats below.
  const shouldShowListSkeleton = creatorFilter
    ? creatorShopShell === 'skeleton'
    : listingsState.items.length === 0 &&
      !listingsFailed &&
      !searching &&
      (status === 'loading' ||
        !listingsReady ||
        catalogRefreshing ||
        browseColdPending);
  const loadingPresentation = loadingMore
    ? resolveAppLoadingPresentation('appending', { hasPaintedRows })
    : shouldShowListSkeleton
      ? resolveAppLoadingPresentation('cold', { hasPaintedRows })
      : catalogRefreshing
        ? resolveAppLoadingPresentation('refreshing', { hasPaintedRows })
        : null;
  const showListSkeleton = loadingPresentation === 'skeleton';
  const showCatalogRefreshing = loadingPresentation === 'preserve';
  const showAppendPending = loadingPresentation === 'append-pending';
  const errorPresentation = listingsError
    ? resolveAppLoadingPresentation('error', { hasPaintedRows })
    : null;
  // Soft-nav with painted browse: reserve Yours / sales seats so they cannot
  // shove the list after the cold skeleton already left.
  const showOwnedLoadingSeat =
    Boolean(viewerAccountId) &&
    !ownedForViewer.loaded &&
    owned.length === 0 &&
    !searching &&
    !creatorFilter &&
    !appFilter &&
    !showListSkeleton;
  const showOwnedSection =
    Boolean(viewerAccountId) &&
    owned.length > 0 &&
    !searching &&
    !creatorFilter &&
    !appFilter;
  const showMyOffersSection =
    Boolean(viewerAccountId) &&
    listingsReady &&
    offerLiveReady &&
    manageOffers.length > 0 &&
    !searching &&
    !creatorFilter &&
    !appFilter;
  const showSalesSection =
    salesRows.length > 0 && !searching && !creatorFilter && !appFilter;
  const reserveSalesSeat =
    !showListSkeleton &&
    !showSalesSection &&
    !searching &&
    !creatorFilter &&
    !appFilter &&
    !salesSettled;
  const showNoActiveListingsHint =
    status === 'ready' &&
    listingsReady &&
    !listingsFailed &&
    !searching &&
    listingFilter === 'all' &&
    mediumFilter === 'all' &&
    browseListings.length === 0 &&
    salesRows.length > 0 &&
    !showEmptyBrowse;
  const reserveNoActiveListingsHint =
    !showNoActiveListingsHint &&
    !searching &&
    !creatorFilter &&
    !appFilter &&
    listingFilter === 'all' &&
    mediumFilter === 'all' &&
    browseListings.length === 0 &&
    !showEmptyBrowse &&
    !listingsFailed &&
    (showOwnedSection || showSalesSection) &&
    (!listingsReady || sales === null);
  const creatorEmpty =
    Boolean(creatorFilter) &&
    creatorShopShell === 'empty' &&
    !listingsFailed &&
    !searching &&
    !clientDiscoveryFilterActive;
  const appEmpty =
    Boolean(appFilter) &&
    status === 'ready' &&
    listingsReady &&
    !listingsFailed &&
    discoveryFilteredListings.length === 0;
  // Appear XOR list body — empty flex appear must not sit beside windowed lists.
  const showMarketListBody =
    discoveryFilteredListings.length > 0 ||
    showOwnedSection ||
    showOwnedLoadingSeat ||
    showMyOffersSection ||
    showSalesSection ||
    reserveSalesSeat ||
    loadMoreFailed ||
    (clientDiscoveryFilterActive && listingsState.hasMore && !showEmptyFilter);

  const placeMemoryKey = `market:${catalogCacheKey}`;
  const renderBrowseListingRow = (item: MarketListingItem) => {
    const rowKey = marketListingRowKey(item);
    const offerSummary = item.tokenId
      ? offerByToken.get(item.tokenId)
      : undefined;
    return (
      <MarketListingRow
        key={rowKey}
        item={item}
        nowMs={nowMs}
        highestOfferNear={offerSummary?.highestAmountNear ?? null}
        alreadyOwnsEdition={viewerOwnsRelatedEdition(item, owned)}
        placeMemoryKey={placeMemoryKey}
        isOwnListing={(() => {
          if (
            !viewerAccountId ||
            !accountIdsEqual(viewerAccountId, item.creatorId)
          ) {
            return false;
          }
          // Own ended auctions keep Bid/Settle; live own rows are Listed.
          if (item.kind !== 'auction') return true;
          const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
          return endsAtMs == null || endsAtMs > Date.now();
        })()}
        cancelPending={cancelRowKey === rowKey}
        onBuy={handleBuy}
        onCancel={(row) => {
          void handleCancel(row);
        }}
      />
    );
  };

  const titleForToken = useCallback(
    (tokenId: string): { title: string; mediaUrl?: string | null } => {
      const ownedHit = owned.find((row) => row.tokenId === tokenId);
      if (ownedHit) {
        return { title: ownedHit.title, mediaUrl: ownedHit.mediaUrl };
      }
      const listingHit = listings.find((row) => row.tokenId === tokenId);
      if (listingHit) {
        return { title: listingHit.title, mediaUrl: listingHit.mediaUrl };
      }
      const meta = offerTokenMeta.get(tokenId);
      if (meta) return meta;
      return { title: `Scarce · ${tokenId}` };
    },
    [listings, offerTokenMeta, owned]
  );

  const handleManageOffer = useCallback(
    async (offer: MyOpenTokenOffer) => {
      const meta = titleForToken(offer.tokenId);
      const listing = listings.find((row) => row.tokenId === offer.tokenId);
      const ownerId =
        listing?.creatorId?.trim() ||
        (await fetchTokenOwnerId(offer.tokenId)) ||
        '';
      if (!ownerId) return;
      setOfferListing({
        tokenId: offer.tokenId,
        title: meta.title,
        mediaUrl: meta.mediaUrl,
        ownerId,
        ...(listing?.mediumKind ? { mediumKind: listing.mediumKind } : {}),
        existingAmountNear: offer.amountNear,
        ...(listing?.priceNear ? { askNear: listing.priceNear } : {}),
      });
    },
    [listings, titleForToken]
  );

  const marketLeaveHref = shopMode ? marketCreatorBackHref() : APP_HOME_PATH;
  const onDockBack = useCatalogDockBack(marketLeaveHref);
  const loadMoreSales = useCallback(() => {
    setSalesVisibleCount((count) =>
      Math.min(count + RECENT_SALES_PREVIEW, salesRows.length)
    );
  }, [salesRows.length]);
  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: salesSentinelRef,
    enabled: showSalesSection && hasMoreSales,
    onIntersect: loadMoreSales,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  return (
    <OsAppScreen
      title={
        shopMode
          ? marketCreatorScreenTitle({
              displayName: creatorFace?.displayName,
              creatorId: creatorFilter,
            })
          : 'Market'
      }
      compactChrome
      scrollTuck="search"
      scrollTuckPinned={sortMenuOpen}
      dockBack
      leading={null}
      onDockBack={onDockBack}
      backFallbackHref={marketLeaveHref}
      glassChrome
      scrollRootRef={scrollRootRef}
      heading={
        <MarketSearchHeading
          listingQuery={listingQuery}
          onListingQueryChange={handleListingQueryChange}
          onFocus={onListingSearchFocus}
          onBlur={onListingSearchBlur}
          searchPlaceholder={
            shopMode ? marketCreatorSearchPlaceholder() : 'Search listings'
          }
          searchAriaLabel={
            shopMode
              ? marketCreatorSearchPlaceholder()
              : 'Search Market listings'
          }
        />
      }
      toolbar={
        shopMode && creatorEmpty ? undefined : (
          <MarketListingToolbar
            inert={showListSkeleton}
            ready={!showListSkeleton}
            listingFilter={shopListingFilter}
            listingSort={listingSort}
            medium={mediumFilter}
            audioFormat={audioFormatFilter}
            selectedFacets={selectedFacets}
            facetMedium={facetMedium}
            hideListingTypes={shopMode}
            onListingFilterChange={setFilter}
            onSortChange={setSort}
            onMediumChange={setMediumFilter}
            onAudioFormatChange={(format) =>
              replaceDiscoveryParams({ audioFormat: format })
            }
            onFacetsChange={(facets) => replaceDiscoveryParams({ facets })}
            onClear={() => setMediumFilter('all')}
            onMenuOpenChange={setSortMenuOpen}
          />
        )
      }
    >
      <div
        className={MARKET_INDEX_PAGE_CLASS}
        data-market-panel
        data-market-creator-shop={creatorFilter ? '' : undefined}
      >
        {creatorFilter ? (
          <>
            <MarketCreatorShop
              creatorId={creatorFilter}
              displayName={creatorFace?.displayName}
              avatarUrl={creatorFace?.avatarUrl}
              drops={shopDrops}
              listingCount={discoveryFilteredListings.length}
              showDropLabel={
                shopDrops.length > 0 && discoveryFilteredListings.length > 0
              }
              onMintDrop={handleMintDrop}
              onClear={clearNarrowFilter}
            />
            {creatorDropsLoadingMore ? (
              <div className="list-append-pending">
                <PulsingDots size="sm" label="Loading more" />
              </div>
            ) : null}
            {creatorDropsLoadMoreFailed ? (
              <OsChromeListAlert
                message="Couldn’t load more."
                retryLabel="Retry"
                onRetry={loadMoreCreatorDrops}
              />
            ) : null}
            {creatorDropsHasMore && !creatorDropsLoadMoreFailed ? (
              <div
                ref={creatorDropsSentinelRef}
                className="standing-panel-sentinel"
                aria-hidden
              />
            ) : null}
          </>
        ) : null}

        {appFilter ? (
          <div className="market-creator-filter">
            <Link
              href={appPath(appFilter)}
              scroll={false}
              className="market-creator-filter-handle"
            >
              <StarMovingFillIcon
                className="market-creator-filter-icon"
                aria-hidden
              />
              {appFilter}
            </Link>
            <button
              type="button"
              className="market-creator-filter-clear"
              onClick={clearNarrowFilter}
              aria-label="Clear hub filter"
            >
              <MultiplyIcon aria-hidden />
            </button>
          </div>
        ) : null}

        {showListSkeleton ? (
          <div
            className="market-section"
            aria-busy="true"
            aria-live="polite"
            data-market-creator-skeleton={shopMode ? '' : undefined}
          >
            <p className="sr-only">
              {shopMode ? 'Loading shop…' : 'Loading listings…'}
            </p>
            <MarketListSkeleton rows={shopMode ? 3 : 5} />
          </div>
        ) : null}
        {listingsError && errorPresentation === 'overlay' ? (
          <OsChromeListAlert
            message={listingsError}
            retryLabel="Retry"
            onRetry={() => setRetryKey((value) => value + 1)}
          />
        ) : null}
        {listingsFailed ? (
          <ListLoadError
            message={listingsLoadErrorMessage}
            retryLabel="Retry"
            onRetry={() => setRetryKey((value) => value + 1)}
          />
        ) : null}

        {!showListSkeleton ? (
          showMarketListBody ? (
            <>
              {showNoActiveListingsHint || reserveNoActiveListingsHint ? (
                <CatalogStatusLine reserved={reserveNoActiveListingsHint}>
                  {showNoActiveListingsHint
                    ? emptyCopy.noActiveListingsSalesBelow
                    : null}
                </CatalogStatusLine>
              ) : null}

              {showLookingSearch ? (
                <CatalogStatusLine>
                  {emptyCopy.lookingForMatches}
                </CatalogStatusLine>
              ) : showEmptySearch ? (
                <>
                  <CatalogStatusLine>{emptyCopy.noMatches}</CatalogStatusLine>
                  <div className="standing-panel-empty-actions">
                    <OsEmptyAction onClick={clearSearch}>
                      Clear search
                    </OsEmptyAction>
                  </div>
                </>
              ) : null}

              {clientDiscoveryFilterActive &&
              !searching &&
              listingsState.hasMore &&
              discoveryFilteredListings.length === 0 &&
              !showEmptyFilter ? (
                <CatalogStatusLine>
                  {emptyCopy.lookingForMatches}
                </CatalogStatusLine>
              ) : null}

              <section
                id="market-listing-results"
                role={shopMode ? undefined : 'tabpanel'}
                aria-labelledby={
                  shopMode
                    ? undefined
                    : `market-listing-tab-${shopListingFilter}`
                }
                className={`market-section${
                  showCatalogRefreshing ? ' drops-catalog--refreshing' : ''
                }`}
                hidden={discoveryFilteredListings.length === 0}
                aria-busy={showCatalogRefreshing || undefined}
              >
                <h2
                  id="market-new"
                  className={
                    creatorFilter && shopDrops.length > 0
                      ? 'collection-section-label'
                      : 'sr-only'
                  }
                >
                  {creatorFilter && shopDrops.length > 0
                    ? 'For sale'
                    : listingFilter === 'auctions'
                      ? 'Auctions'
                      : listingFilter === 'fixed'
                        ? 'Fixed price'
                        : 'Listings'}
                </h2>
                {discoveryFilteredListings.length > 0 ? (
                  <>
                    {liveBrowseListings.length > 0 ? (
                      <div
                        ref={liveBrowseListRef}
                        className="market-listing-list"
                        role="list"
                        data-market-listing-group="live"
                      >
                        {liveBrowseWindow.windowed &&
                        liveBrowseWindow.topSpacer > 0 ? (
                          <div
                            style={{ height: liveBrowseWindow.topSpacer }}
                            aria-hidden="true"
                            data-feed-window-spacer="top"
                          />
                        ) : null}
                        {liveBrowseListings
                          .slice(liveBrowseWindow.start, liveBrowseWindow.end)
                          .map((item) => {
                            const key = marketListingRowKey(item);
                            return (
                              <div
                                key={key}
                                ref={liveBrowseWindow.registerRow(key)}
                                data-catalog-key={key}
                              >
                                {renderBrowseListingRow(item)}
                              </div>
                            );
                          })}
                        {liveBrowseWindow.windowed &&
                        liveBrowseWindow.bottomSpacer > 0 ? (
                          <div
                            style={{ height: liveBrowseWindow.bottomSpacer }}
                            aria-hidden="true"
                            data-feed-window-spacer="bottom"
                          />
                        ) : null}
                      </div>
                    ) : null}
                    {endedBrowseListings.length > 0 ? (
                      <>
                        {showEndedGroupLabel ? (
                          <p
                            className="collection-section-label"
                            data-market-ended-label
                          >
                            Ended
                          </p>
                        ) : null}
                        <div
                          ref={endedBrowseListRef}
                          className="market-listing-list"
                          role="list"
                          data-market-listing-group="ended"
                        >
                          {endedBrowseWindow.windowed &&
                          endedBrowseWindow.topSpacer > 0 ? (
                            <div
                              style={{ height: endedBrowseWindow.topSpacer }}
                              aria-hidden="true"
                              data-feed-window-spacer="top"
                            />
                          ) : null}
                          {endedBrowseListings
                            .slice(
                              endedBrowseWindow.start,
                              endedBrowseWindow.end
                            )
                            .map((item) => {
                              const key = marketListingRowKey(item);
                              return (
                                <div
                                  key={key}
                                  ref={endedBrowseWindow.registerRow(key)}
                                  data-catalog-key={key}
                                >
                                  {renderBrowseListingRow(item)}
                                </div>
                              );
                            })}
                          {endedBrowseWindow.windowed &&
                          endedBrowseWindow.bottomSpacer > 0 ? (
                            <div
                              style={{ height: endedBrowseWindow.bottomSpacer }}
                              aria-hidden="true"
                              data-feed-window-spacer="bottom"
                            />
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
              </section>

              {loadMoreFailed ? (
                <OsChromeListAlert
                  message="Couldn’t load more."
                  retryLabel="Retry"
                  onRetry={loadMoreListings}
                />
              ) : null}

              {(discoveryFilteredListings.length > 0 ||
                (clientDiscoveryFilterActive && listingsState.hasMore)) &&
              listingsState.hasMore &&
              !loadMoreFailed &&
              !showCatalogRefreshing ? (
                <>
                  {showAppendPending ? (
                    <div className="list-append-pending">
                      <PulsingDots size="sm" label="Loading more" />
                    </div>
                  ) : null}
                  <div
                    ref={listingsSentinelRef}
                    className="market-listing-sentinel"
                    aria-hidden
                  />
                </>
              ) : null}

              {showOwnedSection || showOwnedLoadingSeat ? (
                <section
                  className="market-section"
                  aria-labelledby="market-yours"
                  aria-busy={showOwnedLoadingSeat ? true : undefined}
                >
                  <div className="market-section-title-row">
                    <h2 id="market-yours" className="market-section-title">
                      Yours
                    </h2>
                    {viewerAccountId ? (
                      <OsRowAction
                        href={portfolioCollectiblesPath(viewerAccountId)}
                      >
                        Open Collectibles
                      </OsRowAction>
                    ) : null}
                  </div>
                  {showOwnedLoadingSeat ? (
                    <MarketListSkeleton rows={2} />
                  ) : (
                    <div
                      ref={ownedListRef}
                      className="market-listing-list"
                      role="list"
                    >
                      {ownedWindow.windowed && ownedWindow.topSpacer > 0 ? (
                        <div
                          style={{ height: ownedWindow.topSpacer }}
                          aria-hidden="true"
                          data-feed-window-spacer="top"
                        />
                      ) : null}
                      {owned
                        .slice(ownedWindow.start, ownedWindow.end)
                        .map((item) => {
                          const offerSummary = offerByToken.get(item.tokenId);
                          const authorId = ownedAuthorAccountId(item);
                          const author = authorId
                            ? ownedAuthorProfiles[authorId]
                            : undefined;
                          return (
                            <div
                              key={item.tokenId}
                              ref={ownedWindow.registerRow(item.tokenId)}
                              data-catalog-key={item.tokenId}
                            >
                              <MarketOwnedRow
                                item={item}
                                nowMs={nowMs}
                                authorDisplayName={author?.displayName}
                                authorAvatarUrl={author?.avatarUrl}
                                highestOfferNear={
                                  offerSummary?.highestAmountNear ?? null
                                }
                                offerCount={offerSummary?.offerCount ?? 0}
                                settlePending={settleTokenId === item.tokenId}
                                onSell={setSellItem}
                                onTransfer={setTransferItem}
                                onChanged={handleListed}
                                onOffers={setOffersItem}
                                onSettle={(row) => {
                                  void handleSettleOwned(row);
                                }}
                              />
                            </div>
                          );
                        })}
                      {ownedWindow.windowed && ownedWindow.bottomSpacer > 0 ? (
                        <div
                          style={{ height: ownedWindow.bottomSpacer }}
                          aria-hidden="true"
                          data-feed-window-spacer="bottom"
                        />
                      ) : null}
                    </div>
                  )}
                  {ownedLoadingMore ? (
                    <div className="list-append-pending">
                      <PulsingDots size="sm" label="Loading more" />
                    </div>
                  ) : null}
                  {ownedLoadMoreFailed ? (
                    <OsChromeListAlert
                      message="Couldn’t load more."
                      retryLabel="Retry"
                      onRetry={loadMoreOwned}
                    />
                  ) : null}
                  {ownedForViewer.hasMore && !ownedLoadMoreFailed ? (
                    <div
                      ref={ownedSentinelRef}
                      className="standing-panel-sentinel"
                      aria-hidden
                    />
                  ) : null}
                </section>
              ) : null}

              {showMyOffersSection ? (
                <section
                  className="market-section"
                  aria-labelledby="market-my-offers"
                >
                  <h2 id="market-my-offers" className="market-section-title">
                    Your offers
                  </h2>
                  <div className="market-listing-list" role="list">
                    {manageOffers.map((offer) => {
                      const meta = titleForToken(offer.tokenId);
                      return (
                        <MarketOfferRow
                          key={`my-offer:${offer.tokenId}`}
                          tokenId={offer.tokenId}
                          title={meta.title}
                          mediaUrl={meta.mediaUrl}
                          amountNear={offer.amountNear}
                          createdAtNs={offer.createdAtNs}
                          expiresAtNs={offer.expiresAtNs}
                          nowMs={nowMs}
                          onManage={() => {
                            void handleManageOffer(offer);
                          }}
                        />
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {showSalesSection || reserveSalesSeat ? (
                <section
                  className="market-section"
                  aria-labelledby="market-sales"
                  aria-busy={
                    reserveSalesSeat || (showSalesSection && !saleFacesReady)
                      ? true
                      : undefined
                  }
                >
                  <h2 id="market-sales" className="market-section-title">
                    Recent sales
                  </h2>
                  {showSalesSection && saleFacesReady ? (
                    <ul className="market-sales-list">
                      {visibleSales.map((sale, index) => {
                        const partyId = salePartyAccountId(sale);
                        const profile = partyId
                          ? saleProfiles[partyId]
                          : undefined;
                        return (
                          <MarketSaleRow
                            key={`${sale.listingId ?? sale.tokenId ?? 'sale'}:${sale.blockTimestamp}:${index}`}
                            sale={sale}
                            displayName={profile?.displayName}
                            avatarUrl={profile?.avatarUrl}
                          />
                        );
                      })}
                    </ul>
                  ) : (
                    <MarketListSkeleton
                      rows={
                        showSalesSection ? Math.min(visibleSales.length, 8) : 3
                      }
                      variant="drops"
                    />
                  )}
                  {showSalesSection && hasMoreSales ? (
                    <div
                      ref={salesSentinelRef}
                      className="standing-panel-sentinel"
                      aria-hidden
                    />
                  ) : null}
                </section>
              ) : null}
            </>
          ) : (
            <OsPageBodyAppear>
              {showEmptyBrowse ? (
                <div className="market-page-empty">
                  <p className="market-page-empty-copy">
                    {emptyCopy.nothingListedYet}
                  </p>
                  <OsEmptyAction href={APP_DROPS_PATH}>
                    Browse Drops
                  </OsEmptyAction>
                </div>
              ) : null}

              {showLookingSearch ? (
                <CatalogStatusLine>
                  {emptyCopy.lookingForMatches}
                </CatalogStatusLine>
              ) : showEmptySearch ? (
                <>
                  <CatalogStatusLine>{emptyCopy.noMatches}</CatalogStatusLine>
                  <div className="standing-panel-empty-actions">
                    <OsEmptyAction onClick={clearSearch}>
                      Clear search
                    </OsEmptyAction>
                  </div>
                </>
              ) : null}

              {showEmptyFilter ? (
                <div className="standing-panel-empty-state">
                  <CatalogStatusLine>
                    {facetOrFormatActive
                      ? emptyCopy.noMatchesForFilters
                      : mediumFilter !== 'all'
                        ? `Nothing in ${
                            MARKET_MEDIUM_FILTERS.find(
                              (tab) => tab.id === mediumFilter
                            )?.label ?? mediumFilter
                          } right now.`
                        : `Nothing in ${
                            listingFilter === 'auctions' ? 'Auctions' : 'Fixed'
                          } right now.`}
                  </CatalogStatusLine>
                  <div className="standing-panel-empty-actions">
                    {facetOrFormatActive || mediumFilter !== 'all' ? (
                      <OsEmptyAction onClick={() => setMediumFilter('all')}>
                        Clear filter
                      </OsEmptyAction>
                    ) : null}
                    {!facetOrFormatActive ? (
                      <OsEmptyAction onClick={() => setFilter('all')}>
                        See All
                      </OsEmptyAction>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {creatorEmpty ? (
                <div className="market-page-empty">
                  <p className="market-page-empty-copy">
                    {marketCreatorEmptyCopy()}
                  </p>
                  <OsEmptyAction href={marketCreatorBackHref()}>
                    {marketCreatorBrowseLabel()}
                  </OsEmptyAction>
                </div>
              ) : null}

              {appEmpty ? (
                <div className="standing-panel-empty-state">
                  <CatalogStatusLine>
                    No live listings in {appFilter} right now.
                  </CatalogStatusLine>
                  <div className="standing-panel-empty-actions">
                    <OsEmptyAction onClick={clearNarrowFilter}>
                      Clear filter
                    </OsEmptyAction>
                  </div>
                </div>
              ) : null}
            </OsPageBodyAppear>
          )
        ) : null}
      </div>

      <ScarceBuySheet
        open={buyListing != null}
        listing={buyListing}
        onOpenChange={(open) => {
          if (!open) setBuyListing(null);
        }}
        onPurchased={handlePurchased}
        onMakeOffer={
          buyListing?.status === 'listed' && buyListing.tokenId
            ? (detail) => {
                const listing = buyListing;
                setOfferListing({
                  tokenId: listing.tokenId!,
                  title: listing.title,
                  mediaUrl: listing.mediaUrl,
                  ownerId: listing.creatorId,
                  ...(listing.mediumKind
                    ? { mediumKind: listing.mediumKind }
                    : {}),
                  askNear: listing.priceNear,
                  ...(detail?.amountNear
                    ? { existingAmountNear: detail.amountNear }
                    : {}),
                });
              }
            : undefined
        }
      />

      <ScarceBidSheet
        open={bidListing != null}
        listing={bidListing}
        onOpenChange={(open) => {
          if (!open) setBidListing(null);
        }}
        onBid={handleBid}
      />

      <ScarceOfferSheet
        open={offerListing != null}
        listing={offerListing}
        zIndex={
          buyListing != null ? SCARCE_Z.nestedOverCommerce : SHEET_Z.gesture
        }
        onOpenChange={(open) => {
          if (!open) setOfferListing(null);
        }}
        onOffered={handleOffered}
      />

      <ScarceSellSheet
        open={sellItem != null}
        item={sellItem}
        sellerAccountId={viewerAccountId}
        onOpenChange={(open) => {
          if (!open) setSellItem(null);
        }}
        onListed={handleListed}
      />

      <ScarceTransferSheet
        open={transferItem != null}
        item={transferItem}
        copies={marketTransferCopies(transferItem)}
        ownerAccountId={viewerAccountId}
        onOpenChange={(open) => {
          if (!open) setTransferItem(null);
        }}
        onConfirmed={handleTransferred}
        onTransferred={handleListed}
      />

      <ScarceOffersSheet
        open={offersItem != null}
        item={offersItem}
        onOpenChange={(open) => {
          if (!open) setOffersItem(null);
        }}
        onAccepted={() => {
          setOffersRevision((value) => value + 1);
          setRetryKey((value) => value + 1);
        }}
      />
    </OsAppScreen>
  );
}
