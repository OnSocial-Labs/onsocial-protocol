'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CalendarFillIcon,
  ChevronDownIcon,
  OsAppChromeToolbarRail,
  OsSheetAction,
  OsSheetActions,
  PulsingDots,
  osFloatingPanelTriggerChevronClassName,
  osFloatingPanelTriggerClassName,
  osFloatingPanelTriggerLabelClassName,
  osFloatingPanelTriggerMetaClassName,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppChromeNavSearch } from '@/components/app/os-app-chrome-nav-search';
import {
  SEARCH_DRAFT_DEBOUNCE_MS,
  useSearchDraft,
} from '@/hooks/use-search-draft';
import { OsChipRail } from '@/components/os/os-chip-rail';
import { ActionDrawer } from '@/components/ui/action-drawer';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import { scarceRowPartyLead } from '@/lib/scarce-row-kind';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useScarceCollectionSaves } from '@/hooks/use-scarce-collection-saves';
import { DropsDiscoveryRowMenu } from '@/features/drops/drops-discovery-row-menu';
import { socialTimeProps } from '@/lib/post-display';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import {
  fetchDropsPage,
  type DropDiscoveryItem,
} from '@/features/drops/drops-data';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import {
  EVENT_WINDOW_ORDER,
  eventMatchesScan,
  eventPlaceChoices,
  eventScanActive,
  scanTicketEvents,
  type EventScan,
  eventRowPlace,
  eventRowPrice,
  eventRowWhen,
  eventRowWhenAt,
  eventStyleLabel,
  eventWindowLabel,
  groupEvents,
  type EventWindow,
} from '@/features/events/events-catalog';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { eventHintLive } from '@/features/scarces/ticket-event-facts';
import { warmDropPanel } from '@/lib/thread-first-page';
import {
  collectionGuestRoster,
  eventGuestCountAria,
  eventGuestCountLabel,
  loadHeldCollectionIds,
  resolveEventGuestCount,
  showEventGuestCount,
  type EventGuestKind,
} from '@/features/events/event-guests';
import { EventGuestsSheet } from '@/features/events/event-guests-sheet';
import { passStaffVoice } from '@/features/scarces/ticket-pass-payload';
import {
  useEventCheckInRosters,
  useEventHolderRosters,
} from '@/features/events/use-event-guest-counts';
import {
  dropFacetFieldLabel,
  TICKET_EVENT_SUGGESTIONS,
} from '@/features/scarces/drop-facets';
import {
  APP_EVENTS_NEW_PATH,
  APP_HOME_PATH,
  collectionPath,
  eventsPath,
} from '@/lib/app-routes';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import { emptyCopy } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { DROPS_INDEX_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OsRowAction } from '@/lib/os-row-action';

const PAGE_SIZE = 48;

function eventGuestRoster(
  kind: EventGuestKind,
  collectionId: string,
  rosters: {
    holders: Record<string, string[]>;
    inNow: Record<string, string[]>;
    attended: Record<string, string[]>;
  }
): string[] | undefined {
  const source =
    kind === 'going'
      ? rosters.holders
      : kind === 'in'
        ? rosters.inNow
        : rosters.attended;
  return source[collectionId];
}

/** List and detail share one guest tense. A closed sale with no show stays going. */
function eventRowGuestKind(
  item: DropDiscoveryItem,
  window: EventWindow,
  nowMs: number
): EventGuestKind {
  return collectionGuestRoster({
    kind: 'ticket',
    window,
    eventStartsAtMs: item.view?.eventStartsAtMs,
    eventEndsAtMs: item.view?.eventEndsAtMs,
    nowMs,
  }).kind;
}

