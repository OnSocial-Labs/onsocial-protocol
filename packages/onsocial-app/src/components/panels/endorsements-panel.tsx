'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  useEndorsementsToolbarSlot,
  usePublishEndorsementsHeaderActions,
} from '@/components/overlay/endorsements-overlay-frame';
import type {
  EndorseExistingDraft,
  EndorsementPanelItem,
  EndorsementsMode,
  EndorsementsModePageResponse,
  EndorsementsPanelResponse,
} from '@/lib/endorsements-panel-data';
import { ENDORSEMENTS_PAGE_SIZE } from '@/lib/endorsements-panel-data';
import {
  EndorseComposeSheet,
  type EndorseComposeIntent,
} from '@/components/panels/endorse-compose-sheet';
import {
  EndorsementListRow,
  EndorsementListSkeleton,
} from '@/components/panels/endorsement-list-row';
import { profileAvatarPriorityForIndex } from '@onsocial/ui';
import { EndorsementFocusSheet } from '@/components/panels/endorsement-focus-sheet';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { DiscoverProfilesLink } from '@/components/panels/standing-discover-link';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  ChoiceDrawerMenu,
  Divider,
  PulsingDots,
  SearchField,
  osFloatingPanelCountClassName,
  type ChoiceOption,
} from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { accountIdsEqual } from '@/lib/account-match';
import { isBlockEitherWay } from '@/lib/viewer-mute-block-filter';
import { buildEndorsementEmptyState } from '@/lib/endorsement-empty-state';
import { endorsementRowMatchesQuery } from '@/lib/endorsement-display';
import { matchEndorsementFocusItem } from '@/lib/endorsement-focus';
import { endorsementsPath } from '@/lib/overlay-routes';
import { formatProfileCount } from '@/lib/profile-social-standings';
import { PROFILE_SEARCH_MAX_QUERY_LENGTH } from '@/lib/profile-account-search';
import { usePortfolioProfileSeed } from '@/contexts/portfolio-profile-seed-context';
import { displayName } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import { replaceBrowserUrl } from '@/lib/sync-browser-url-query';
import { getGlobalViewerEndorsementLedger } from '@/lib/viewer-endorsement-global';
import { derivePortfolioEndorsementCounts } from '@/lib/viewer-endorsement-ledger';
import type { ResolvedMood } from '@/lib/moods/types';

interface EndorsementsPanelProps {
  accountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  mood?: ResolvedMood | null;
  initial?: EndorsementsPanelResponse | null;
  /** Soft-nav `?mode=given` from face signals / shared overlay URLs. */
  initialMode?: EndorsementsMode;
}

type ComposeSession = {
  targetAccountId: string;
  targetName: string | null;
  targetAvatarUrl: string | null;
  intent: EndorseComposeIntent;
  existing: EndorseExistingDraft | null;
};

async function fetchEndorsementsBundle(
  accountId: string
): Promise<EndorsementsPanelResponse> {
  const response = await fetch(
    `/api/profile/endorsements?accountId=${encodeURIComponent(accountId)}`,
    { cache: 'no-store' }
  );
  const body = (await response.json().catch(() => null)) as
    | (Partial<EndorsementsPanelResponse> & {
        error?: string;
        detail?: string;
      })
    | null;

  if (!response.ok) {
    throw new Error(
      body?.detail ?? body?.error ?? 'Could not load endorsements.'
    );
  }

  return {
    accountId: body?.accountId ?? accountId,
    counts: body?.counts ?? { received: 0, given: 0 },
    received: body?.received ?? [],
    given: body?.given ?? [],
    receivedHasMore: Boolean(body?.receivedHasMore),
    givenHasMore: Boolean(body?.givenHasMore),
  };
}

