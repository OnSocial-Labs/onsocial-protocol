'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  completePortfolioStandingCounts,
  usePortfolioProfileSeed,
} from '@/contexts/portfolio-profile-seed-context';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import {
  normalizeProfileSearchQuery,
  PROFILE_SEARCH_MIN_QUERY_LENGTH,
} from '@/lib/profile-account-search';
import { displayName } from '@/lib/profile-display';
import {
  replaceBrowserQueryUrl,
  replaceBrowserUrl,
} from '@/lib/sync-browser-url-query';
import { isStandingListCacheDisplayReady } from '@/lib/profile-list-display';
import {
  fetchStandingListPage,
  readStandingListCache,
  standingListCacheKey,
  writeStandingListCache,
} from '@/lib/standing-list-cache';
import {
  standingListLoadPlan,
  standingListShowsSkeleton,
} from '@/lib/standing-list-presentation';
import {
  applyStandingViewerLines,
  fetchStandingViewerLines,
} from '@/lib/standing-viewer-lines';
import {
  buildStandingEmptyState,
  type StandingPanelEmptyState,
} from '@/lib/standing-empty-state';
import {
  formatProfileCount,
  mergeStandingAccounts,
  parseStandingKindFromPathname,
  standingPath,
  type StanceDetailKind,
  type StandingAccountSummary,
} from '@/lib/profile-social-standings';
import {
  getStandingOpeningFace,
  rememberStandingOpeningFace,
} from '@/components/panels/network-standing-handoff';
import type { StandingInitialList } from '@/lib/load-standing-list-page';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  derivePortfolioStandingCounts,
  type PortfolioStandingCounts,
} from '@/lib/viewer-standing-ledger';
import { parseProfileKind, type ProfileKind } from '@onsocial/sdk';

export type StandingShellVariant = 'overlay';

export interface StandingPanelProviderProps {
  accountId: string;
  displayName: string;
  avatarUrl?: string | null;
  /** Face kind for the subject avatar. Separate from standing tab `kind`. */
  profileKind?: ProfileKind | null;
  kind: StanceDetailKind;
  initialCounts?: {
    incoming: number;
    outgoing: number;
    mutual: number;
  };
  initialQuery?: string;
  initialList?: StandingInitialList | null;
  /** Server bootstrap from intercept route (shell + list on first paint). */
  profileMetaFromServer?: boolean;
  /**
   * Chrome only. The opening sheet must not fetch, or its skeleton is
   * replaced by a second loading list before the settled rows arrive.
   */
  listPreview?: boolean;
  syncUrl?: boolean;
  shellVariant?: StandingShellVariant;
  scrollRootRef?: RefObject<Element | null>;
  /** DAO org faces only list people standing with them (incoming). */
  isDaoSubject?: boolean;
  children: ReactNode;
}

interface StandingPanelContextValue {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  profileKind: ProfileKind | null;
  shellVariant: StandingShellVariant;
  showDiscoverLink: boolean;
  kind: StanceDetailKind;
  counts: PortfolioStandingCounts;
  isSelf: boolean;
  isDaoSubject: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  searchSettled: boolean;
  viewerAccountId: string | null;
  isConnected: boolean;
  filteredAccounts: StandingAccountSummary[];
  mergedPendingIds: Set<string>;
  loadError: string | null;
  actionError: string | null;
  summary: string | null;
  emptyState: StandingPanelEmptyState;
  clearSearch: () => void;
  showSubjectSkeleton: boolean;
  countsLoading: boolean;
  showListSkeleton: boolean;
  isListRefreshing: boolean;
  isLoadingMore: boolean;
  relationshipSynced: boolean;
  showLoadMoreSentinel: boolean;
  loadMoreRef: React.RefObject<HTMLDivElement | null>;
  footerSummary: string | null;
  listKey: string;
  retryLoad: () => void;
  navigateKind: (nextKind: StanceDetailKind) => void;
  handleUpdateStanding: (
    account: StandingAccountSummary,
    shouldStand: boolean
  ) => Promise<void>;
  scrollRootRef?: RefObject<Element | null>;
}

