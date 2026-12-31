'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useSearchDraft } from '@/hooks/use-search-draft';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import {
  getGlobalViewerBlockLedgerVersion,
  subscribeGlobalViewerBlockLedger,
} from '@/lib/viewer-block-global';
import {
  getGlobalViewerMuteLedgerVersion,
  subscribeGlobalViewerMuteLedger,
} from '@/lib/viewer-mute-global';
import { filterHiddenAuthors } from '@/lib/viewer-mute-block-filter';
import { buildDiscoverEmptyState } from '@/lib/discover-empty-state';
import {
  discoverPeopleSearchQuery,
  isDiscoverPeopleSearchActive,
} from '@/features/discover/discover-omni-search';
import {
  applyDiscoverTabParam,
  discoverTabForQueryDraft,
  discoverTopicFilterPrefix,
  DISCOVER_TAB_QUERY_KEY,
  isDiscoverProfilesTab,
  parseDiscoverTab,
  type DiscoverTab,
} from '@/features/discover/discover-tabs';
import { historyHasPlaceLayer } from '@/lib/place-history';
import {
  buildDiscoverListSummary,
  formatDiscoverSubtitle,
} from '@/lib/discover-list-summary';
import {
  readDiscoverTabScroll,
  readElementScrollTop,
  rememberDiscoverTabScroll,
  type DiscoverTabScrollMap,
} from '@/lib/discover-tab-scroll';
import {
  createListScrollMemory,
  resetListScrollMemory,
  scrollLineOnLeave,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import {
  emptyDiscoverFaceCounts,
  type DiscoverFaceCounts,
  type DiscoverFaceFilter,
} from '@onsocial/sdk';
import {
  applyDiscoverFilterParams,
  discoverProfileToProfileListAccount,
  parseDiscoverProfileFilters,
  type DiscoverProfileSummary,
  type DiscoverProfilesResponse,
} from '@/lib/discover-profiles';
import {
  profileListAccountToStandingSummary,
  type ProfileListAccount,
} from '@/lib/profile-list-account';
import { normalizeProfileSearchQuery } from '@/lib/profile-account-search';
import { isDiscoverListCacheDisplayReady } from '@/lib/profile-list-display';
import {
  discoverListCacheKey,
  fetchDiscoverListPage,
  readDiscoverListCache,
  writeDiscoverListCache,
} from '@/lib/discover-list-cache';
import {
  discoverListSessionKey,
  readDiscoverListSession,
  writeDiscoverListSession,
} from '@/lib/discover-list-session';
import {
  noteDiscoverTabPop,
  noteDiscoverTabPush,
} from '@/lib/discover-tab-history';
import { subscribeAppHistory } from '@/lib/place-history';
import {
  buildPathWithQuery,
  pushBrowserUrl,
  replaceBrowserQueryUrl,
} from '@/lib/sync-browser-url-query';
import { overlayViewerEndorsedOnAccounts } from '@/lib/viewer-endorsement-ledger';
import { getGlobalViewerEndorsementLedger } from '@/lib/viewer-endorsement-global';

function discoverUrlQueryValue(query: string, tab: DiscoverTab): string {
  if (
    tab === 'profiles' ||
    tab === 'trending' ||
    tab === 'daos' ||
    tab === 'guilds' ||
    tab === 'hubs'
  ) {
    return discoverPeopleSearchQuery(query);
  }
  return discoverTopicFilterPrefix(query, tab);
}

function restoreDiscoverQueryFromUrl(
  tab: DiscoverTab,
  rawQ: string | null
): string {
  const q = normalizeProfileSearchQuery(rawQ);
  if (!q) return '';
  if (tab === 'topics') return `#${q}`;
  if (tab === 'tickers') return `$${q}`;
  return q;
}

interface ProtocolPulseTotals {
  discoverableProfiles?: number;
  profiles?: number;
}

interface ProtocolPulseResponse {
  totals?: ProtocolPulseTotals;
}

function mergeDiscoverProfiles(
  current: DiscoverProfileSummary[],
  incoming: DiscoverProfileSummary[]
): DiscoverProfileSummary[] {
  if (incoming.length === 0) return current;

  const seen = new Set(current.map((profile) => profile.accountId));
  const merged = [...current];

  for (const profile of incoming) {
    if (seen.has(profile.accountId)) continue;
    seen.add(profile.accountId);
    merged.push(profile);
  }

  return merged;
}

/** Fold a refreshed page-0 into a restored multi-page Discover list. */
function mergeDiscoverRestoredHead(
  current: DiscoverProfileSummary[],
  incoming: DiscoverProfileSummary[]
): DiscoverProfileSummary[] {
  if (current.length === 0) return incoming;
  if (incoming.length === 0) return current;

  const incomingIds = new Set(incoming.map((profile) => profile.accountId));
  const tail = current.filter((profile) => !incomingIds.has(profile.accountId));
  return [...incoming, ...tail];
}

function isAbortError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError';
}

