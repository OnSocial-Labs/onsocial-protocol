'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePlaceScroll } from '@/hooks/use-place-scroll';
import {
  CATALOG_PLACE_MEMORY_TTL_MS,
  mergeCatalogHead,
} from '@/lib/catalog-place-memory';
import { useRouter } from 'next/navigation';
import { PulsingDots } from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import { DropFansButton } from '@/components/drops/drop-row-fans';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useScarceCollectionSaves } from '@/hooks/use-scarce-collection-saves';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import {
  SEARCH_DRAFT_DEBOUNCE_MS,
  useSearchDraft,
} from '@/hooks/use-search-draft';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import {
  DropsHeadingActions,
  DropsSearchHeading,
} from '@/features/drops/drops-heading';
import {
  DROPS_CATALOG_SKELETON_ROWS,
  dropsSortLabel,
} from '@/features/drops/drops-catalog-layout';
import { DropsDiscoveryRowMenu } from '@/features/drops/drops-discovery-row-menu';
import { DropsListingToolbar } from '@/features/drops/drops-listing-toolbar';
import {
  DROPS_PAGE_SIZE,
  fetchDropsPage,
  isDropClosing,
  softFillDropFanRosters,
  upcomingBucket,
  type DropDiscoveryItem,
  type DropsSort,
  type UpcomingBucket,
} from '@/features/drops/drops-data';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { dropListClock } from '@/features/drops/drops-row-clock';
import { socialTimeProps } from '@/lib/post-display';
import type { MarketAudioFormatFilter } from '@/features/market/market-audio-format';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import {
  MARKET_MEDIUM_FILTERS,
  type MarketMediumFilter,
} from '@/features/market/market-medium';
import {
  collectionMintedCountAccessibleLabel,
  fetchAllowlistRemaining,
} from '@/features/scarces/collections-data';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import {
  APP_DROP_CREATE_PATH,
  APP_EVENTS_PATH,
  APP_MARKET_PATH,
  collectionPath,
  dropsPath,
  parseDropsMediumParam,
} from '@/lib/app-routes';
import { DROPS_INDEX_PAGE_CLASS } from '@/lib/os-chrome-page';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import { emptyCopy } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import { registerDropForget, registerDropReprice } from '@/lib/catalog-trade';
import {
  EMPTY_DROPS_PAGE_QUERY,
  dropsQueryPath,
  dropsSeedParamsKey,
  type DropsPageData,
  type DropsPageQuery,
} from '@/lib/load-drops-page';
import { scarceRowPartyLead } from '@/lib/scarce-row-kind';
import { warmDropPanel } from '@/lib/thread-first-page';

/** Same lifetime as the scroll line for this tab. */
const CATALOG_CACHE_TTL_MS = CATALOG_PLACE_MEMORY_TTL_MS;
const CATALOG_CACHE_MAX_ENTRIES = 12;

type CatalogCacheEntry = {
  items: DropDiscoveryItem[];
  hasMore: boolean;
  at: number;
};

/** Survives leaving Drops so a return paints the pages already loaded. */
const dropsCatalogPages = new Map<string, CatalogCacheEntry>();

function peekFreshDropsCatalog(
  key: string,
  now: number = Date.now()
): CatalogCacheEntry | null {
  const hit = dropsCatalogPages.get(key);
  if (!hit) return null;
  if (now - hit.at > CATALOG_CACHE_TTL_MS) {
    dropsCatalogPages.delete(key);
    return null;
  }
  return hit;
}

function forgetDropCatalog(collectionId: string): void {
  for (const [key, entry] of dropsCatalogPages) {
    const items = entry.items.filter(
      (item) => item.collectionId !== collectionId
    );
    if (items.length === entry.items.length) continue;
    if (items.length === 0) dropsCatalogPages.delete(key);
    else dropsCatalogPages.set(key, { ...entry, items });
  }
}

function repriceDropCatalog(collectionId: string, priceNear: string): void {
  for (const [key, entry] of dropsCatalogPages) {
    let changed = false;
    const items = entry.items.map((item) => {
      if (item.collectionId !== collectionId || item.priceNear === priceNear) {
        return item;
      }
      changed = true;
      return { ...item, priceNear };
    });
    if (changed) dropsCatalogPages.set(key, { ...entry, items });
  }
}

registerDropForget(forgetDropCatalog);
registerDropReprice(repriceDropCatalog);

function dropsCatalogCacheKey(opts: {
  sort: DropsSort;
  medium: MarketMediumFilter;
  audioFormat: MarketAudioFormatFilter;
  search: string;
  viewer: string;
}): string {
  // Public catalogs are shared; only Saved is viewer-private.
  const viewerPart = opts.sort === 'saved' ? opts.viewer : '';
  return [
    opts.sort,
    opts.medium,
    opts.audioFormat ?? '',
    opts.search,
    viewerPart,
  ].join('|');
}

const UPCOMING_SECTIONS: ReadonlyArray<{
  id: UpcomingBucket;
  label: string;
}> = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'later', label: 'Later' },
];

/**
 * Primary Drop mediums — Market taxonomy minus listing-only noise
 * (coupons / memberships / custom).
 */