const StandingPanelContext = createContext<StandingPanelContextValue | null>(
  null
);

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Could not load standing list';
}

function accountLabel(account: StandingAccountSummary): string {
  return displayName(account.accountId, account.name ?? undefined);
}

function hasStandingCounts(
  counts:
    | {
        incoming?: number;
        outgoing?: number;
        mutual?: number;
      }
    | null
    | undefined
): boolean {
  return (
    (counts?.incoming ?? 0) > 0 ||
    (counts?.outgoing ?? 0) > 0 ||
    (counts?.mutual ?? 0) > 0
  );
}

function hasSsrProfileMeta(
  accountId: string,
  profileDisplayName: string,
  profileAvatarUrl: string | null | undefined,
  counts:
    | {
        incoming?: number;
        outgoing?: number;
        mutual?: number;
      }
    | null
    | undefined
): boolean {
  return (
    profileDisplayName !== accountId ||
    Boolean(profileAvatarUrl) ||
    hasStandingCounts(counts)
  );
}

async function fetchProfileShellClient(accountId: string): Promise<{
  displayName?: string;
  avatarUrl?: string | null;
  kind?: string | null;
} | null> {
  const response = await fetch(
    `/api/profile/shell?accountId=${encodeURIComponent(accountId)}`,
    { cache: 'no-store' }
  );
  if (!response.ok) {
    return null;
  }
  return (await response.json().catch(() => null)) as {
    displayName?: string;
    avatarUrl?: string | null;
    kind?: string | null;
  } | null;
}