function EventRow({
  item,
  nowMs,
  window,
  guestCount,
  onGuests,
  saved,
  savePending,
  onToggleSave,
  onOwnerManaged,
}: {
  item: DropDiscoveryItem;
  nowMs: number;
  window: EventWindow;
  guestCount: number | null;
  onGuests: (item: DropDiscoveryItem, kind: EventGuestKind) => void;
  saved: boolean;
  savePending: boolean;
  onToggleSave: () => void;
  onOwnerManaged: (change: 'paused' | 'resumed' | 'deleted') => void;
}) {
  const href = collectionPath(item.collectionId);
  // Same as Drops: solid list view when present; else thin jacket seed.
  const dropInitial =
    item.view ??
    seedCollectionViewFromPeek({
      collectionId: item.collectionId,
      title: item.title,
      coverUrl: item.mediaUrl,
      creatorId: item.creatorId,
      kind: item.mediumKind,
    });
  const dropCreator = collectionCreatorFaceSeed({
    displayName: item.creatorDisplayName,
    avatarUrl: item.creatorAvatarUrl,
  });
  const when = eventRowWhen(item, nowMs);
  const whenAt = eventRowWhenAt(item, nowMs);
  const dealParts = [
    when ? (
      <time
        key="when"
        className={
          eventHintLive(when) ? 'collection-product-status is-live' : undefined
        }
        {...(whenAt != null ? socialTimeProps(whenAt) : {})}
      >
        {when}
      </time>
    ) : null,
    eventRowPlace(item),
    eventRowPrice(item),
  ].filter((part) => part != null && part !== '');
  const kind = eventRowGuestKind(item, window, nowMs);
  const guestLabel = showEventGuestCount(kind, guestCount)
    ? eventGuestCountLabel(kind, guestCount)
    : null;

  return (
    <div className="market-listing-row drops-discovery-row" role="listitem">
      <DropPlaceLink
        href={href}
        initial={dropInitial}
        initialCreator={dropCreator}
        className="market-listing-row-open"
        aria-label={`Open ${item.title}`}
      />
      <div
        className={`market-listing-thumb drops-discovery-thumb${
          item.mediaUrl ? ' has-media' : ''
        }`}
        aria-hidden
      >
        {item.mediaUrl ? (
          <CatalogThumbImage src={item.mediaUrl} />
        ) : (
          <span className="market-listing-thumb-fallback" />
        )}
      </div>
      <div className="drops-discovery-body">
        <div className="drops-discovery-top">
          <div className="market-listing-head drops-discovery-head">
            <p className="market-listing-title">{item.title}</p>
          </div>
          <div className="market-listing-action-col events-row-menu-col">
            <div className="drops-discovery-head-trail">
              <DropsDiscoveryRowMenu
                item={item}
                saved={saved}
                savePending={savePending}
                onToggleSave={onToggleSave}
                onOwnerManaged={onOwnerManaged}
                voice="event"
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
              lead={scarceRowPartyLead({}, { voice: 'event' })}
            />
            {dealParts.length > 0 || guestLabel ? (
              <div className="drops-discovery-deal">
                {dealParts.length > 0 ? (
                  <span className="drops-discovery-deal-bits">
                    {dealParts.map((part, index) => (
                      <Fragment key={index}>
                        {index > 0 ? ' · ' : null}
                        {part}
                      </Fragment>
                    ))}
                  </span>
                ) : null}
                {guestLabel ? (
                  <>
                    {dealParts.length > 0 ? (
                      <span className="drops-discovery-deal-sep" aria-hidden>
                        {' · '}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="events-guest-count"
                      aria-label={eventGuestCountAria(kind, guestLabel)}
                      onClick={() => onGuests(item, kind)}
                    >
                      {guestLabel}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** One time-window event list, windowed per window. */
function EventsWindowedList({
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
    <div ref={listRef} role="list">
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

export function EventsPagePanel({
  initialNowMs,
  initialQuery = '',
}: {
  initialNowMs: number;
  /** URL `q` — grouped search hands the same words here. */
  initialQuery?: string;
}) {
  // Prefetch drop place chunk so the first event tap is not a blank wait.
  useEffect(() => {
    warmDropPanel();
  }, []);
  const router = useRouter();
  const { accountId, isConnected } = useAppWallet();
  const { viewerSaved, isSavePending, toggleSave } = useScarceCollectionSaves(
    {}
  );
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<DropDiscoveryItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs, setNowMs] = useState(initialNowMs);
  const pushedSearchRef = useRef(initialQuery.trim());
  const {
    draft: query,
    setDraft: setSearchDraft,
    committed: debouncedQuery,
    onFocus: onSearchFocus,
    onBlur: onSearchBlur,
    replace: replaceSearch,
  } = useSearchDraft(initialQuery, {
    debounceMs: SEARCH_DRAFT_DEBOUNCE_MS,
    adoptExternal: false,
  });
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [styleId, setStyleId] = useState<string | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [seen, setSeen] = useState<DropDiscoveryItem[]>([]);
  const [heldIds, setHeldIds] = useState<Set<string> | null>(null);
  const [heldComplete, setHeldComplete] = useState(true);
  const [holdingsFailed, setHoldingsFailed] = useState(false);
  const [heldNextPage, setHeldNextPage] = useState(0);
  const [holdingsAttempt, setHoldingsAttempt] = useState(0);
  const [heldFor, setHeldFor] = useState<string | null>(null);
  const [guestSheet, setGuestSheet] = useState<{
    collectionId: string;
    title: string;
    kind: EventGuestKind;
    sold: number;
    voice: 'admit' | 'redeem';
  } | null>(null);
  const reloadGenRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const holdingsGenRef = useRef(0);
  const hasCatalogPaintedRef = useRef(false);
  const leaveRef = useRef({
    lens: 'all||',
    items: [] as DropDiscoveryItem[],
    seen: [] as DropDiscoveryItem[],
    hasMore: false,
  });

  const mineAccount = scope === 'mine' && accountId ? accountId : null;
  if (heldFor !== mineAccount) {
    setHeldFor(mineAccount);
    setHeldIds(null);
    setHeldComplete(true);
    setHoldingsFailed(false);
    setHeldNextPage(0);
  }
  const holdingsReady =
    scope !== 'mine' || !accountId || heldIds !== null || holdingsFailed;
  const scan = useMemo<EventScan>(
    () => ({
      query: debouncedQuery,
      styleId,
      placeId,
      hostId: scope === 'mine' && accountId ? accountId : null,
      heldCollectionIds: scope === 'mine' && !holdingsFailed ? heldIds : null,
    }),
    [
      accountId,
      debouncedQuery,
      heldIds,
      holdingsFailed,
      placeId,
      scope,
      styleId,
    ]
  );
  const narrowed = eventScanActive(scan);
  const listFiltered = Boolean(debouncedQuery || styleId || placeId);
  // Items only — lens stays the last committed All/Mine+filter seat so
  // load() can tell search refine (soft) from scope/filter hop (cold).
  leaveRef.current = {
    ...leaveRef.current,
    items,
    seen,
    hasMore,
  };

  useEffect(() => {
    const q = debouncedQuery;
    if (pushedSearchRef.current === q) return;
    pushedSearchRef.current = q;
    router.replace(eventsPath({ q: q || null }), { scroll: false });
  }, [debouncedQuery, router]);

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
    const locationQ =
      new URLSearchParams(window.location.search).get('q')?.trim() ?? '';
    if (
      locationQ === initialQuery.trim() &&
      locationQ !== pushedSearchRef.current
    ) {
      pushedSearchRef.current = locationQ;
      replaceSearch(locationQ);
    }
  }, [initialQuery, replaceSearch]);

  const fetchTicketPage = useCallback(
    (offset: number) =>
      fetchDropsPage({
        sort: 'new',
        mediumKind: 'ticket',
        // Keep client scan for place/style-in-query; indexer search would
        // drop those rows. Text still narrows via eventMatchesScan.
        limit: PAGE_SIZE,
        offset,
      }),
    []
  );

  const load = useCallback(
    async (offset: number, replace: boolean) => {
      const gen = replace ? ++reloadGenRef.current : reloadGenRef.current;
      const nextLens = `${scope}|${styleId ?? ''}|${placeId ?? ''}`;
      const leave = leaveRef.current;
      // Same All/Mine + style/place lens: soft refresh (search refine included).
      // First paint / lens hop: cold skeleton.
      const softReplace =
        replace && leave.lens === nextLens && hasCatalogPaintedRef.current;
      if (replace) {
        leaveRef.current = { ...leaveRef.current, lens: nextLens };
      }
      if (!holdingsReady) {
        if (replace && gen === reloadGenRef.current) {
          setFailed(false);
          setLoadMoreFailed(false);
          if (softReplace) {
            setRefreshing(true);
            setLoading(false);
          } else {
            hasCatalogPaintedRef.current = false;
            setItems([]);
            setSeen([]);
            setNextOffset(0);
            setHasMore(false);
            setRefreshing(false);
            setLoading(true);
          }
        }
        return;
      }
      if (replace) {
        setFailed(false);
        setLoadMoreFailed(false);
        if (softReplace) {
          setRefreshing(true);
          setLoading(false);
        } else {
          hasCatalogPaintedRef.current = false;
          setItems([]);
          setSeen([]);
          setHasMore(false);
          setRefreshing(false);
          setLoading(true);
        }
      } else {
        setLoadMoreFailed(false);
        setLoading(true);
      }
      if (scope === 'mine' && !accountId) {
        if (gen !== reloadGenRef.current) return;
        setItems([]);
        setSeen([]);
        setNextOffset(0);
        setHasMore(false);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      try {
        if (!narrowed) {
          const page = await fetchTicketPage(offset);
          if (gen !== reloadGenRef.current) return;
          setItems((prev) => (replace ? page.items : [...prev, ...page.items]));
          setSeen((prev) => (replace ? page.items : [...prev, ...page.items]));
          setNextOffset(offset + page.items.length);
          setHasMore(page.hasMore);
        } else {
          const result = await scanTicketEvents({
            fetchPage: fetchTicketPage,
            startOffset: offset,
            need: PAGE_SIZE,
            pageSize: PAGE_SIZE,
            match: (item) => eventMatchesScan(item, scan),
          });
          if (gen !== reloadGenRef.current) return;
          setItems((prev) =>
            replace ? result.matches : [...prev, ...result.matches]
          );
          setSeen((prev) =>
            replace ? result.seen : [...prev, ...result.seen]
          );
          setNextOffset(result.nextOffset);
          setHasMore(result.hasMore);
        }
        setNowMs(Date.now());
        hasCatalogPaintedRef.current = true;
      } catch {
        if (gen !== reloadGenRef.current) return;
        if (replace) setFailed(true);
        else setLoadMoreFailed(true);
      } finally {
        if (gen === reloadGenRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      accountId,
      fetchTicketPage,
      holdingsReady,
      narrowed,
      placeId,
      scan,
      scope,
      styleId,
    ]
  );

  useEffect(() => {
    if (scope !== 'mine' || !accountId) return;
    const gen = ++holdingsGenRef.current;
    setHoldingsFailed(false);
    void loadHeldCollectionIds(accountId)
      .then((result) => {
        if (gen !== holdingsGenRef.current) return;
        setHeldIds(result.ids);
        setHeldComplete(result.complete);
        setHeldNextPage(result.nextPage);
      })
      .catch(() => {
        if (gen !== holdingsGenRef.current) return;
        setHoldingsFailed(true);
      });
    return () => {
      holdingsGenRef.current += 1;
    };
  }, [accountId, holdingsAttempt, scope]);

  const loadRestOfHoldings = useCallback(() => {
    if (!accountId) return;
    const gen = holdingsGenRef.current;
    const into = new Set(heldIds ?? []);
    setHoldingsFailed(false);
    void loadHeldCollectionIds(accountId, { startPage: heldNextPage, into })
      .then((result) => {
        if (gen !== holdingsGenRef.current) return;
        setHeldIds(result.ids);
        setHeldComplete(result.complete);
        setHeldNextPage(result.nextPage);
      })
      .catch(() => {
        if (gen !== holdingsGenRef.current) return;
        setHoldingsFailed(true);
      });
  }, [accountId, heldIds, heldNextPage]);

  useEffect(() => {
    void load(0, true);
  }, [load, reloadKey]);

  const loadNext = useCallback(() => {
    if (loadingMoreRef.current || loading) return;
    loadingMoreRef.current = true;
    void load(nextOffset, false).finally(() => {
      loadingMoreRef.current = false;
    });
  }, [load, loading, nextOffset]);

  const places = useMemo(() => eventPlaceChoices(seen), [seen]);
  const grouped = groupEvents(items, nowMs);
  const goingIds = grouped.upcoming
    .filter((item) => item.mintedCount > 0)
    .map((item) => item.collectionId);
  const nowIds = grouped.now.map((item) => item.collectionId);
  const pastIds = grouped.past.map((item) => item.collectionId);
  const holderRosters = useEventHolderRosters(goingIds);
  const inRosters = useEventCheckInRosters(nowIds, 20_000);
  const attendedRosters = useEventCheckInRosters(pastIds);
  const guestRosters = useMemo(
    () => ({
      holders: holderRosters,
      inNow: inRosters,
      attended: attendedRosters,
    }),
    [attendedRosters, holderRosters, inRosters]
  );

  const onOwnerManaged = useCallback(
    (id: string, change: 'paused' | 'resumed' | 'deleted') => {
      if (change === 'deleted' || change === 'paused') {
        setItems((current) => current.filter((row) => row.collectionId !== id));
        setSeen((current) => current.filter((row) => row.collectionId !== id));
        return;
      }
      setItems((current) =>
        current.map((row) =>
          row.collectionId === id ? { ...row, status: 'live' as const } : row
        )
      );
    },
    []
  );

  const openGuests = useCallback(
    (item: DropDiscoveryItem, kind: EventGuestKind) => {
      setGuestSheet({
        collectionId: item.collectionId,
        title: item.title,
        kind,
        sold: item.mintedCount,
        voice: passStaffVoice(item.mediumKind),
      });
    },
    []
  );
  const filterLabel = [
    styleId ? eventStyleLabel(styleId) : null,
    placeId ? places.find((place) => place.id === placeId)?.label : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const searching = query.trim().length > 0;
  const searchDraftSettled = !searching || query.trim() === debouncedQuery;
  const needsConnect = scope === 'mine' && !isConnected;
  const catalogPending =
    hasMore && items.length === 0 && !failed && !needsConnect && !refreshing;
  const showAppendPending = loading && items.length > 0 && !failed;
  // Looking only after debounce while fetch is in flight on an empty seat.
  const showLooking =
    searching &&
    searchDraftSettled &&
    !failed &&
    items.length === 0 &&
    (loading || refreshing);
  const showCatalogEmpty =
    !failed &&
    !needsConnect &&
    items.length === 0 &&
    !showLooking &&
    (searching
      ? !searchDraftSettled || (!loading && !refreshing)
      : !loading && !refreshing);
  const clearSearch = useCallback(() => {
    setSearchDraft('');
  }, [setSearchDraft]);
  const clearFilters = useCallback(() => {
    setStyleId(null);
    setPlaceId(null);
  }, []);
  const catalogErrorMessage =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? emptyCopy.youreOffline
      : searching
        ? emptyCopy.couldntSearch
        : "Couldn't load events.";

  useEffect(() => {
    if (!catalogPending || loading || loadMoreFailed || failed) return;
    const id = window.setTimeout(() => {
      loadNext();
    }, 0);
    return () => window.clearTimeout(id);
  }, [catalogPending, failed, loadMoreFailed, loadNext, loading]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled:
      hasMore &&
      items.length > 0 &&
      !loading &&
      !failed &&
      !loadMoreFailed &&
      !needsConnect,
    onIntersect: loadNext,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  return (
    <OsAppScreen
      title="Events"
      compactChrome
      glassChrome
      scrollTuck="search"
      dockBack
      leading={null}
      backFallbackHref={APP_HOME_PATH}
      scrollRootRef={scrollRootRef}
      heading={
        <OsAppChromeNavSearch
          value={query}
          onValueChange={setSearchDraft}
          onFocus={onSearchFocus}
          onBlur={onSearchBlur}
          placeholder="Search events"
          clearAriaLabel="Clear search"
          ariaLabel="Search events"
          idleClassName="discover-nav-search-field"
          leadingIcon={
            <CalendarFillIcon className="search-field-icon" aria-hidden />
          }
        />
      }
      actions={
        <OsRowAction className="os-header-commit" href={APP_EVENTS_NEW_PATH}>
          New event
        </OsRowAction>
      }
      toolbar={
        <OsAppChromeToolbarRail className="market-listing-toolbar">
          <div className="market-listing-filter-stack os-scrollbar-none">
            <OsChipRail
              className="market-listing-filters"
              ariaLabel="Event list"
              value={scope}
              onValueChange={setScope}
              items={[
                { id: 'all', label: 'All' },
                { id: 'mine', label: 'My events' },
              ]}
            />
          </div>
          <div className="standing-view-menu market-listing-sort-menu">
            <button
              type="button"
              className={`${osFloatingPanelTriggerClassName}${
                sheetOpen ? ' is-open' : ''
              }`}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              aria-label={filterLabel ? `Filter, ${filterLabel}` : 'Filter'}
              onClick={() => setSheetOpen(true)}
            >
              <span className={osFloatingPanelTriggerLabelClassName}>
                {filterLabel || 'Filter'}
              </span>
              <span className={osFloatingPanelTriggerMetaClassName}>
                <ChevronDownIcon
                  className={`${osFloatingPanelTriggerChevronClassName}${
                    sheetOpen ? ' is-open' : ''
                  }`}
                  aria-hidden
                />
              </span>
            </button>
          </div>
        </OsAppChromeToolbarRail>
      }
    >
      <div className="drops-screen-body">
        <div aria-hidden className="os-chrome-glass" />
        <div className={DROPS_INDEX_PAGE_CLASS}>
          {scope === 'mine' && holdingsFailed ? (
            <OsChromeListAlert
              message="Couldn’t load your tickets."
              retryLabel="Retry"
              onRetry={() => setHoldingsAttempt((value) => value + 1)}
            />
          ) : null}
          {scope === 'mine' &&
          !holdingsFailed &&
          heldIds !== null &&
          !heldComplete ? (
            <OsChromeListAlert
              message="Some tickets didn’t load."
              retryLabel="Load the rest"
              onRetry={loadRestOfHoldings}
            />
          ) : null}
          {failed ? (
            <ListLoadError
              message={catalogErrorMessage}
              retryLabel="Retry"
              onRetry={() => setReloadKey((value) => value + 1)}
            />
          ) : (loading && items.length === 0 && !refreshing) ||
            catalogPending ? (
            <MarketListSkeleton rows={6} variant="drops" />
          ) : needsConnect || showLooking || showCatalogEmpty ? (
            <OsPageBodyAppear>
              {needsConnect ? (
                <p className="market-section-title">
                  Connect to see your events.
                </p>
              ) : showLooking ? (
                <CatalogStatusLine>
                  {emptyCopy.lookingForMatches}
                </CatalogStatusLine>
              ) : showCatalogEmpty && listFiltered ? (
                <>
                  <CatalogStatusLine>
                    {searching
                      ? emptyCopy.noMatches
                      : emptyCopy.noMatchesForFilters}
                  </CatalogStatusLine>
                  <div className="standing-panel-empty-actions">
                    {searching ? (
                      <OsEmptyAction onClick={clearSearch}>
                        Clear search
                      </OsEmptyAction>
                    ) : null}
                    {styleId || placeId ? (
                      <OsEmptyAction onClick={clearFilters}>
                        Clear filter
                      </OsEmptyAction>
                    ) : null}
                  </div>
                </>
              ) : showCatalogEmpty ? (
                <p className="market-section-title">
                  No events yet.{' '}
                  <Link href={APP_EVENTS_NEW_PATH} scroll={false}>
                    New event
                  </Link>
                </p>
              ) : null}
            </OsPageBodyAppear>
          ) : (
            <>
              {EVENT_WINDOW_ORDER.map((window) => {
                const rows = grouped[window];
                if (rows.length === 0) return null;
                return (
                  <section
                    key={window}
                    className={`market-section${
                      refreshing ? ' drops-catalog--refreshing' : ''
                    }`}
                    aria-labelledby={`events-${window}`}
                    aria-busy={refreshing || undefined}
                  >
                    <h2
                      id={`events-${window}`}
                      className="market-section-title"
                    >
                      {eventWindowLabel(window)}
                    </h2>
                    <EventsWindowedList
                      rows={rows}
                      renderRow={(item) => {
                        const kind = eventRowGuestKind(item, window, nowMs);
                        return (
                          <EventRow
                            item={item}
                            nowMs={nowMs}
                            window={window}
                            guestCount={resolveEventGuestCount(kind, {
                              mintedCount: item.mintedCount,
                              roster: eventGuestRoster(
                                kind,
                                item.collectionId,
                                guestRosters
                              ),
                            })}
                            onGuests={openGuests}
                            saved={viewerSaved(item.collectionId)}
                            savePending={isSavePending(item.collectionId)}
                            onToggleSave={() => {
                              void toggleSave(item.collectionId);
                            }}
                            onOwnerManaged={(change) =>
                              onOwnerManaged(item.collectionId, change)
                            }
                          />
                        );
                      }}
                    />
                  </section>
                );
              })}
            </>
          )}
          {showAppendPending ? (
            <div className="list-append-pending">
              <PulsingDots size="sm" label="Loading more" />
            </div>
          ) : null}
          {loadMoreFailed ? (
            <OsChromeListAlert
              message="Couldn’t load more."
              retryLabel="Retry"
              onRetry={loadNext}
            />
          ) : null}
          {hasMore && !loadMoreFailed ? (
            <div
              ref={loadMoreRef}
              className="standing-panel-sentinel"
              aria-hidden
            />
          ) : null}
        </div>
      </div>
      <EventGuestsSheet
        open={guestSheet != null}
        onClose={() => setGuestSheet(null)}
        collectionId={guestSheet?.collectionId ?? ''}
        title={guestSheet?.title ?? ''}
        kind={guestSheet?.kind ?? 'going'}
        sold={guestSheet?.sold ?? null}
        voice={guestSheet?.voice ?? 'admit'}
      />
      <ActionDrawer
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onClosed={() => setSheetOpen(false)}
        label="Filter"
        closeAriaLabel="Close filter"
        endAccessory={
          styleId || placeId ? (
            <button
              type="button"
              className="market-filter-clear"
              onClick={() => {
                setStyleId(null);
                setPlaceId(null);
              }}
            >
              Clear
            </button>
          ) : null
        }
        panelClassName="market-filter-sheet-panel"
        bodyClassName="market-filter-sheet-body"
        footer={
          <div className="market-filter-sheet-footer">
            <OsSheetActions layout="stack" tone="frosted-primary" borderless>
              <OsSheetAction
                type="button"
                variant="primary"
                ready
                onClick={() => setSheetOpen(false)}
              >
                Show events
              </OsSheetAction>
            </OsSheetActions>
          </div>
        }
      >
        <p className="market-section-title">{dropFacetFieldLabel('ticket')}</p>
        <OsChipRail
          ariaLabel={dropFacetFieldLabel('ticket')}
          value={styleId ?? 'all'}
          onValueChange={(next) => setStyleId(next === 'all' ? null : next)}
          items={[
            { id: 'all', label: 'All' },
            ...TICKET_EVENT_SUGGESTIONS.map((entry) => ({
              id: entry.id,
              label: entry.label,
            })),
          ]}
        />
        {places.length > 0 ? (
          <>
            <p className="market-section-title">Location</p>
            <OsChipRail
              ariaLabel="Event location"
              value={placeId ?? 'all'}
              onValueChange={(next) => setPlaceId(next === 'all' ? null : next)}
              items={[
                { id: 'all', label: 'All' },
                ...places.map((place) => ({
                  id: place.id,
                  label: place.label,
                })),
              ]}
            />
          </>
        ) : null}
      </ActionDrawer>
    </OsAppScreen>
  );
}