const DROP_MEDIUM_FILTERS: ReadonlyArray<{
  id: MarketMediumFilter;
  label: string;
}> = MARKET_MEDIUM_FILTERS.filter((entry) =>
  (
    [
      'all',
      'thought',
      'art',
      'postcard',
      'writing',
      'audio',
      'video',
      'ticket',
    ] as MarketMediumFilter[]
  ).includes(entry.id)
);

function dropRowMetaBits(
  item: DropDiscoveryItem,
  sort: DropsSort,
  allowlistRemaining: number | null | undefined,
  nowMs: number
): string[] {
  const supply =
    item.totalSupply != null
      ? collectionMintedCountAccessibleLabel(item.mintedCount, item.totalSupply)
      : `${item.mintedCount} minted`;

  if (sort === 'loved' || sort === 'traded') {
    return [];
  }

  if (sort === 'upcoming') {
    const bits: string[] = [];
    if (item.hasAllowlist) {
      bits.push(
        allowlistRemaining != null && allowlistRemaining > 0
          ? "You're in"
          : 'Allowlist'
      );
    } else if (item.startTimeMs == null) {
      bits.push('Upcoming');
    }
    return bits;
  }

  if (sort === 'finished') {
    const soldOut =
      item.status === 'sold_out' ||
      (item.remaining != null && item.remaining <= 0);
    const bits: string[] = [];
    if (soldOut) bits.push('Sold out');
    else if (item.endTimeMs == null) bits.push('Ended');
    bits.push(supply);
    return bits;
  }

  if (sort === 'live' || sort === 'closing') {
    const bits: string[] = [];
    if (sort === 'closing' || isDropClosing(item, nowMs)) {
      bits.push('Closing');
    }
    if (item.remaining != null && item.remaining > 0) {
      bits.push(`${item.remaining} left`);
    } else {
      bits.push(supply);
    }
    return bits;
  }

  if (item.remaining != null && item.remaining > 0) {
    return [`${item.remaining} left`];
  }
  return [supply];
}