export function StandingPanelProvider({
  accountId,
  displayName,
  avatarUrl = null,
  profileKind = null,
  kind,
  initialCounts,
  initialQuery = '',
  initialList = null,
  profileMetaFromServer = false,
  listPreview = false,
  syncUrl = true,
  shellVariant = 'overlay',
  scrollRootRef,
  isDaoSubject = false,
  children,
}: StandingPanelProviderProps) {
  const portfolioSeed = usePortfolioProfileSeed(accountId);
  const {
    apiViewerStanding,
    theyStandWithViewer,
    isLoading: relationshipLoading,
  } = useViewerRelationship(accountId);
  const { accountId: viewerAccountId, isLoading: walletLoading } =
    useAppWallet();
  const {
    isConnected,
    standingSyncVersion,
    standingLedger,
    standingPendingIds,
    deriveStandingListAccounts,
    reconcileStandingListFromFetch,
    shouldFreshFetchStandingListFor,
    updateStanding,
  } = useViewerStanding(accountId);

  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadIdRef = useRef(0);
  const settledListKeyRef = useRef<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [profileDisplayName, setProfileDisplayName] = useState(
    () => portfolioSeed?.displayName ?? displayName
  );
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(
    () => portfolioSeed?.avatarUrl ?? avatarUrl ?? null
  );
  const [subjectProfileKind, setSubjectProfileKind] =
    useState<ProfileKind | null>(() => parseProfileKind(profileKind) ?? null);
  const [metaLoaded, setMetaLoaded] = useState(
    () =>
      Boolean(portfolioSeed) ||
      profileMetaFromServer ||
      hasSsrProfileMeta(accountId, displayName, avatarUrl, initialCounts)
  );
  const [countsHydrated, setCountsHydrated] = useState(
    () =>
      Boolean(completePortfolioStandingCounts(portfolioSeed?.counts)) ||
      profileMetaFromServer ||
      Boolean(completePortfolioStandingCounts(initialCounts)) ||
      hasStandingCounts(initialCounts)
  );
  const [query, setQuery] = useState(initialQuery);
  const trimmedSearch = query.trim();
  const [settledSearch, setSettledSearch] = useState(trimmedSearch);
  useEffect(() => {
    const id = window.setTimeout(() => {
      setSettledSearch(trimmedSearch);
    }, 220);
    return () => window.clearTimeout(id);
  }, [trimmedSearch]);
  const [activeKind, setActiveKind] = useState(
    isDaoSubject ? 'incoming' : kind
  );
  const standingSyncPath = useMemo(
    () => standingPath(accountId, activeKind),
    [accountId, activeKind]
  );
  const [counts, setCounts] = useState(
    () =>
      completePortfolioStandingCounts(portfolioSeed?.counts) ??
      completePortfolioStandingCounts(initialCounts) ?? {
        incoming: 0,
        outgoing: 0,
        mutual: 0,
      }
  );
  const [accounts, setAccounts] = useState<StandingAccountSummary[]>(
    () => initialList?.accounts ?? []
  );
  const paintedAccountsRef = useRef(accounts);
  paintedAccountsRef.current = accounts;
  const [listTotal, setListTotal] = useState(() => initialList?.total ?? 0);
  const [hasMore, setHasMore] = useState(() => initialList?.hasMore ?? false);
  const [isLoading, setIsLoading] = useState(() => initialList == null);
  // Debounce and the in-flight read are both pending. "No matches" waits
  // until this is true, so the empty line cannot land ahead of the results.
  const searchSettled =
    !trimmedSearch || (settledSearch === trimmedSearch && !isLoading);
  const [isListRefreshing, setIsListRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [localPendingIds, setLocalPendingIds] = useState<Set<string>>(
    () => new Set()
  );
  const [relationshipSynced, setRelationshipSynced] = useState(false);
  const viewerKey = viewerAccountId ?? null;

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const next = parseProfileKind(profileKind) ?? null;
    setSubjectProfileKind(next);
  }, [profileKind]);

  useEffect(() => {
    if (isDaoSubject) {
      setActiveKind('incoming');
      return;
    }
    setActiveKind(kind);
  }, [isDaoSubject, kind]);

  useEffect(() => {
    if (!portfolioSeed) {
      return;
    }
    setProfileDisplayName(portfolioSeed.displayName);
    setProfileAvatarUrl(portfolioSeed.avatarUrl);
    setMetaLoaded(true);
    const nextCounts = completePortfolioStandingCounts(portfolioSeed.counts);
    if (!nextCounts) {
      return;
    }
    setCounts(nextCounts);
    setCountsHydrated(true);
  }, [portfolioSeed]);

  useEffect(() => {
    if (metaLoaded) {
      return;
    }

    let cancelled = false;
    void fetchProfileShellClient(accountId)
      .then((body) => {
        if (cancelled) {
          return;
        }
        if (body?.displayName) {
          setProfileDisplayName(body.displayName);
        }
        if (body && 'avatarUrl' in body) {
          setProfileAvatarUrl(body.avatarUrl ?? null);
        }
        if (body && 'kind' in body) {
          setSubjectProfileKind(parseProfileKind(body.kind) ?? null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMetaLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accountId, metaLoaded]);

  const normalizedQuery = normalizeProfileSearchQuery(query);
  const serverSearchActive =
    normalizedQuery.length >= PROFILE_SEARCH_MIN_QUERY_LENGTH;
  const searchQueryForFetch = serverSearchActive ? normalizedQuery : '';

  const adoptedUrlQueryRef = useRef(false);
  useEffect(() => {
    if (!syncUrl) return;

    const params = new URLSearchParams(window.location.search);
    const urlQuery = normalizeProfileSearchQuery(params.get('q'));
    // A prefetched standing sheet can mount without the query the link carried.
    // Take that query once instead of wiping it from the address bar.
    if (
      !adoptedUrlQueryRef.current &&
      urlQuery &&
      urlQuery !== normalizedQuery
    ) {
      adoptedUrlQueryRef.current = true;
      setQuery(urlQuery);
      return;
    }
    adoptedUrlQueryRef.current = true;

    if (serverSearchActive) {
      params.set('q', normalizedQuery);
    } else {
      params.delete('q');
    }

    replaceBrowserQueryUrl(standingSyncPath, params);
  }, [normalizedQuery, standingSyncPath, serverSearchActive, syncUrl]);

  useEffect(() => {
    if (!syncUrl) {
      return;
    }

    const handlePopState = () => {
      setQuery(
        normalizeProfileSearchQuery(
          new URLSearchParams(window.location.search).get('q')
        )
      );

      const kindFromUrl = parseStandingKindFromPathname(
        window.location.pathname
      );
      if (kindFromUrl && !(isDaoSubject && kindFromUrl !== 'incoming')) {
        setActiveKind(kindFromUrl);
      } else if (isDaoSubject) {
        setActiveKind('incoming');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isDaoSubject, syncUrl]);

  const navigateKind = useCallback(
    (nextKind: StanceDetailKind) => {
      if (isDaoSubject || !syncUrl || nextKind === activeKind) {
        return;
      }

      setActiveKind(nextKind);
      replaceBrowserUrl(standingPath(accountId, nextKind, query));

      const scrollRoot = scrollRootRef?.current;
      if (scrollRoot && 'scrollTop' in scrollRoot) {
        scrollRoot.scrollTop = 0;
      }
    },
    [accountId, activeKind, isDaoSubject, query, scrollRootRef, syncUrl]
  );

  const isSelf =
    getStandingOpeningFace(accountId)?.subjectIsViewer === true ||
    Boolean(viewerAccountId && viewerAccountId === accountId);

  useEffect(() => {
    const name = profileDisplayName.trim();
    if (!accountId || !name) return;
    rememberStandingOpeningFace({
      accountId,
      displayName: name,
      avatarUrl: profileAvatarUrl,
      subjectIsViewer: isSelf,
    });
  }, [accountId, isSelf, profileAvatarUrl, profileDisplayName]);
  const liveCounts = useMemo(
    () =>
      derivePortfolioStandingCounts({
        pageAccountId: accountId,
        viewerAccountId: viewerAccountId ?? null,
        counts,
        apiViewerStanding,
        theyStandWithViewer,
        ledger: standingLedger,
        relationshipKnown: isSelf || !relationshipLoading,
      }),
    [
      accountId,
      apiViewerStanding,
      counts,
      isSelf,
      relationshipLoading,
      standingLedger,
      theyStandWithViewer,
      viewerAccountId,
    ]
  );

  const showDiscoverLink = isSelf && activeKind === 'outgoing';

  const { accounts: displayAccounts, totalAdjustment: listTotalAdjustment } =
    useMemo(
      () =>
        deriveStandingListAccounts(
          accounts,
          activeKind,
          viewerAccountId ?? null
        ),
      [accounts, deriveStandingListAccounts, activeKind, viewerAccountId]
    );

  const totalCount = serverSearchActive
    ? listTotal
    : Math.max(
        0,
        (activeKind === 'incoming'
          ? counts.incoming
          : activeKind === 'outgoing'
            ? counts.outgoing
            : counts.mutual) + listTotalAdjustment
      );

  const filteredAccounts = useMemo(() => {
    if (serverSearchActive) return displayAccounts;

    const localQuery = query.trim().toLowerCase();
    if (!localQuery) return displayAccounts;

    return displayAccounts.filter((account) => {
      const label = accountLabel(account).toLowerCase();
      const accountIdLabel = account.accountId.toLowerCase();
      const bio = account.bio?.toLowerCase() ?? '';
      return (
        label.includes(localQuery) ||
        accountIdLabel.includes(localQuery) ||
        bio.includes(localQuery)
      );
    });
  }, [displayAccounts, query, serverSearchActive]);

  const mergedPendingIds = useMemo(() => {
    const merged = new Set(localPendingIds);
    for (const account of filteredAccounts) {
      if (standingPendingIds.has(account.accountId)) {
        merged.add(account.accountId);
      }
    }
    return merged;
  }, [filteredAccounts, localPendingIds, standingPendingIds]);

  useEffect(() => {
    if (listPreview || walletLoading) {
      return;
    }

    const loadId = ++loadIdRef.current;
    const cacheKey = standingListCacheKey(
      accountId,
      activeKind,
      searchQueryForFetch,
      viewerKey
    );
    const canUseInitialList =
      initialList != null &&
      activeKind === kind &&
      searchQueryForFetch === normalizeProfileSearchQuery(initialQuery);
    const bootstrap = canUseInitialList
      ? {
          viewerAccountId: null,
          accounts: initialList.accounts,
          listTotal: initialList.total,
          hasMore: initialList.hasMore,
          counts: initialList.counts,
        }
      : undefined;
    const storedEntry = readStandingListCache(cacheKey);
    const cachedEntry = storedEntry ?? bootstrap;
    const cacheReady =
      storedEntry != null &&
      isStandingListCacheDisplayReady(storedEntry, viewerKey);
    const loadPlan = standingListLoadPlan({
      cacheReady,
      canUseInitialList,
      viewerKnown: Boolean(viewerKey),
    });

    const listKey = `${accountId}|${activeKind}|${searchQueryForFetch}`;
    const dimExisting =
      settledListKeyRef.current != null &&
      settledListKeyRef.current !== listKey;

    if (loadPlan === 'cache-refresh' && cachedEntry) {
      setAccounts(cachedEntry.accounts);
      setListTotal(cachedEntry.listTotal);
      setHasMore(cachedEntry.hasMore);
      if (cachedEntry.counts) {
        setCounts(cachedEntry.counts);
        setCountsHydrated(true);
      }
      setIsLoading(false);
      setIsListRefreshing(dimExisting);
      setLoadError(null);
      setRelationshipSynced(true);
      writeStandingListCache(cacheKey, cachedEntry);
    } else if (
      (loadPlan === 'viewer-lines' || loadPlan === 'signed-out-ready') &&
      initialList
    ) {
      setAccounts(initialList.accounts);
      setListTotal(initialList.total);
      setHasMore(initialList.hasMore);
      if (initialList.counts) {
        setCounts(initialList.counts);
        setCountsHydrated(true);
      }
      setIsLoading(false);
      setIsListRefreshing(dimExisting);
      setLoadError(null);
      setRelationshipSynced(loadPlan === 'signed-out-ready');
    } else if (paintedAccountsRef.current.length > 0) {
      // Keep the last people on screen, dimmed, until this read settles.
      setIsLoading(true);
      setIsListRefreshing(true);
      setLoadError(null);
    } else {
      setAccounts([]);
      setListTotal(0);
      setHasMore(false);
      setIsLoading(true);
      setIsListRefreshing(false);
      setLoadError(null);
      setRelationshipSynced(false);
    }
    setIsLoadingMore(false);

    if (loadPlan === 'signed-out-ready') {
      settledListKeyRef.current = listKey;
      return;
    }

    const timeout = window.setTimeout(
      () => {
        if (loadPlan === 'viewer-lines' && initialList && viewerKey) {
          const peerIds = initialList.accounts.map(
            (account) => account.accountId
          );
          void fetchStandingViewerLines(viewerKey, peerIds)
            .then((lines) => {
              if (loadIdRef.current !== loadId) return;
              const merged = applyStandingViewerLines(
                initialList.accounts,
                lines
              );
              setAccounts(merged);
              writeStandingListCache(cacheKey, {
                viewerAccountId: viewerKey,
                accounts: merged,
                listTotal: initialList.total,
                hasMore: initialList.hasMore,
                counts: initialList.counts,
              });
            })
            .catch(() => {
              if (loadIdRef.current !== loadId) return;
              // People stay up. A full page can still fill the lines afterward.
              void fetchStandingListPage(
                accountId,
                viewerAccountId ?? null,
                activeKind,
                0,
                searchQueryForFetch
              )
                .then((response) => {
                  if (loadIdRef.current !== loadId) return;
                  reconcileStandingListFromFetch(response.accounts);
                  setAccounts(response.accounts);
                  setHasMore(response.hasMore);
                  setListTotal(response.total);
                  if (response.counts) {
                    setCounts(response.counts);
                  }
                  setCountsHydrated(true);
                  writeStandingListCache(cacheKey, {
                    viewerAccountId: viewerKey,
                    accounts: response.accounts,
                    listTotal: response.total,
                    hasMore: response.hasMore,
                    counts: response.counts,
                  });
                })
                .catch(() => {
                  // Lines stay off. The people already on screen remain.
                });
            })
            .finally(() => {
              if (loadIdRef.current === loadId) {
                setIsLoading(false);
                setIsListRefreshing(false);
                setRelationshipSynced(true);
                settledListKeyRef.current = listKey;
              }
            });
          return;
        }

        setIsLoadingMore(false);
        setHasMore(false);

        void fetchStandingListPage(
          accountId,
          viewerAccountId ?? null,
          activeKind,
          0,
          searchQueryForFetch
        )
          .then((response) => {
            if (loadIdRef.current !== loadId) return;
            reconcileStandingListFromFetch(response.accounts);
            setAccounts(response.accounts);
            setHasMore(response.hasMore);
            setListTotal(response.total);
            if (response.counts) {
              setCounts(response.counts);
            }
            setCountsHydrated(true);
            writeStandingListCache(cacheKey, {
              viewerAccountId: viewerKey,
              accounts: response.accounts,
              listTotal: response.total,
              hasMore: response.hasMore,
              counts: response.counts,
            });
          })
          .catch((error) => {
            if (loadIdRef.current !== loadId) return;
            if (!cacheReady) {
              setLoadError(getErrorMessage(error));
              setAccounts([]);
              setHasMore(false);
              setListTotal(0);
            }
            setCountsHydrated(true);
          })
          .finally(() => {
            if (loadIdRef.current === loadId) {
              setIsLoading(false);
              setIsListRefreshing(false);
              setRelationshipSynced(true);
              settledListKeyRef.current = listKey;
            }
          });
      },
      serverSearchActive ? 220 : 0
    );

    return () => window.clearTimeout(timeout);
  }, [
    accountId,
    initialList,
    initialQuery,
    activeKind,
    kind,
    reconcileStandingListFromFetch,
    reloadNonce,
    searchQueryForFetch,
    serverSearchActive,
    listPreview,
    viewerAccountId,
    viewerKey,
    walletLoading,
  ]);

  useEffect(() => {
    if (
      listPreview ||
      !shouldFreshFetchStandingListFor(
        accountId,
        viewerAccountId ?? null,
        activeKind
      ) ||
      serverSearchActive
    ) {
      return;
    }

    const timers = [2_000, 5_000].map((delay) =>
      window.setTimeout(() => {
        const loadId = ++loadIdRef.current;
        void fetchStandingListPage(
          accountId,
          viewerAccountId ?? null,
          activeKind,
          0,
          searchQueryForFetch
        )
          .then((response) => {
            if (loadIdRef.current !== loadId) return;
            reconcileStandingListFromFetch(response.accounts);
            setAccounts(response.accounts);
            setHasMore(response.hasMore);
            setListTotal(response.total);
            if (response.counts) {
              setCounts(response.counts);
            }
            writeStandingListCache(
              standingListCacheKey(
                accountId,
                activeKind,
                searchQueryForFetch,
                viewerKey
              ),
              {
                viewerAccountId: viewerKey,
                accounts: response.accounts,
                listTotal: response.total,
                hasMore: response.hasMore,
                counts: response.counts,
              }
            );
          })
          .catch(() => {
            // Keep ledger-derived rows if background revalidation is slow.
          });
      }, delay)
    );

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [
    accountId,
    activeKind,
    listPreview,
    reconcileStandingListFromFetch,
    searchQueryForFetch,
    serverSearchActive,
    shouldFreshFetchStandingListFor,
    standingSyncVersion,
    viewerAccountId,
    viewerKey,
  ]);

  const loadMore = useCallback(async () => {
    if (isLoading || isLoadingMore || !hasMore) return;

    const loadId = ++loadIdRef.current;
    const offset = accounts.length;
    setIsLoadingMore(true);
    setLoadError(null);

    try {
      const response = await fetchStandingListPage(
        accountId,
        viewerAccountId ?? null,
        activeKind,
        offset,
        searchQueryForFetch
      );
      if (loadIdRef.current !== loadId) return;
      reconcileStandingListFromFetch(response.accounts);
      setAccounts((current) => {
        const merged = mergeStandingAccounts(current, response.accounts);
        writeStandingListCache(
          standingListCacheKey(
            accountId,
            activeKind,
            searchQueryForFetch,
            viewerKey
          ),
          {
            viewerAccountId: viewerKey,
            accounts: merged,
            listTotal: response.total,
            hasMore: response.hasMore,
          }
        );
        return merged;
      });
      setHasMore(response.hasMore);
      setListTotal(response.total);
    } catch (error) {
      if (loadIdRef.current !== loadId) return;
      setLoadError(getErrorMessage(error));
    } finally {
      if (loadIdRef.current === loadId) {
        setIsLoadingMore(false);
      }
    }
  }, [
    accountId,
    accounts.length,
    hasMore,
    isLoading,
    isLoadingMore,
    activeKind,
    reconcileStandingListFromFetch,
    searchQueryForFetch,
    viewerAccountId,
    viewerKey,
  ]);

  const handleUpdateStanding = useCallback(
    async (account: StandingAccountSummary, shouldStand: boolean) => {
      if (mergedPendingIds.has(account.accountId)) {
        return;
      }

      setActionError(null);
      setLocalPendingIds((prev) => new Set(prev).add(account.accountId));

      try {
        await updateStanding(account, shouldStand);
      } catch (error) {
        if (!isWalletUserCancellation(error)) {
          setActionError(getErrorMessage(error));
        }
      } finally {
        setLocalPendingIds((prev) => {
          const next = new Set(prev);
          next.delete(account.accountId);
          return next;
        });
      }
    },
    [mergedPendingIds, updateStanding]
  );

  const emptyState = useMemo(
    () =>
      buildStandingEmptyState({
        kind: activeKind,
        isSelf,
        displayName: profileDisplayName,
        query,
        showDiscoverLink,
      }),
    [isSelf, activeKind, profileDisplayName, query, showDiscoverLink]
  );

  const clearSearch = useCallback(() => {
    setQuery('');
  }, []);

  const summary = useMemo(() => {
    if (filteredAccounts.length === 0 && isLoading) return null;

    const shown = formatProfileCount(
      serverSearchActive || query.trim()
        ? filteredAccounts.length
        : displayAccounts.length
    );

    if (serverSearchActive) {
      if (totalCount > 0) {
        return hasMore
          ? `Showing ${shown} of ${formatProfileCount(totalCount)} matches`
          : `${formatProfileCount(totalCount)} ${
              totalCount === 1 ? 'match' : 'matches'
            }`;
      }
      return hasMore
        ? `Showing ${shown} matches`
        : `${shown} ${filteredAccounts.length === 1 ? 'match' : 'matches'}`;
    }

    if (query.trim()) {
      return hasMore
        ? `Showing ${shown} matches`
        : `${shown} ${filteredAccounts.length === 1 ? 'match' : 'matches'}`;
    }

    if (totalCount > 0) {
      return `Showing ${shown} of ${formatProfileCount(totalCount)}`;
    }

    return null;
  }, [
    displayAccounts.length,
    filteredAccounts.length,
    hasMore,
    isLoading,
    query,
    serverSearchActive,
    totalCount,
  ]);

  const showSubjectSkeleton = !metaLoaded;
  const countsLoading = listPreview || (!countsHydrated && isLoading);
  const listBootstrapReady = useMemo(
    () =>
      initialList != null &&
      activeKind === kind &&
      normalizeProfileSearchQuery(query) ===
        normalizeProfileSearchQuery(initialQuery),
    [initialList, activeKind, kind, query, initialQuery]
  );
  const hasListRows = filteredAccounts.length > 0;
  // Hold the skeleton until signed-in relationship lines are known, so the
  // row is not painted and then pushed down when those lines arrive.
  const showListSkeleton = standingListShowsSkeleton({
    listPreview,
    searching: Boolean(trimmedSearch),
    relationshipSynced,
    walletLoading,
    viewerKnown: isConnected || Boolean(viewerAccountId),
    hasRows: hasListRows,
    listBootstrapReady,
    isLoading,
  });
  const showLoadMoreSentinel =
    hasMore && searchSettled && filteredAccounts.length > 0;

  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreRef,
    enabled: showLoadMoreSentinel && !isLoading && !isLoadingMore,
    onIntersect: () => {
      void loadMore();
    },
  });

  const footerSummary =
    filteredAccounts.length > 0 && !showListSkeleton ? summary : null;
  const listKey = `${activeKind}:${query.trim() || '__all__'}`;

  const retryLoad = useCallback(() => {
    setReloadNonce((current) => current + 1);
  }, []);

  const value = useMemo<StandingPanelContextValue>(
    () => ({
      accountId,
      displayName: profileDisplayName,
      avatarUrl: profileAvatarUrl,
      profileKind: subjectProfileKind,
      shellVariant,
      showDiscoverLink,
      kind: activeKind,
      counts: liveCounts,
      isSelf,
      isDaoSubject,
      query,
      setQuery,
      searchSettled,
      viewerAccountId: viewerAccountId ?? null,
      isConnected,
      filteredAccounts,
      mergedPendingIds,
      loadError,
      actionError,
      summary,
      emptyState,
      clearSearch,
      showSubjectSkeleton,
      countsLoading,
      showListSkeleton,
      isListRefreshing,
      isLoadingMore,
      relationshipSynced,
      showLoadMoreSentinel,
      loadMoreRef,
      footerSummary,
      handleUpdateStanding,
      listKey,
      retryLoad,
      navigateKind,
      scrollRootRef,
    }),
    [
      accountId,
      actionError,
      liveCounts,
      countsLoading,
      clearSearch,
      emptyState,
      filteredAccounts,
      footerSummary,
      handleUpdateStanding,
      isConnected,
      isDaoSubject,
      isListRefreshing,
      isLoadingMore,
      isSelf,
      activeKind,
      relationshipSynced,
      listKey,
      loadError,
      mergedPendingIds,
      navigateKind,
      profileAvatarUrl,
      profileDisplayName,
      subjectProfileKind,
      query,
      retryLoad,
      searchSettled,
      shellVariant,
      showDiscoverLink,
      showListSkeleton,
      showLoadMoreSentinel,
      showSubjectSkeleton,
      summary,
      viewerAccountId,
      scrollRootRef,
    ]
  );

  return (
    <StandingPanelContext.Provider value={value}>
      {children}
    </StandingPanelContext.Provider>
  );
}

export function useStandingPanel(): StandingPanelContextValue {
  const context = useContext(StandingPanelContext);
  if (!context) {
    throw new Error(
      'useStandingPanel must be used within StandingPanelProvider'
    );
  }
  return context;
}