async function fetchEndorsementsModePage(
  accountId: string,
  mode: EndorsementsMode,
  offset: number
): Promise<EndorsementsModePageResponse> {
  const params = new URLSearchParams({
    accountId,
    mode,
    offset: String(offset),
    limit: String(ENDORSEMENTS_PAGE_SIZE),
  });
  const response = await fetch(`/api/profile/endorsements?${params}`, {
    cache: 'no-store',
  });
  const body = (await response.json().catch(() => null)) as
    | (Partial<EndorsementsModePageResponse> & {
        error?: string;
        detail?: string;
      })
    | null;

  if (!response.ok) {
    throw new Error(
      body?.detail ?? body?.error ?? 'Could not load more endorsements.'
    );
  }

  return {
    accountId: body?.accountId ?? accountId,
    mode: body?.mode ?? mode,
    counts: body?.counts ?? { received: 0, given: 0 },
    items: body?.items ?? [],
    hasMore: Boolean(body?.hasMore),
    nextOffset: body?.nextOffset ?? null,
  };
}

function rowKey(item: EndorsementPanelItem): string {
  return `${item.issuer}:${item.target}:${item.topic ?? ''}:${item.blockHeight}`;
}

/** Identity + topic rows run a little taller than the 76px standing row. */
const ENDORSEMENT_ROW_ESTIMATE_PX = 96;

function EndorsementCountBadge({ count }: { count: number }) {
  return (
    <span
      className={`${osFloatingPanelCountClassName}${
        count === 0 ? ' is-zero' : ''
      }`}
    >
      {formatProfileCount(count)}
    </span>
  );
}