function DropRow({
  item,
  sort,
  allowlistRemaining,
  saved = false,
  savePending = false,
  nowMs,
  omitKind = false,
  placeMemoryKey = null,
  onToggleSave,
  onOwnerManaged,
}: {
  item: DropDiscoveryItem;
  sort: DropsSort;
  allowlistRemaining?: number | null;
  saved?: boolean;
  savePending?: boolean;
  nowMs: number;
  /** Medium tab already names the kind — keep the stamp as plain `by`. */
  omitKind?: boolean;
  /** Catalog place-scroll key — remount leave lands on this row id. */
  placeMemoryKey?: string | null;
  onToggleSave: () => void;
  onOwnerManaged?: (change: 'paused' | 'resumed' | 'deleted') => void;
}) {
  const metaBits = dropRowMetaBits(item, sort, allowlistRemaining, nowMs);
  const partyLead = scarceRowPartyLead(
    {
      mediumKind: item.mediumKind ?? item.view?.kind,
      audioFormat: item.view?.audioFormat ?? null,
      writingFormat: item.view?.writingFormat ?? null,
    },
    { omitKind }
  );
  const showPrice = sort !== 'finished' || Boolean(item.priceNear);
  const sticker = dollarStickerLabel(item.usdE6);
  const priceLabel = sticker
    ? sticker
    : showPrice && item.priceNear
      ? `${item.priceNear} NEAR`
      : showPrice
        ? 'Drop'
        : null;
  const href = collectionPath(item.collectionId);
  const dropInitial =
    item.view ??
    seedCollectionViewFromPeek({
      collectionId: item.collectionId,
      title: item.title,
      coverUrl: item.mediaUrl,
      creatorId: item.creatorId,
      kind: item.mediumKind,
      description: item.description,
      startTimeMs: item.startTimeMs,
      endTimeMs: item.endTimeMs,
      status: item.status,
    });
  const dropCreator = collectionCreatorFaceSeed({
    displayName: item.creatorDisplayName,
    avatarUrl: item.creatorAvatarUrl,
  });
  const thumbClass = `market-listing-thumb drops-discovery-thumb${
    item.mediaUrl ? ' has-media' : ''
  }`;
  const thumb = item.mediaUrl ? (
    <CatalogThumbImage src={item.mediaUrl} />
  ) : (
    <span className="market-listing-thumb-fallback" />
  );
  const corner = dropListClock({
    sort,
    nowMs,
    createdAtMs: item.createdAtMs,
    startTimeMs: item.startTimeMs,
    endTimeMs: item.endTimeMs,
  });
  // Fans render as facepile (or text fallback) — keep out of the spaced bits.
  const dealBits = [priceLabel, ...metaBits].filter(Boolean);
  const fanCount =
    item.fanCount != null && item.fanCount > 0 ? item.fanCount : null;

  return (
    <div className="market-listing-row drops-discovery-row" role="listitem">
      <DropPlaceLink
        href={href}
        initial={dropInitial}
        initialCreator={dropCreator}
        fanCount={fanCount}
        fanIds={item.fanIds}
        placeMemoryKey={placeMemoryKey}
        className="market-listing-row-open"
        aria-label={`Open ${item.title}`}
      />
      <div className={thumbClass} aria-hidden>
        {thumb}
      </div>
      <div className="drops-discovery-body">
        <div className="drops-discovery-top">
          <div className="market-listing-head drops-discovery-head">
            <p className="market-listing-title">{item.title}</p>
          </div>
          <div className="market-listing-action-col drops-discovery-action-col">
            <div className="drops-discovery-head-trail">
              {corner ? (
                <time
                  className="market-listing-meta-right"
                  {...socialTimeProps(corner.atMs)}
                >
                  {corner.label}
                </time>
              ) : null}
              <DropsDiscoveryRowMenu
                item={item}
                saved={saved}
                savePending={savePending}
                onToggleSave={onToggleSave}
                onOwnerManaged={onOwnerManaged}
              />
            </div>
          </div>
        </div>
        <div className="drops-discovery-ledger">
          <div className="drops-discovery-stack">
            <DiscoveryPartyStack
              accountId={item.creatorId}
              displayName={item.creatorDisplayName}
              avatarUrl={item.creatorAvatarUrl}
              lead={partyLead}
            />
            <div className="drops-discovery-deal">
              {dealBits.length > 0 ? (
                <span className="drops-discovery-deal-bits">
                  {dealBits.join(' · ')}
                </span>
              ) : null}
              {fanCount != null ? (
                <>
                  {dealBits.length > 0 ? (
                    <span className="drops-discovery-deal-sep" aria-hidden>
                      {' · '}
                    </span>
                  ) : null}
                  <DropFansButton
                    creatorId={item.creatorId}
                    collectionId={item.collectionId}
                    title={item.title}
                    fanIds={item.fanIds}
                    fanCount={fanCount}
                  />
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function dropMediumLabel(medium: MarketMediumFilter): string | null {
  if (medium === 'all') return null;
  return (
    DROP_MEDIUM_FILTERS.find((entry) => entry.id === medium)?.label ?? null
  );
}

function DropsEmptyRecovery({
  copy,
  actions,
}: {
  copy: string;
  actions?: ReadonlyArray<{ href: string; label: string }>;
}) {
  return (
    <div className="standing-panel-empty-state">
      <CatalogStatusLine>{copy}</CatalogStatusLine>
      {actions && actions.length > 0 ? (
        <div className="standing-panel-empty-actions">
          {actions.map((action) => (
            <OsEmptyAction
              key={`${action.label}:${action.href}`}
              href={action.href}
            >
              {action.label}
            </OsEmptyAction>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EmptyDropsStatus({
  sort,
  query,
  medium,
  onClearSearch,
}: {
  sort: DropsSort;
  query: string;
  medium: MarketMediumFilter;
  onClearSearch?: () => void;
}) {
  const mediumLabel = dropMediumLabel(medium);
  if (query.trim()) {
    return (
      <>
        <CatalogStatusLine>{emptyCopy.noMatches}</CatalogStatusLine>
        {onClearSearch ? (
          <div className="standing-panel-empty-actions">
            <OsEmptyAction onClick={onClearSearch}>Clear search</OsEmptyAction>
          </div>
        ) : null}
      </>
    );
  }
  if (mediumLabel) {
    return (
      <DropsEmptyRecovery
        copy={`No ${mediumLabel.toLowerCase()} drops here.`}
        actions={[
          { href: dropsPath({ sort }), label: 'Clear filter' },
          ...(sort !== 'live'
            ? [{ href: dropsPath({ kind: medium }), label: 'See Sale open' }]
            : []),
        ]}
      />
    );
  }
  if (sort === 'saved') {
    return (
      <DropsEmptyRecovery copy="No bookmarked drops yet. Save a drop from the ⋮ menu." />
    );
  }
  if (sort === 'upcoming') {
    return (
      <DropsEmptyRecovery
        copy="No upcoming drops."
        actions={[
          { href: dropsPath({ sort: 'live' }), label: 'See Sale open' },
          { href: APP_DROP_CREATE_PATH, label: 'New drop' },
        ]}
      />
    );
  }
  if (sort === 'finished') {
    return (
      <DropsEmptyRecovery
        copy="No finished drops yet."
        actions={[
          { href: dropsPath({ sort: 'live' }), label: 'See Sale open' },
        ]}
      />
    );
  }
  if (sort === 'closing') {
    return (
      <DropsEmptyRecovery
        copy="Nothing closing right now."
        actions={[{ href: dropsPath(), label: 'Browse Sale open' }]}
      />
    );
  }
  if (sort === 'live') {
    return (
      <DropsEmptyRecovery
        copy="No sale open right now."
        actions={[
          { href: dropsPath({ sort: 'upcoming' }), label: 'See Upcoming' },
          { href: APP_DROP_CREATE_PATH, label: 'New drop' },
        ]}
      />
    );
  }
  if (sort === 'new') {
    return (
      <DropsEmptyRecovery
        copy="No new drops yet."
        actions={[
          { href: dropsPath(), label: 'See Sale open' },
          { href: dropsPath({ sort: 'upcoming' }), label: 'See Upcoming' },
        ]}
      />
    );
  }
  if (sort === 'loved') {
    return (
      <DropsEmptyRecovery
        copy="No loved drops yet."
        actions={[{ href: dropsPath(), label: 'Browse Sale open' }]}
      />
    );
  }
  if (sort === 'traded') {
    return (
      <DropsEmptyRecovery
        copy="No traded drops yet."
        actions={[{ href: dropsPath(), label: 'Browse Sale open' }]}
      />
    );
  }
  return <DropsEmptyRecovery copy="No drops yet." />;
}

/** One keyed drops list, windowed (flat catalog + each upcoming bucket). */
function DropsWindowedList({
  rows,
  renderRow,
}: {
  rows: readonly DropDiscoveryItem[];
  renderRow: (item: DropDiscoveryItem) => ReactNode;
}) {
  const keys = useMemo(() => rows.map((item) => item.collectionId), [rows]);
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
      {rows.slice(start, end).map((item) => (
        <div
          key={item.collectionId}
          ref={registerRow(item.collectionId)}
          data-catalog-key={item.collectionId}
        >
          {renderRow(item)}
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

export function DropsPagePanel({
  seedQuery = EMPTY_DROPS_PAGE_QUERY,
  seedPromise = null,
  initialNowMs,
}: {
  seedQuery?: DropsPageQuery;
  seedPromise?: Promise<DropsPageData | null> | null;
  /** SSR clock — keeps relative times / Featured stable across hydrate. */
  initialNowMs?: number;
} = {}) {
  const { accountId, isConnected, connect } = useAppWallet();
  const router = useRouter();
  const seedKey = dropsSeedParamsKey(seedQuery);
  const [pageQuery, setPageQuery] = useState<DropsPageQuery>(seedQuery);
  const sort = pageQuery.sort;
  const medium: MarketMediumFilter = pageQuery.kind;
  const audioFormat: MarketAudioFormatFilter = pageQuery.audioFormat;
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => initialNowMs ?? Date.now());
  const pageQueryRef = useRef(pageQuery);
  const pushedSearchRef = useRef(seedQuery.q.trim());

  useEffect(() => {
    warmDropPanel();
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    pageQueryRef.current = pageQuery;
  });

  const {
    draft: query,
    setDraft: setSearchDraft,
    committed: debouncedQuery,
    onFocus: onSearchFocus,
    onBlur: onSearchBlur,
    replace: replaceSearch,
  } = useSearchDraft(seedQuery.q, {
    debounceMs: SEARCH_DRAFT_DEBOUNCE_MS,
    adoptExternal: false,
  });

  useEffect(() => {
    const locationQ =
      new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    // Soft link / forward landed a new `q` we did not publish — adopt it.
    if (
      locationQ === seedQuery.q.trim() &&
      locationQ !== pushedSearchRef.current
    ) {
      pushedSearchRef.current = locationQ;
      replaceSearch(locationQ);
    }
    setPageQuery(() => {
      // A replace we started can land behind the latest published text.
      // Keep that text. Back applies through popstate.
      if (seedQuery.q.trim() !== pushedSearchRef.current) {
        return { ...seedQuery, q: pushedSearchRef.current };
      }
      return seedQuery;
    });
    // Key-only: a new seedQuery object with the same URL must not wipe an
    // optimistic sort / medium hop before router.replace lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seedKey gates URL sync
  }, [seedKey, replaceSearch]);
  const seedCatalogKey = dropsCatalogCacheKey({
    sort: seedQuery.sort,
    medium: seedQuery.kind,
    audioFormat: seedQuery.audioFormat,
    search: seedQuery.q,
    viewer: '',
  });
  const seededCatalog = peekFreshDropsCatalog(seedCatalogKey);
  const [items, setItems] = useState<DropDiscoveryItem[]>(
    () => seededCatalog?.items ?? []
  );
  const [offset, setOffset] = useState(() => seededCatalog?.items.length ?? 0);
  const [hasMore, setHasMore] = useState(() => seededCatalog?.hasMore ?? false);
  const [loading, setLoading] = useState(() => seededCatalog == null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeCatalogKey, setActiveCatalogKey] = useState(
    () => seedCatalogKey
  );
  usePlaceScroll(`drops:${activeCatalogKey}`, scrollRootRef, items.length);
  const reloadGenRef = useRef(0);
  const seedAdoptRef = useRef(seedQuery);
  const fanFillAttemptedRef = useRef<Set<string>>(new Set());
  const [allowlistById, setAllowlistById] = useState<
    Record<string, number | null>
  >({});
  seedAdoptRef.current = seedQuery;

  const collectionIds = useMemo(
    () => items.map((item) => item.collectionId),
    [items]
  );
  const { viewerSaved, isSavePending, toggleSave } = useScarceCollectionSaves({
    collectionIds,
  });

  useEffect(() => {
    const onPop = () => {
      const q =
        new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
      pushedSearchRef.current = q;
      replaceSearch(q);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [replaceSearch]);

  useEffect(() => {
    const q = debouncedQuery;
    if (pageQueryRef.current.q === q) {
      pushedSearchRef.current = q;
      return;
    }
    const next = { ...pageQueryRef.current, q };
    pushedSearchRef.current = q;
    pageQueryRef.current = next;
    setPageQuery(next);
    router.replace(dropsQueryPath(next), { scroll: false });
  }, [debouncedQuery, router]);

  const replacePageQuery = useCallback(
    (next: DropsPageQuery) => {
      pushedSearchRef.current = next.q.trim();
      pageQueryRef.current = next;
      setPageQuery(next);
      router.replace(dropsQueryPath(next), { scroll: false });
    },
    [router]
  );

  const clearSearch = useCallback(() => {
    setSearchDraft('');
  }, [setSearchDraft]);

  const selectSort = useCallback(
    (next: DropsSort) => {
      if (next === 'saved' && !isConnected) {
        void connect();
        return;
      }
      replacePageQuery({ ...pageQuery, sort: next });
    },
    [connect, isConnected, pageQuery, replacePageQuery]
  );

  useEffect(() => {
    if (pageQuery.kind === 'ticket') {
      router.replace(APP_EVENTS_PATH);
    }
  }, [pageQuery.kind, router]);

  const selectMedium = useCallback(
    (next: MarketMediumFilter) => {
      const kind = parseDropsMediumParam(next);
      if (kind === 'ticket') {
        router.push(APP_EVENTS_PATH);
        return;
      }
      replacePageQuery({
        ...pageQuery,
        kind,
        audioFormat: kind === 'audio' ? pageQuery.audioFormat : null,
      });
    },
    [pageQuery, replacePageQuery, router]
  );

  const selectAudioFormat = useCallback(
    (next: MarketAudioFormatFilter) => {
      replacePageQuery({
        ...pageQuery,
        audioFormat: next,
      });
    },
    [pageQuery, replacePageQuery]
  );

  useEffect(() => {
    if (pageQuery.sort !== 'saved' || isConnected) return;
    replacePageQuery({ ...pageQuery, sort: 'live' });
  }, [isConnected, pageQuery, replacePageQuery]);

  const patchCatalogCache = useCallback(
    (
      key: string,
      patch: (entry: CatalogCacheEntry) => CatalogCacheEntry | null
    ) => {
      const current = dropsCatalogPages.get(key);
      if (!current) return;
      const next = patch(current);
      if (next) dropsCatalogPages.set(key, next);
      else dropsCatalogPages.delete(key);
    },
    []
  );

  const writeCatalogCache = useCallback(
    (key: string, entry: CatalogCacheEntry) => {
      const cache = dropsCatalogPages;
      cache.set(key, entry);
      if (cache.size <= CATALOG_CACHE_MAX_ENTRIES) return;
      // Drop oldest by `at` (Map insertion order is not age after patches).
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [entryKey, value] of cache) {
        if (value.at < oldestAt) {
          oldestAt = value.at;
          oldestKey = entryKey;
        }
      }
      if (oldestKey) cache.delete(oldestKey);
    },
    []
  );

  const dropsLeaveRef = useRef({
    key: activeCatalogKey,
    items,
    hasMore,
  });
  useEffect(() => {
    dropsLeaveRef.current = { key: activeCatalogKey, items, hasMore };
  });
  useEffect(() => {
    return () => {
      const snap = dropsLeaveRef.current;
      if (!snap.key || snap.items.length === 0) return;
      writeCatalogCache(snap.key, {
        items: snap.items,
        hasMore: snap.hasMore,
        at: Date.now(),
      });
    };
  }, [writeCatalogCache]);
  useEffect(() => {
    const unforget = registerDropForget((collectionId) => {
      const leave = dropsLeaveRef.current;
      dropsLeaveRef.current = {
        ...leave,
        items: leave.items.filter((item) => item.collectionId !== collectionId),
      };
      setItems((current) =>
        current.filter((item) => item.collectionId !== collectionId)
      );
    });
    const unreprice = registerDropReprice((collectionId, priceNear) => {
      const retag = (rows: DropDiscoveryItem[]) =>
        rows.map((item) =>
          item.collectionId === collectionId ? { ...item, priceNear } : item
        );
      const leave = dropsLeaveRef.current;
      dropsLeaveRef.current = { ...leave, items: retag(leave.items) };
      setItems((current) => retag(current));
    });
    return () => {
      unforget();
      unreprice();
    };
  }, []);

  const reload = useCallback(
    async (
      nextSort: DropsSort,
      nextMedium: MarketMediumFilter,
      nextSearch: string,
      nextFormat: MarketAudioFormatFilter
    ) => {
      const viewer = accountId?.trim() ?? '';
      const cacheKey = dropsCatalogCacheKey({
        sort: nextSort,
        medium: nextMedium,
        audioFormat: nextFormat,
        search: nextSearch,
        viewer,
      });
      const gen = ++reloadGenRef.current;
      setActiveCatalogKey(cacheKey);
      setFailed(false);
      setLoadMoreFailed(false);
      fanFillAttemptedRef.current = new Set();

      const cached = peekFreshDropsCatalog(cacheKey);
      const cacheFresh = cached != null;
      if (cacheFresh && cached) {
        // Instant flip-back — paint cache, then soft-revalidate.
        setItems(cached.items);
        setOffset(cached.items.length);
        setHasMore(cached.hasMore);
        setLoading(false);
        setRefreshing(true);
      } else {
        // Cache miss. Search typing shares the sort/medium lens — keep painted
        // rows (Market keep-until-replace). Sort/medium hop clears so the
        // previous lens never flashes under the new one.
        const leave = dropsLeaveRef.current;
        const leaveParts = leave.key ? leave.key.split('|') : [];
        const leaveLens = leaveParts.slice(0, 3).join('|');
        const nextLens = [nextSort, nextMedium, nextFormat ?? ''].join('|');
        // Saved is viewer-private — keep-until-replace only for the same
        // viewer. Public sorts store an empty viewer part.
        const leaveViewer = leaveParts[4] ?? '';
        const nextViewer = nextSort === 'saved' ? viewer : '';
        const sameViewer = leaveViewer === nextViewer;
        const keepPainted =
          leave.items.length > 0 && leaveLens === nextLens && sameViewer;
        // Empty miss while refining `q` — soft pending, not cold skeleton
        // (backspace over "No matches." must not dance).
        const softSearchMiss =
          Boolean(nextSearch.trim()) && leaveLens === nextLens && sameViewer;
        if (keepPainted || softSearchMiss) {
          setLoading(false);
          setRefreshing(true);
        } else {
          setItems([]);
          setRefreshing(false);
          setLoading(true);
          setOffset(0);
          setHasMore(false);
          setAllowlistById({});
        }
      }

      try {
        if (nextSort === 'saved' && !viewer) {
          if (gen !== reloadGenRef.current) return;
          setItems([]);
          setHasMore(false);
          return;
        }
        const seed = seedAdoptRef.current;
        const useSeed =
          Boolean(seedPromise) &&
          nextSearch.trim().toLowerCase() === seed.q.trim().toLowerCase() &&
          nextSort === seed.sort &&
          parseDropsMediumParam(nextMedium) === seed.kind &&
          nextFormat === seed.audioFormat;
        const adoptPage = (
          pageItems: DropDiscoveryItem[],
          pageHasMore: boolean
        ) => {
          const prior = cacheFresh && cached ? cached.items : [];
          const nextItems = mergeCatalogHead(
            prior,
            pageItems,
            (item) => item.collectionId
          );
          const keptTail = nextItems.length > pageItems.length;
          const nextHasMore = keptTail
            ? Boolean(cached?.hasMore) || pageHasMore
            : pageHasMore;
          writeCatalogCache(cacheKey, {
            items: nextItems,
            hasMore: nextHasMore,
            at: Date.now(),
          });
          setItems(nextItems);
          setOffset(nextItems.length);
          setHasMore(nextHasMore);
        };
        if (useSeed && seedPromise) {
          const data = await seedPromise;
          if (gen !== reloadGenRef.current) return;
          if (data) {
            adoptPage(data.items, data.hasMore);
            return;
          }
        }
        const page = await fetchDropsPage({
          sort: nextSort,
          mediumKind: nextMedium === 'all' ? null : nextMedium,
          search: nextSearch || null,
          audioFormat: nextFormat,
          limit: DROPS_PAGE_SIZE,
          viewerAccountId: accountId,
        });
        if (gen !== reloadGenRef.current) return;
        adoptPage(page.items, page.hasMore);
      } catch {
        if (gen !== reloadGenRef.current) return;
        setFailed(true);
        if (!cacheFresh) {
          setItems([]);
          setHasMore(false);
        }
      } finally {
        if (gen === reloadGenRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [accountId, seedPromise, writeCatalogCache]
  );

  useEffect(() => {
    void reload(sort, medium, debouncedQuery, audioFormat);
  }, [sort, medium, audioFormat, debouncedQuery, reload, reloadKey, accountId]);

  // Soft-fill fan counts after paint (kept off the critical fetch path).
  useEffect(() => {
    if (sort === 'loved' || sort === 'traded' || refreshing || loading) return;
    const targets = items.filter(
      (item) =>
        (item.fanCount == null || item.fanCount <= 0) &&
        !fanFillAttemptedRef.current.has(item.collectionId)
    );
    if (targets.length === 0) return;
    const targetIds = targets.map((item) => item.collectionId);
    let cancelled = false;
    void softFillDropFanRosters(targets).then((filled) => {
      if (cancelled) return;
      // Mark attempted whether or not fans were found — avoids retry storms.
      for (const id of targetIds) fanFillAttemptedRef.current.add(id);
      const byId = new Map(
        filled
          .filter((row) => row.fanCount != null && row.fanCount > 0)
          .map((row) => [row.collectionId.trim(), row] as const)
      );
      if (byId.size === 0) return;
      setItems((current) => {
        let changed = false;
        const next = current.map((item) => {
          const row = byId.get(item.collectionId.trim());
          if (!row) return item;
          changed = true;
          return {
            ...item,
            fanCount: row.fanCount,
            ...(row.fanIds ? { fanIds: row.fanIds } : {}),
          };
        });
        if (changed) {
          patchCatalogCache(activeCatalogKey, (entry) => ({
            ...entry,
            items: entry.items.map((item) => {
              const row = byId.get(item.collectionId.trim());
              if (!row) return item;
              return {
                ...item,
                fanCount: row.fanCount,
                ...(row.fanIds ? { fanIds: row.fanIds } : {}),
              };
            }),
          }));
        }
        return changed ? next : current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [items, sort, refreshing, loading, activeCatalogKey, patchCatalogCache]);

  // Soft-fill allowlist remaining for Upcoming rows (N× RPC, after paint).
  useEffect(() => {
    if (!accountId || sort !== 'upcoming') {
      setAllowlistById({});
      return;
    }
    const targets = items.filter((item) => item.hasAllowlist);
    if (targets.length === 0) {
      setAllowlistById({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        targets.map(async (item) => {
          const remaining = await fetchAllowlistRemaining(
            item.collectionId,
            accountId
          );
          return [item.collectionId.trim(), remaining] as const;
        })
      );
      if (cancelled) return;
      const next: Record<string, number | null> = {};
      for (const [id, remaining] of entries) next[id] = remaining;
      setAllowlistById(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, items, sort]);

  // Soft-fill creator faces when SSR/page load missed them.
  useEffect(() => {
    const missing = items.filter(
      (item) =>
        item.creatorId.trim() &&
        item.creatorAvatarUrl === undefined &&
        item.creatorDisplayName === undefined
    );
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
        missing.map((item) => item.creatorId)
      );
      if (cancelled) return;
      setItems((current) =>
        current.map((item) => {
          const face = faces.get(item.creatorId.trim());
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
        })
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [items]);

  const loadMore = useCallback(() => {
    if (!hasMore || loading || refreshing) return;
    const gen = reloadGenRef.current;
    const catalogKey = activeCatalogKey;
    const pageOffset = offset;
    setLoading(true);
    setLoadMoreFailed(false);
    void fetchDropsPage({
      sort,
      mediumKind: medium === 'all' ? null : medium,
      search: debouncedQuery || null,
      audioFormat,
      limit: DROPS_PAGE_SIZE,
      offset: pageOffset,
      viewerAccountId: accountId,
    })
      .then((page) => {
        if (gen !== reloadGenRef.current) return;
        setItems((current) => {
          const merged = [...current, ...page.items];
          patchCatalogCache(catalogKey, (entry) => ({
            ...entry,
            items: merged,
            hasMore: page.hasMore,
            at: Date.now(),
          }));
          return merged;
        });
        setOffset(pageOffset + page.items.length);
        setHasMore(page.hasMore);
      })
      .catch(() => {
        if (gen !== reloadGenRef.current) return;
        setLoadMoreFailed(true);
      })
      .finally(() => {
        if (gen === reloadGenRef.current) setLoading(false);
      });
  }, [
    accountId,
    activeCatalogKey,
    audioFormat,
    debouncedQuery,
    hasMore,
    loading,
    medium,
    offset,
    patchCatalogCache,
    refreshing,
    sort,
  ]);

  const searching = query.trim().length > 0;
  const searchSettled =
    !searching || query.trim().toLowerCase() === debouncedQuery.toLowerCase();
  // Keep last settled rows until the debounced indexer query lands — no
  // page-local filter (incomplete corpus → wrong flash).
  const visibleItems = items;

  const upcomingGroups = useMemo(() => {
    if (sort !== 'upcoming') return null;
    const groups: Record<UpcomingBucket, DropDiscoveryItem[]> = {
      today: [],
      week: [],
      later: [],
    };
    for (const item of visibleItems) {
      groups[upcomingBucket(item.startTimeMs, nowMs)].push(item);
    }
    return groups;
  }, [sort, visibleItems, nowMs]);

  const hasPaintedRows = items.length > 0;
  const loadingPresentation = loading
    ? resolveAppLoadingPresentation(hasPaintedRows ? 'appending' : 'cold', {
        hasPaintedRows,
      })
    : refreshing
      ? resolveAppLoadingPresentation('refreshing', { hasPaintedRows })
      : null;
  const showCatalogSkeleton = !failed && loadingPresentation === 'skeleton';
  const catalogRefreshing = loadingPresentation === 'preserve';
  const showAppendPending = loadingPresentation === 'append-pending';
  // Looking only after debounce while a fetch is in flight on an empty seat.
  // Mid-keystroke / backspace keeps the last "No matches." — never flash
  // looking on every draft change.
  const showLooking =
    searching &&
    searchSettled &&
    !showCatalogSkeleton &&
    !failed &&
    visibleItems.length === 0 &&
    (loading || refreshing);
  const showCatalogEmpty =
    visibleItems.length === 0 &&
    !showCatalogSkeleton &&
    !failed &&
    !showLooking &&
    (searching
      ? !searchSettled || (!loading && !refreshing)
      : !loading && !refreshing);
  const catalogErrorMessage =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching
        ? emptyCopy.couldntSearch
        : "Couldn't load drops.";
  const catalogRefreshErrorMessage =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching
        ? emptyCopy.couldntSearch
        : "Couldn't refresh drops.";

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled:
      hasMore &&
      items.length > 0 &&
      searchSettled &&
      !loading &&
      !refreshing &&
      !failed &&
      !loadMoreFailed,
    onIntersect: loadMore,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });
  const errorPresentation = failed
    ? resolveAppLoadingPresentation('error', { hasPaintedRows })
    : null;

  const placeMemoryKey = `drops:${activeCatalogKey}`;
  const renderRow = (item: DropDiscoveryItem) => (
    <DropRow
      key={item.collectionId}
      item={item}
      sort={sort}
      allowlistRemaining={allowlistById[item.collectionId.trim()]}
      saved={viewerSaved(item.collectionId)}
      savePending={isSavePending(item.collectionId)}
      nowMs={nowMs}
      omitKind={medium !== 'all'}
      placeMemoryKey={placeMemoryKey}
      onToggleSave={() => {
        void toggleSave(item.collectionId);
      }}
      onOwnerManaged={(change) => {
        const id = item.collectionId;
        if (change === 'deleted' || change === 'paused') {
          // Live / closing tabs hide paused & deleted; remove immediately.
          if (sort === 'live' || sort === 'closing' || change === 'deleted') {
            setItems((current) =>
              current.filter((row) => row.collectionId !== id)
            );
            patchCatalogCache(activeCatalogKey, (entry) => ({
              ...entry,
              items: entry.items.filter((row) => row.collectionId !== id),
            }));
            return;
          }
        }
        if (change === 'resumed') {
          setItems((current) =>
            current.map((row) =>
              row.collectionId === id
                ? { ...row, status: 'live' as const }
                : row
            )
          );
          patchCatalogCache(activeCatalogKey, (entry) => ({
            ...entry,
            items: entry.items.map((row) =>
              row.collectionId === id
                ? { ...row, status: 'live' as const }
                : row
            ),
          }));
          return;
        }
        setItems((current) =>
          current.map((row) =>
            row.collectionId === id
              ? { ...row, status: 'paused' as const }
              : row
          )
        );
        patchCatalogCache(activeCatalogKey, (entry) => ({
          ...entry,
          items: entry.items.map((row) =>
            row.collectionId === id
              ? { ...row, status: 'paused' as const }
              : row
          ),
        }));
      }}
    />
  );

  return (
    <OsAppScreen
      title="Drops"
      compactChrome
      scrollTuck="search"
      scrollTuckPinned={filterMenuOpen}
      dockBack
      leading={null}
      glassChrome
      scrollRootRef={scrollRootRef}
      backFallbackHref={OS_INDEX_LEAVE_HREF}
      heading={
        <DropsSearchHeading
          query={query}
          onQueryChange={setSearchDraft}
          onFocus={onSearchFocus}
          onBlur={onSearchBlur}
        />
      }
      actions={<DropsHeadingActions />}
      toolbar={
        <DropsListingToolbar
          ready
          sort={sort}
          medium={medium}
          audioFormat={audioFormat}
          showSaved={isConnected}
          onSortChange={selectSort}
          onMediumChange={selectMedium}
          onAudioFormatChange={selectAudioFormat}
          onClear={() => selectMedium('all')}
          onMenuOpenChange={setFilterMenuOpen}
        />
      }
    >
      <div className="drops-screen-body">
        <div aria-hidden className="os-chrome-glass" />
        <div className={DROPS_INDEX_PAGE_CLASS}>
          <section
            className={`market-section${
              catalogRefreshing ? ' drops-catalog--refreshing' : ''
            }`}
            aria-labelledby="drops-catalog"
            aria-busy={catalogRefreshing || undefined}
          >
            <h2 id="drops-catalog" className="sr-only">
              {dropsSortLabel(sort)}
            </h2>
            {failed && errorPresentation === 'state' ? (
              <ListLoadError
                message={catalogErrorMessage}
                retryLabel="Retry"
                onRetry={() => setReloadKey((value) => value + 1)}
              />
            ) : showCatalogSkeleton ? (
              <MarketListSkeleton
                rows={DROPS_CATALOG_SKELETON_ROWS}
                variant="drops"
              />
            ) : (
              <>
                {showLooking ? (
                  <CatalogStatusLine>
                    {emptyCopy.lookingForMatches}
                  </CatalogStatusLine>
                ) : null}
                {showCatalogEmpty ? (
                  <OsPageBodyAppear>
                    <EmptyDropsStatus
                      sort={sort}
                      query={query}
                      medium={medium}
                      onClearSearch={searching ? clearSearch : undefined}
                    />
                  </OsPageBodyAppear>
                ) : visibleItems.length > 0 ? (
                  <>
                    {upcomingGroups ? (
                      UPCOMING_SECTIONS.map((section) => {
                        const rows = upcomingGroups[section.id];
                        if (rows.length === 0) return null;
                        return (
                          <div
                            key={section.id}
                            className="drops-upcoming-group"
                          >
                            <h3 className="market-section-title drops-upcoming-label">
                              {section.label}
                            </h3>
                            <DropsWindowedList
                              rows={rows}
                              renderRow={renderRow}
                            />
                          </div>
                        );
                      })
                    ) : (
                      <DropsWindowedList
                        rows={visibleItems}
                        renderRow={renderRow}
                      />
                    )}
                    {showAppendPending ? (
                      <div className="list-append-pending">
                        <PulsingDots size="sm" label="Loading more" />
                      </div>
                    ) : null}
                  </>
                ) : null}
              </>
            )}
            {failed && errorPresentation === 'overlay' ? (
              <OsChromeListAlert
                message={catalogRefreshErrorMessage}
                retryLabel="Retry"
                onRetry={() => setReloadKey((value) => value + 1)}
              />
            ) : null}
            {loadMoreFailed ? (
              <OsChromeListAlert
                message="Couldn’t load more."
                retryLabel="Retry"
                onRetry={loadMore}
              />
            ) : null}
            {hasMore && items.length > 0 && searchSettled && !failed ? (
              <div
                ref={loadMoreRef}
                className="standing-panel-sentinel"
                aria-hidden
              />
            ) : null}
          </section>

          {!searching ? (
            <DropsEmptyRecovery
              copy="Looking for secondary listings?"
              actions={[{ href: APP_MARKET_PATH, label: 'Open Market' }]}
            />
          ) : null}
        </div>
      </div>
    </OsAppScreen>
  );
}