interface UseDiscoverProfilesOptions {
  initialPage?: DiscoverProfilesResponse | null;
}

export function useDiscoverProfiles(
  scrollRootRef?: RefObject<Element | null>,
  options: UseDiscoverProfilesOptions = {}
) {
  const initialPage = options.initialPage ?? null;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    accountId: viewerAccountId,
    isConnected,
    isLoading: walletLoading,
    connect,
  } = useAppWallet();
  const { updateStanding, isStandingPendingForTarget, standingSyncVersion } =
    useViewerStanding('discover');
  const { endorsementSyncVersion } = useViewerEndorsement('discover');
  const [muteBlockSyncVersion, setMuteBlockSyncVersion] = useState(
    () =>
      getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
  );
  useEffect(() => {
    const bump = () => {
      setMuteBlockSyncVersion(
        getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
      );
    };
    const unsubMute = subscribeGlobalViewerMuteLedger(bump);
    const unsubBlock = subscribeGlobalViewerBlockLedger(bump);
    return () => {
      unsubMute();
      unsubBlock();
    };
  }, []);

  const initialQuery = restoreDiscoverQueryFromUrl(
    parseDiscoverTab(searchParams.get(DISCOVER_TAB_QUERY_KEY)),
    searchParams.get('q')
  );
  const {
    draft: query,
    setDraft: setSearchDraft,
    replace: replaceSearch,
  } = useSearchDraft(initialQuery, { adoptExternal: false });
  const [tab, setTabState] = useState<DiscoverTab>(() => {
    const parsed = parseDiscoverTab(searchParams.get(DISCOVER_TAB_QUERY_KEY));
    const urlQuery = restoreDiscoverQueryFromUrl(parsed, searchParams.get('q'));
    return discoverTabForQueryDraft(urlQuery, parsed);
  });
  const [face, setFaceState] = useState<DiscoverFaceFilter>(
    () =>
      parseDiscoverProfileFilters({
        face: searchParams.get('face'),
        industry: searchParams.get('industry'),
        craft: searchParams.get('craft'),
      }).face ?? 'all'
  );
  const [industry, setIndustryState] = useState(
    () =>
      parseDiscoverProfileFilters({
        face: searchParams.get('face'),
        industry: searchParams.get('industry'),
        craft: searchParams.get('craft'),
      }).industry ?? ''
  );
  const [craft, setCraftState] = useState(
    () =>
      parseDiscoverProfileFilters({
        face: searchParams.get('face'),
        industry: searchParams.get('industry'),
        craft: searchParams.get('craft'),
      }).craft ?? ''
  );
  const restoredSessionRef = useRef(
    readDiscoverListSession(
      discoverListSessionKey({
        query,
        face,
        industry,
        craft,
      })
    )
  );
  const restoredSession = restoredSessionRef.current;
  const sessionRestoreReloadNonceRef = useRef(0);
  const scrollMemoryRef = useRef(
    createListScrollMemory(
      restoredSession
        ? readDiscoverTabScroll(restoredSession.tabScroll, tab)
        : 0,
      { restoreTop: true }
    )
  );
  const [profiles, setProfiles] = useState<DiscoverProfileSummary[]>(
    () => restoredSession?.profiles ?? initialPage?.profiles ?? []
  );
  /** Lens the painted `profiles` belong to — blocks face/filter flash of the prior list. */
  const [profilesLensKey, setProfilesLensKey] = useState(
    () =>
      `${discoverPeopleSearchQuery(query) || '__all__'}:${face}:${industry || '__any__'}:${craft || '__any__'}`
  );
  const [pendingStandingIds, setPendingStandingIds] = useState<Set<string>>(
    () => new Set()
  );
  const [hasMore, setHasMore] = useState(
    () => restoredSession?.hasMore ?? initialPage?.hasMore ?? false
  );
  const [isLoading, setIsLoading] = useState(
    () => restoredSession == null && initialPage == null
  );
  const [isListRefreshing, setIsListRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [protocolPulseTotals, setProtocolPulseTotals] =
    useState<ProtocolPulseTotals | null>(null);
  const [faceCounts, setFaceCounts] = useState<DiscoverFaceCounts | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [relationshipSynced, setRelationshipSynced] = useState(
    () => restoredSession != null
  );
  const viewerKey = viewerAccountId ?? null;

  const loadIdRef = useRef(0);
  const appendInFlightRef = useRef(false);
  const pageAbortRef = useRef<AbortController | null>(null);
  const appendAbortRef = useRef<AbortController | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const profilesRef = useRef(profiles);
  const hasMoreRef = useRef(hasMore);
  const tabRef = useRef(tab);
  const sessionKeyRef = useRef(
    discoverListSessionKey({
      query,
      face,
      industry,
      craft,
    })
  );

  const normalizedQuery = discoverPeopleSearchQuery(query);
  const topicFilterPrefix = discoverTopicFilterPrefix(query, tab);
  const urlQueryValue = discoverUrlQueryValue(query, tab);

  const tabScrollRef = useRef<DiscoverTabScrollMap>(
    restoredSession?.tabScroll ?? {}
  );
  useLayoutEffect(() => {
    profilesRef.current = profiles;
    hasMoreRef.current = hasMore;
    tabRef.current = tab;
    sessionKeyRef.current = discoverListSessionKey({
      query: normalizedQuery,
      face,
      industry,
      craft,
    });
  }, [craft, face, hasMore, industry, normalizedQuery, profiles, tab]);
  useLayoutEffect(() => {
    return () => {
      // Layout cleanup still sees the scroller. A later effect cleanup
      // reads 0 after the node is gone and would drop the Moving line.
      const node = scrollRootRef?.current;
      const memory = scrollMemoryRef.current;
      const persisted =
        node instanceof HTMLElement
          ? scrollTopToPersist(memory, node.scrollTop)
          : scrollLineOnLeave(0, memory.pending ?? memory.landed);
      const tabScroll = rememberDiscoverTabScroll(
        tabScrollRef.current,
        tabRef.current,
        persisted
      );
      writeDiscoverListSession({
        sessionKey: sessionKeyRef.current,
        tab: tabRef.current,
        profiles: profilesRef.current,
        hasMore: hasMoreRef.current,
        tabScroll,
      });
    };
  }, [scrollRootRef]);
  const commitTab = useCallback(
    (current: DiscoverTab, next: DiscoverTab): DiscoverTab => {
      if (current === next) return current;
      const live = readElementScrollTop(scrollRootRef?.current);
      tabScrollRef.current = rememberDiscoverTabScroll(
        tabScrollRef.current,
        current,
        scrollTopToPersist(scrollMemoryRef.current, live)
      );
      resetListScrollMemory(
        scrollMemoryRef.current,
        readDiscoverTabScroll(tabScrollRef.current, next),
        { restoreTop: true }
      );
      return next;
    },
    [scrollRootRef]
  );
  const setTab = useCallback(
    (next: DiscoverTab) => {
      const current = tabRef.current;
      if (current === next) return;
      commitTab(current, next);
      tabRef.current = next;
      setTabState(next);
    },
    [commitTab]
  );

  useListScrollRestore(
    scrollRootRef,
    scrollMemoryRef,
    `${tab}:${face}:${industry}:${craft}:${normalizedQuery}:${profiles.length}`
  );

  const skipFilterScrollResetRef = useRef(true);
  useEffect(() => {
    if (skipFilterScrollResetRef.current) {
      skipFilterScrollResetRef.current = false;
      return;
    }
    tabScrollRef.current = {};
    resetListScrollMemory(scrollMemoryRef.current, 0, { restoreTop: true });
  }, [face, industry, craft, normalizedQuery]);

  const setFace = useCallback((next: DiscoverFaceFilter) => {
    setFaceState(next);
    if (next === 'people' || next === 'offers') {
      setIndustryState('');
    }
    if (next !== 'people') {
      setCraftState('');
    }
  }, []);

  const setIndustry = useCallback((next: string) => {
    setIndustryState(next.trim());
    setCraftState('');
  }, []);

  const setCraft = useCallback((next: string) => {
    const value = next.trim().toLowerCase();
    setCraftState(value);
    if (value) {
      setFaceState('people');
      setIndustryState('');
    }
  }, []);

  const setQuery = useCallback(
    (value: string) => {
      setSearchDraft(value);
      const current = tabRef.current;
      const next = discoverTabForQueryDraft(value, current);
      if (current !== next) {
        commitTab(current, next);
        tabRef.current = next;
      }
      setTabState(next);
    },
    [commitTab, setSearchDraft]
  );

  const mergedPendingStandingIds = useMemo(() => {
    void standingSyncVersion;
    const merged = new Set(pendingStandingIds);
    for (const profile of profiles) {
      if (isStandingPendingForTarget(profile.accountId)) {
        merged.add(profile.accountId);
      }
    }
    return merged;
  }, [
    pendingStandingIds,
    profiles,
    isStandingPendingForTarget,
    standingSyncVersion,
  ]);

  const isStandingPending = useCallback(
    (targetAccountId: string) => mergedPendingStandingIds.has(targetAccountId),
    [mergedPendingStandingIds]
  );

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/graph/protocol-pulse', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: ProtocolPulseResponse | null) => {
        const totals = data?.totals;
        if (!totals) return;

        const discoverable = totals.discoverableProfiles ?? totals.profiles;
        const indexed = totals.profiles;
        if (
          (typeof discoverable === 'number' && discoverable > 0) ||
          (typeof indexed === 'number' && indexed > 0)
        ) {
          setProtocolPulseTotals({
            discoverableProfiles: discoverable,
            profiles: indexed,
          });
        }
      })
      .catch(() => {
        // Discover still works without graph-wide totals.
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/discover/faces', {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return { counts: emptyDiscoverFaceCounts() };
        return (await response.json()) as { counts?: DiscoverFaceCounts };
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setFaceCounts(body.counts ?? emptyDiscoverFaceCounts());
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFaceCounts(emptyDiscoverFaceCounts());
        }
      });
    return () => controller.abort();
  }, []);

  useLayoutEffect(() => {
    if (window.location.pathname !== pathname) return;
    const params = new URLSearchParams(window.location.search);
    if (urlQueryValue) {
      params.set('q', urlQueryValue);
    } else {
      params.delete('q');
    }
    applyDiscoverTabParam(params, tab);
    applyDiscoverFilterParams(params, face, industry, craft);

    const currentTab = parseDiscoverTab(
      new URLSearchParams(window.location.search).get(DISCOVER_TAB_QUERY_KEY)
    );
    // Tab steps are history entries so Back from Hubs returns to Moving.
    // Search and filters stay on the same tab entry.
    if (currentTab !== tab) {
      if (pushBrowserUrl(buildPathWithQuery(pathname, params))) {
        noteDiscoverTabPush();
      }
      return;
    }
    replaceBrowserQueryUrl(pathname, params);
  }, [craft, face, industry, pathname, tab, urlQueryValue]);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (event.defaultPrevented) return;
      if (window.location.pathname !== pathname) return;
      const params = new URLSearchParams(window.location.search);
      const nextTab = parseDiscoverTab(params.get(DISCOVER_TAB_QUERY_KEY));
      const current = tabRef.current;
      if (current !== nextTab) {
        noteDiscoverTabPop();
        commitTab(current, nextTab);
        tabRef.current = nextTab;
      }
      setTabState(nextTab);
      // A sheet still covers Discover. Keep the search that opened it even
      // when this pop dropped `?q=` from the address bar.
      if (!historyHasPlaceLayer()) {
        replaceSearch(restoreDiscoverQueryFromUrl(nextTab, params.get('q')));
      }
      const restored = parseDiscoverProfileFilters({
        face: params.get('face'),
        industry: params.get('industry'),
        craft: params.get('craft'),
      });
      setFaceState(restored.face ?? 'all');
      setIndustryState(restored.industry ?? '');
      setCraftState(restored.craft ?? '');
      queueMicrotask(syncFromLiveUrl);
    };

    const syncFromLiveUrl = () => {
      if (window.location.pathname !== pathname) return;
      const params = new URLSearchParams(window.location.search);
      const nextTab = parseDiscoverTab(params.get(DISCOVER_TAB_QUERY_KEY));
      const urlQuery = restoreDiscoverQueryFromUrl(nextTab, params.get('q'));
      // A history write while the person is typing can land before `?q=`.
      // Only put a query back; the popstate handler still clears on Back.
      if (!urlQuery) return;
      replaceSearch(urlQuery);
    };

    window.addEventListener('popstate', handlePopState);
    // Place close repairs `?q=` with replaceState. That does not fire
    // popstate, and the pop that closed the essay already cleared the field.
    const unsubscribe = subscribeAppHistory(syncFromLiveUrl);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      unsubscribe();
    };
  }, [commitTab, pathname, replaceSearch]);

  const loadPage = useCallback(
    async (
      offset: number,
      append: boolean,
      loadOptions?: { background?: boolean }
    ) => {
      if (append && appendInFlightRef.current) return;

      const loadId = ++loadIdRef.current;
      const abortRef = append ? appendAbortRef : pageAbortRef;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        appendInFlightRef.current = true;
        setIsLoadingMore(true);
      } else {
        appendInFlightRef.current = false;
        if (loadOptions?.background) {
          setIsListRefreshing(true);
        } else {
          setIsLoading(true);
          setLoadError(null);
          setRelationshipSynced(false);
        }
      }

      try {
        const response = await fetchDiscoverListPage(
          normalizedQuery,
          viewerKey,
          offset,
          controller.signal,
          { face, industry, craft }
        );
        if (loadIdRef.current !== loadId) return;

        const nextLens = `${normalizedQuery || '__all__'}:${face}:${industry || '__any__'}:${craft || '__any__'}`;
        setProfiles((current) => {
          const merged = append
            ? mergeDiscoverProfiles(current, response.profiles)
            : response.profiles;
          writeDiscoverListCache(
            discoverListCacheKey(
              normalizedQuery,
              viewerKey,
              face,
              industry,
              craft
            ),
            {
              viewerAccountId: viewerKey,
              profiles: merged,
              hasMore: response.hasMore,
            }
          );
          return merged;
        });
        setProfilesLensKey(nextLens);
        setHasMore(response.hasMore);
      } catch (cause) {
        if (loadIdRef.current !== loadId || isAbortError(cause)) return;
        if (!loadOptions?.background) {
          setLoadError('Could not load profiles.');
          if (!append) {
            setProfiles([]);
            setHasMore(false);
          }
        }
      } finally {
        if (loadIdRef.current === loadId) {
          setIsLoading(false);
          setIsLoadingMore(false);
          setIsListRefreshing(false);
          setRelationshipSynced(true);
        }
        if (append && loadIdRef.current === loadId) {
          appendInFlightRef.current = false;
        }
      }
    },
    [craft, face, industry, normalizedQuery, viewerKey]
  );

  useEffect(() => {
    if (walletLoading) {
      return;
    }

    if (!isDiscoverProfilesTab(tab)) {
      pageAbortRef.current?.abort();
      setIsLoading(false);
      setIsListRefreshing(false);
      setIsLoadingMore(false);
      return;
    }

    const loadId = ++loadIdRef.current;
    pageAbortRef.current?.abort();
    const controller = new AbortController();
    pageAbortRef.current = controller;

    const cacheKey = discoverListCacheKey(
      normalizedQuery,
      viewerKey,
      face,
      industry,
      craft
    );
    const sessionKey = discoverListSessionKey({
      query: normalizedQuery,
      face,
      industry,
      craft,
    });
    const restored = restoredSessionRef.current;
    const canUseRestoredSession =
      restored != null &&
      restored.sessionKey === sessionKey &&
      restored.profiles.length > 0 &&
      reloadNonce === sessionRestoreReloadNonceRef.current;
    const canUseInitialPage =
      !canUseRestoredSession &&
      initialPage != null &&
      normalizedQuery === normalizeProfileSearchQuery(initialPage.query) &&
      (initialPage.face ?? 'all') === face &&
      (initialPage.industry ?? '') === industry &&
      (initialPage.craft ?? '') === craft;
    const bootstrap = canUseInitialPage
      ? {
          viewerAccountId: null,
          profiles: initialPage.profiles,
          hasMore: initialPage.hasMore,
        }
      : undefined;
    const cachedEntry = readDiscoverListCache(cacheKey) ?? bootstrap;
    const cacheReady =
      cachedEntry != null &&
      isDiscoverListCacheDisplayReady(cachedEntry, viewerKey);

    const nextLens = `${normalizedQuery || '__all__'}:${face}:${industry || '__any__'}:${craft || '__any__'}`;

    if (canUseRestoredSession) {
      if (restored.profiles.length > 0) {
        setProfiles(restored.profiles);
        setProfilesLensKey(nextLens);
        setHasMore(restored.hasMore);
        writeDiscoverListCache(cacheKey, {
          viewerAccountId: viewerKey,
          profiles: restored.profiles,
          hasMore: restored.hasMore,
        });
      }
      restoredSessionRef.current = null;
      setIsLoading(false);
      setIsListRefreshing(true);
      setLoadError(null);
      setRelationshipSynced(true);
    } else if (cachedEntry && cacheReady) {
      setProfiles(cachedEntry.profiles);
      setProfilesLensKey(nextLens);
      setHasMore(cachedEntry.hasMore);
      setIsLoading(false);
      setIsListRefreshing(true);
      setLoadError(null);
      setRelationshipSynced(true);
      writeDiscoverListCache(cacheKey, cachedEntry);
    } else if (canUseInitialPage) {
      setProfiles(initialPage.profiles);
      setProfilesLensKey(nextLens);
      setHasMore(initialPage.hasMore);
      setIsLoading(false);
      setIsListRefreshing(true);
      setLoadError(null);
      setRelationshipSynced(false);
    } else {
      setProfiles([]);
      setProfilesLensKey(nextLens);
      setHasMore(false);
      setIsLoading(true);
      setIsListRefreshing(false);
      setLoadError(null);
      setRelationshipSynced(false);
    }

    const keepPainted =
      canUseRestoredSession ||
      Boolean(cachedEntry && cacheReady) ||
      canUseInitialPage;
    const fetchDelay = keepPainted ? 0 : normalizedQuery.trim() ? 220 : 250;

    const handle = window.setTimeout(() => {
      void fetchDiscoverListPage(
        normalizedQuery,
        viewerKey,
        0,
        controller.signal,
        { face, industry, craft }
      )
        .then((response) => {
          if (loadIdRef.current !== loadId) return;
          if (canUseRestoredSession) {
            setProfiles((current) => {
              const merged = mergeDiscoverRestoredHead(
                current,
                response.profiles
              );
              writeDiscoverListCache(cacheKey, {
                viewerAccountId: viewerKey,
                profiles: merged,
                hasMore: hasMoreRef.current,
              });
              return merged;
            });
            setProfilesLensKey(nextLens);
            return;
          }
          setProfiles(response.profiles);
          setProfilesLensKey(nextLens);
          setHasMore(response.hasMore);
          writeDiscoverListCache(cacheKey, {
            viewerAccountId: viewerKey,
            profiles: response.profiles,
            hasMore: response.hasMore,
          });
        })
        .catch((cause) => {
          if (loadIdRef.current !== loadId || isAbortError(cause)) return;
          setLoadError('Could not load profiles.');
          if (!keepPainted) {
            setProfiles([]);
            setProfilesLensKey(nextLens);
            setHasMore(false);
          }
        })
        .finally(() => {
          if (loadIdRef.current === loadId) {
            setIsLoading(false);
            setIsListRefreshing(false);
            setRelationshipSynced(true);
          }
        });
    }, fetchDelay);

    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [
    craft,
    face,
    industry,
    initialPage,
    normalizedQuery,
    reloadNonce,
    tab,
    viewerKey,
    walletLoading,
  ]);

  const listKey = `${normalizedQuery || '__all__'}:${face}:${industry || '__any__'}:${craft || '__any__'}`;
  const profilesForLens = profilesLensKey === listKey ? profiles : [];
  const showLoadMoreSentinel = hasMore && profilesForLens.length > 0;

  const handleLoadMore = useCallback(() => {
    if (appendInFlightRef.current) return;
    void loadPage(profiles.length, true);
  }, [loadPage, profiles.length]);

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled: showLoadMoreSentinel && !isLoading && !isLoadingMore,
    onIntersect: handleLoadMore,
    rootMargin: '160px 0px',
  });

  const discoverableTotal =
    protocolPulseTotals?.discoverableProfiles ??
    protocolPulseTotals?.profiles ??
    null;
  const indexedProfileTotal = protocolPulseTotals?.profiles ?? null;

  const listAccounts = useMemo(
    () =>
      overlayViewerEndorsedOnAccounts(
        filterHiddenAuthors(profilesForLens).map(
          discoverProfileToProfileListAccount
        ),
        getGlobalViewerEndorsementLedger()
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profilesForLens, muteBlockSyncVersion, endorsementSyncVersion]
  );

  const footerSummary = useMemo(() => {
    if (isLoading && profilesForLens.length === 0) return null;

    return buildDiscoverListSummary({
      shownCount: profilesForLens.length,
      hasMore,
      query,
      face,
      discoverableTotal,
      indexedProfileTotal,
    });
  }, [
    discoverableTotal,
    face,
    hasMore,
    indexedProfileTotal,
    isLoading,
    profilesForLens.length,
    query,
  ]);

  const subtitle = useMemo(
    () => formatDiscoverSubtitle(discoverableTotal),
    [discoverableTotal]
  );

  const emptyState = useMemo(
    () => buildDiscoverEmptyState(query, face, industry, craft),
    [craft, face, industry, query]
  );

  const listBootstrapReady = useMemo(
    () =>
      initialPage != null &&
      normalizedQuery === normalizeProfileSearchQuery(initialPage.query) &&
      (initialPage.face ?? 'all') === face &&
      (initialPage.industry ?? '') === industry &&
      (initialPage.craft ?? '') === craft,
    [craft, face, industry, initialPage, normalizedQuery]
  );
  const hasListRows = profilesForLens.length > 0;
  const lensPending = profilesLensKey !== listKey;

  const searching = isDiscoverPeopleSearchActive(query);
  const searchSettled = !searching || !isLoading;
  const showListSkeleton =
    !searching &&
    !hasListRows &&
    (walletLoading ||
      lensPending ||
      (!listBootstrapReady && isLoading) ||
      (!listBootstrapReady && !relationshipSynced));
  const isSearchEmpty = searching;

  const clearSearch = useCallback(() => {
    setQuery('');
  }, [setQuery]);

  const retryLoad = useCallback(() => {
    setReloadNonce((current) => current + 1);
  }, []);

  const handleUpdateStanding = useCallback(
    async (account: ProfileListAccount, shouldStand: boolean) => {
      if (mergedPendingStandingIds.has(account.accountId)) {
        return;
      }

      setActionError(null);
      setPendingStandingIds((prev) => new Set(prev).add(account.accountId));

      try {
        await updateStanding(
          profileListAccountToStandingSummary(account),
          shouldStand
        );
        setProfiles((current) =>
          current.map((profile) =>
            profile.accountId === account.accountId
              ? {
                  ...profile,
                  viewerStanding: shouldStand,
                  standingSince: shouldStand
                    ? (profile.standingSince ?? Date.now())
                    : null,
                  standingBlockTimestamp: shouldStand
                    ? (profile.standingBlockTimestamp ?? Date.now())
                    : null,
                  standingCount: Math.max(
                    0,
                    profile.standingCount +
                      (shouldStand === profile.viewerStanding
                        ? 0
                        : shouldStand
                          ? 1
                          : -1)
                  ),
                }
              : profile
          )
        );
      } catch {
        setActionError('Could not update standing.');
      } finally {
        setPendingStandingIds((prev) => {
          const next = new Set(prev);
          next.delete(account.accountId);
          return next;
        });
      }
    },
    [mergedPendingStandingIds, updateStanding]
  );

  return {
    query,
    setQuery,
    tab,
    setTab,
    face,
    setFace,
    industry,
    setIndustry,
    craft,
    setCraft,
    topicFilterPrefix,
    discoverableTotal,
    faceCounts,
    listAccounts,
    viewerAccountId: viewerAccountId ?? null,
    isConnected,
    walletLoading,
    connect,
    loadError,
    actionError,
    subtitle,
    emptyState,
    isSearchEmpty,
    searchSettled,
    isLoading,
    showListSkeleton,
    isListRefreshing,
    isLoadingMore,
    relationshipSynced,
    hasMore,
    showLoadMoreSentinel,
    loadMoreRef,
    footerSummary,
    listKey,
    clearSearch,
    retryLoad,
    isStandingPendingForTarget: isStandingPending,
    handleUpdateStanding,
  };
}