export function EndorsementsPanel({
  accountId,
  profileName = null,
  avatarUrl = null,
  mood = null,
  initial = null,
  initialMode = 'received',
}: EndorsementsPanelProps) {
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const {
    viewerEndorsed,
    apiViewerEndorsed,
    apiViewerEndorsementTopics,
    isLoading: relationshipLoading,
  } = useViewerRelationship(accountId);
  const {
    endorsementSyncVersion,
    isEndorsePendingForTarget,
    deriveEndorsementItems,
    reconcileEndorsementListFromFetch,
    shouldFreshFetchEndorsementListFor,
  } = useViewerEndorsement(accountId);
  const endorsePending = isEndorsePendingForTarget(accountId);
  const endorseBlocked = isBlockEitherWay(accountId);
  const [mode, setMode] = useState<EndorsementsMode>(initialMode);
  const [query, setQuery] = useState('');
  const [data, setData] = useState<EndorsementsPanelResponse | null>(
    () => initial
  );
  const [loading, setLoading] = useState(() => !initial);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveListError, setLiveListError] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeSession, setComposeSession] = useState<ComposeSession | null>(
    null
  );
  const [focusOpen, setFocusOpen] = useState(false);
  const [focusItem, setFocusItem] = useState<EndorsementPanelItem | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadIdRef = useRef(0);

  const isSelf =
    Boolean(viewerAccountId) && accountIdsEqual(viewerAccountId!, accountId);
  const seed = usePortfolioProfileSeed(accountId);
  const label = displayName(
    accountId,
    profileName ?? seed?.displayName ?? undefined
  );
  const emptyState = buildEndorsementEmptyState({
    mode,
    isSelf,
    displayName: label,
    viewerEndorsed,
  });

  const endorsementsErrorMessage = useCallback((fallback: string) => {
    return emptyCopyWhenOffline(fallback);
  }, []);

  const load = useCallback(
    async (opts?: { soft?: boolean }) => {
      const soft = Boolean(opts?.soft);
      const loadId = ++loadIdRef.current;
      if (soft) {
        setRefreshing(true);
        setLiveListError(null);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const next = await fetchEndorsementsBundle(accountId);
        if (loadIdRef.current !== loadId) return;
        reconcileEndorsementListFromFetch(
          [...next.received, ...next.given],
          viewerAccountId ?? null
        );
        setData(next);
        setLiveListError(null);
        setError(null);
      } catch (cause) {
        if (loadIdRef.current !== loadId) return;
        const message = endorsementsErrorMessage(
          cause instanceof Error
            ? cause.message
            : 'Could not load endorsements.'
        );
        if (soft) {
          setLiveListError(message);
        } else {
          setError(message);
        }
      } finally {
        if (loadIdRef.current === loadId) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      accountId,
      endorsementsErrorMessage,
      reconcileEndorsementListFromFetch,
      viewerAccountId,
    ]
  );

  useEffect(() => {
    // SSR / soft-open seed for this account — paint it; skip the immediate
    // soft refetch. Mutate + ledger timers still call load({ soft: true }).
    if (initial && initial.accountId === accountId) {
      setData(initial);
      setLoading(false);
      setError(null);
      return;
    }
    void load({ soft: false });
  }, [accountId, initial, load]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setQuery('');
  }, [accountId]);

  const selectMode = useCallback(
    (next: EndorsementsMode) => {
      if (next === mode) return;
      setMode(next);
      setLoadMoreError(null);
      replaceBrowserUrl(endorsementsPath(accountId, { mode: next }));
    },
    [accountId, mode]
  );

  useEffect(() => {
    if (
      !shouldFreshFetchEndorsementListFor(
        accountId,
        viewerAccountId ?? null,
        mode
      )
    ) {
      return;
    }
    const timers = [2_000, 5_000].map((delay) =>
      window.setTimeout(() => {
        void load({ soft: true });
      }, delay)
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [
    accountId,
    endorsementSyncVersion,
    load,
    mode,
    shouldFreshFetchEndorsementListFor,
    viewerAccountId,
  ]);

  const apiItems =
    mode === 'received' ? (data?.received ?? []) : (data?.given ?? []);
  const derivedList = deriveEndorsementItems(
    apiItems,
    mode,
    viewerAccountId ?? null
  );
  const items = derivedList.items;
  const hasMore =
    mode === 'received'
      ? Boolean(data?.receivedHasMore)
      : Boolean(data?.givenHasMore);
  const adjustedCounts = derivePortfolioEndorsementCounts({
    pageAccountId: accountId,
    viewerAccountId: viewerAccountId ?? null,
    counts: data?.counts ?? { received: 0, given: 0 },
    apiViewerEndorsed,
    apiViewerEndorsementTopics,
    viewerItems: [...(data?.received ?? []), ...(data?.given ?? [])],
    ledger: getGlobalViewerEndorsementLedger(),
    relationshipKnown: isSelf || !relationshipLoading,
  });
  void endorsementSyncVersion;
  const receivedCount = adjustedCounts.received;
  const givenCount = adjustedCounts.given;
  const visibleItems = useMemo(() => {
    const needle = query.trim();
    if (!needle) return items;
    return items.filter((item) =>
      endorsementRowMatchesQuery(item, mode, needle)
    );
  }, [items, mode, query]);
  const searching = query.trim().length > 0;
  const clearSearch = useCallback(() => {
    setQuery('');
  }, []);

  const listRef = useRef<HTMLDivElement>(null);
  const itemKeys = useMemo(() => visibleItems.map(rowKey), [visibleItems]);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys: itemKeys,
      hostRef: listRef,
      anchorQuery: SECONDARY_ANCHOR_QUERY,
      estimate: ENDORSEMENT_ROW_ESTIMATE_PX,
    });

  useEffect(() => {
    if (!focusOpen || !focusItem) return;
    const next = matchEndorsementFocusItem(
      [...(data?.received ?? []), ...(data?.given ?? [])],
      {
        id: typeof focusItem.id === 'string' ? focusItem.id : null,
        issuer: focusItem.issuer,
        topic: focusItem.topic ?? null,
      }
    );
    if (next && next !== focusItem) setFocusItem(next);
  }, [data, focusItem, focusOpen]);

  const loadMore = useCallback(async () => {
    if (!data || loading || loadingMore || !hasMore) return;
    const loadId = ++loadIdRef.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await fetchEndorsementsModePage(
        accountId,
        mode,
        apiItems.length
      );
      if (loadIdRef.current !== loadId) return;
      reconcileEndorsementListFromFetch(page.items, viewerAccountId ?? null);
      setData((prev) => {
        if (!prev) return prev;
        return mode === 'received'
          ? {
              ...prev,
              counts: page.counts,
              received: [...prev.received, ...page.items],
              receivedHasMore: page.hasMore,
            }
          : {
              ...prev,
              counts: page.counts,
              given: [...prev.given, ...page.items],
              givenHasMore: page.hasMore,
            };
      });
    } catch (cause) {
      if (loadIdRef.current !== loadId) return;
      setLoadMoreError(
        endorsementsErrorMessage(
          cause instanceof Error
            ? cause.message
            : 'Could not load more endorsements.'
        )
      );
    } finally {
      if (loadIdRef.current === loadId) {
        setLoadingMore(false);
      }
    }
  }, [
    accountId,
    apiItems.length,
    data,
    endorsementsErrorMessage,
    hasMore,
    loading,
    loadingMore,
    mode,
    reconcileEndorsementListFromFetch,
    viewerAccountId,
  ]);

  useInfiniteScrollSentinel({
    sentinelRef: loadMoreRef,
    enabled:
      hasMore &&
      !loading &&
      !loadingMore &&
      !error &&
      !loadMoreError &&
      (items.length > 0 || searching),
    onIntersect: () => {
      void loadMore();
    },
  });

  function openCompose(session: ComposeSession) {
    setComposeSession(session);
    setComposeOpen(true);
  }

  function handleEndorseClick() {
    if (endorsePending) return;
    if (endorseBlocked) {
      setTxResult({
        type: 'error',
        msg: 'Unblock to endorse.',
      });
      return;
    }
    openCompose({
      targetAccountId: accountId,
      targetName: profileName,
      targetAvatarUrl: avatarUrl,
      intent: viewerEndorsed ? 'auto' : 'create',
      existing: null,
    });
  }

  function handleAddTopic() {
    if (endorsePending) return;
    if (endorseBlocked) {
      setTxResult({
        type: 'error',
        msg: 'Unblock to endorse.',
      });
      return;
    }
    openCompose({
      targetAccountId: accountId,
      targetName: profileName,
      targetAvatarUrl: avatarUrl,
      intent: 'create',
      existing: null,
    });
  }

  usePublishEndorsementsHeaderActions({
    show: !isSelf,
    endorsed: isConnected && viewerEndorsed,
    pending: endorsePending,
    blocked: endorseBlocked,
    label,
    showAddTopic: isConnected && viewerEndorsed && !endorseBlocked,
    onEndorse: handleEndorseClick,
    onAddTopic: handleAddTopic,
  });

  const listOptions: ChoiceOption<EndorsementsMode>[] = [
    {
      value: 'received',
      label: 'Received',
      leading: <EndorsementCountBadge count={receivedCount} />,
    },
    {
      value: 'given',
      label: 'Given',
      leading: <EndorsementCountBadge count={givenCount} />,
    },
  ];

  const toolbarSlot = useEndorsementsToolbarSlot();
  const toolbar = (
    <div className="standing-list-toolbar">
      <ChoiceDrawerMenu
        label="Endorsements"
        value={mode}
        options={listOptions}
        onChange={selectMode}
        triggerMeta={
          <EndorsementCountBadge
            count={mode === 'received' ? receivedCount : givenCount}
          />
        }
        className="standing-view-menu"
        zIndex={SHEET_Z.nested}
      />
      <SearchField
        value={query}
        onValueChange={setQuery}
        placeholder="Search"
        maxLength={PROFILE_SEARCH_MAX_QUERY_LENGTH}
        clearAriaLabel="Clear endorsement search"
        ariaLabel="Search endorsements"
        chrome="floating-panel"
        className="standing-list-toolbar-search"
      />
    </div>
  );

  const listHasRows = items.length > 0;

  return (
    <div className="endorsements-panel">
      {toolbarSlot ? createPortal(toolbar, toolbarSlot) : toolbar}

      {liveListError && listHasRows ? (
        <OsChromeListAlert
          message={liveListError}
          onRetry={() => void load({ soft: true })}
        />
      ) : null}

      {loading && !listHasRows ? (
        <EndorsementListSkeleton />
      ) : error && !listHasRows ? (
        <ListLoadError message={error} onRetry={() => void load()} />
      ) : (
        <div
          className={`standing-panel-body${
            refreshing && listHasRows ? ' is-refreshing' : ''
          }`}
        >
          {visibleItems.length === 0 && searching && hasMore ? (
            <div className="endorsements-load-more-error">
              <div className="list-append-pending">
                <PulsingDots size="sm" label="Loading more" />
              </div>
              <div ref={loadMoreRef} className="endorsements-load-more" />
            </div>
          ) : visibleItems.length === 0 ? (
            <OsPageBodyAppear>
              <div
                className={`standing-panel-empty-block${
                  searching ? ' is-search' : ''
                }`}
              >
                <div className="standing-panel-empty-state">
                  <p className="standing-panel-empty-primary">
                    {searching ? emptyCopy.noMatches : emptyState.primary}
                  </p>
                  {!searching && emptyState.secondary ? (
                    <p className="standing-panel-empty-secondary">
                      {emptyState.secondary}
                    </p>
                  ) : null}
                  {searching ? (
                    <div className="standing-panel-empty-actions">
                      <OsEmptyAction onClick={clearSearch}>
                        Clear search
                      </OsEmptyAction>
                    </div>
                  ) : null}
                  {!searching && emptyState.showDiscover ? (
                    <div className="standing-panel-empty-actions">
                      <DiscoverProfilesLink
                        tab="profiles"
                        ariaLabel="Discover profiles to endorse"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </OsPageBodyAppear>
          ) : (
            <div ref={listRef} className="standing-list endorsement-list">
              {windowed && topSpacer > 0 ? (
                <div
                  style={{ height: topSpacer }}
                  aria-hidden="true"
                  data-feed-window-spacer="top"
                />
              ) : null}
              {visibleItems.slice(start, end).map((item, index) => (
                <div
                  key={rowKey(item)}
                  ref={registerRow(rowKey(item))}
                  data-secondary-key={rowKey(item)}
                >
                  {start + index > 0 ? <Divider variant="item" /> : null}
                  <EndorsementListRow
                    item={item}
                    pageAccountId={accountId}
                    mode={mode}
                    priority={profileAvatarPriorityForIndex(start + index)}
                    onOpen={() => {
                      setFocusItem(item);
                      setFocusOpen(true);
                    }}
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
              <div ref={loadMoreRef} className="endorsements-load-more" />
              {loadingMore ? (
                <div className="list-append-pending">
                  <PulsingDots size="sm" label="Loading more" />
                </div>
              ) : loadMoreError ? (
                <div className="endorsements-load-more-error">
                  <p className="endorsements-loading-more">{loadMoreError}</p>
                  <OsEmptyAction onClick={() => void loadMore()}>
                    Retry
                  </OsEmptyAction>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      <EndorseComposeSheet
        open={composeOpen}
        pageAccountId={composeSession?.targetAccountId ?? accountId}
        profileName={composeSession?.targetName ?? profileName}
        avatarUrl={composeSession?.targetAvatarUrl ?? avatarUrl}
        mood={
          composeSession &&
          !accountIdsEqual(composeSession.targetAccountId, accountId)
            ? null
            : mood
        }
        intent={composeSession?.intent ?? 'create'}
        existing={composeSession?.existing ?? null}
        onOpenChange={(next) => {
          setComposeOpen(next);
          if (!next) setComposeSession(null);
        }}
        onSuccess={() => void load({ soft: true })}
      />

      <EndorsementFocusSheet
        open={focusOpen}
        item={focusItem}
        pageAccountId={accountId}
        mood={mood}
        zIndex={SHEET_Z.nested}
        onOpenChange={(next) => {
          setFocusOpen(next);
          if (!next) setFocusItem(null);
        }}
        onSuccess={() => void load({ soft: true })}
      />
    </div>
  );
}
