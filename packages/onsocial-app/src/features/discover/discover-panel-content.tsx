'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { ProfileSocialList } from '@/components/panels/profile-social-list';
import { ProfileSocialListSkeleton } from '@/components/panels/profile-social-list-row';
import { OsAppChromePage } from '@onsocial/ui';
import { DiscoverDaosPanel } from '@/features/discover/discover-daos-panel';
import { DiscoverGuildsPanel } from '@/features/discover/discover-guilds-panel';
import { DiscoverHubsPanel } from '@/features/discover/discover-hubs-panel';
import { DiscoverFocusListPanel } from '@/features/discover/discover-focus-list-panel';
import { DiscoverTabLead } from '@/features/discover/discover-tab-lead';
import { useDiscoverPanel } from '@/features/discover/discover-panel-context';
import { DiscoverRecommendedPeek } from '@/features/discover/discover-recommended-peek';
import { DiscoverCatalogResults } from '@/features/discover/discover-catalog-results';
import { isDiscoverCatalogQuery } from '@/features/discover/discover-catalog';
import { DiscoverTrendingPanel } from '@/features/discover/discover-trending-panel';
import { DiscoverFaceFilterRail } from '@/features/discover/discover-face-filter-rail';
import type { DiscoverTab } from '@/features/discover/discover-tabs';
import { excludeRecommendedFromList } from '@/lib/discover-recommended';
import { discoverProfilesLead } from '@/lib/discover-tab-lead';
import { fetchOfferCounts } from '@/lib/profile-offers';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import { warmDropPanel } from '@/lib/thread-first-page';

export function DiscoverPanelContent() {
  useEffect(() => {
    warmDropPanel();
  }, []);
  const [recommendedShownIds, setRecommendedShownIds] = useState<string[]>([]);
  const handleRecommendedShownIds = useCallback((ids: string[]) => {
    setRecommendedShownIds((prev) => {
      if (
        prev.length === ids.length &&
        prev.every((id, index) => id === ids[index])
      ) {
        return prev;
      }
      return ids;
    });
  }, []);
  const {
    listAccounts,
    viewerAccountId,
    isConnected,
    loadError,
    actionError,
    emptyState,
    isSearchEmpty,
    searchSettled,
    tab,
    setTab,
    topicFilterPrefix,
    query,
    face,
    industry,
    craft,
    faceCounts,
    showListSkeleton,
    isListRefreshing,
    isLoadingMore,
    relationshipSynced,
    showLoadMoreSentinel,
    loadMoreRef,
    footerSummary,
    listKey,
    clearSearch,
    retryLoad,
    isStandingPendingForTarget,
    handleUpdateStanding,
    initialTrending,
  } = useDiscoverPanel();
  const [visitedTabs, setVisitedTabs] = useState(
    () => new Set<DiscoverTab>([tab])
  );
  if (!visitedTabs.has(tab)) {
    setVisitedTabs(new Set([...visitedTabs, tab]));
  }
  const profilesForList = useMemo(
    () => excludeRecommendedFromList(listAccounts, recommendedShownIds),
    [listAccounts, recommendedShownIds]
  );
  const offerAccountKey = profilesForList
    .filter((account) => account.offerCount == null)
    .map((account) => account.accountId)
    .slice(0, 40)
    .join(',');
  const [offerCounts, setOfferCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const ids = offerAccountKey ? offerAccountKey.split(',') : [];
    if (ids.length === 0) return;
    const controller = new AbortController();
    void fetchOfferCounts(ids, controller.signal)
      .then((counts) => {
        if (!controller.signal.aborted) setOfferCounts(counts);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [offerAccountKey]);
  const profilesWithOffers = useMemo(
    () =>
      profilesForList.map((account) => {
        if (account.offerCount != null) return account;
        const offerCount = offerCounts[account.accountId];
        return offerCount ? { ...account, offerCount } : account;
      }),
    [offerCounts, profilesForList]
  );
  const hasPaintedRows = profilesForList.length > 0;
  const loadingPresentation = isLoadingMore
    ? resolveAppLoadingPresentation('appending', { hasPaintedRows })
    : showListSkeleton
      ? resolveAppLoadingPresentation('cold', { hasPaintedRows })
      : isListRefreshing
        ? resolveAppLoadingPresentation('refreshing', { hasPaintedRows })
        : null;
  const errorPresentation = loadError
    ? resolveAppLoadingPresentation('error', { hasPaintedRows })
    : null;
  const showProfilesSkeleton = loadingPresentation === 'skeleton';
  const showListRefreshing = loadingPresentation === 'preserve';
  const showAppendPending = loadingPresentation === 'append-pending';
  const hasRecommended = recommendedShownIds.length > 0;
  // Typed search on Moving is catalog-owned. Keep Moving mounted + hidden so
  // clear search restores the warm board without remount / re-fade.
  const showMovingCatalog =
    tab === 'trending' && isDiscoverCatalogQuery(query);
  const movingVisible = tab === 'trending' && !showMovingCatalog;
  return (
    <OsAppChromePage className="discover-panel">
      {visitedTabs.has('trending') ? (
        <div hidden={!movingVisible}>
          <DiscoverTrendingPanel
            onOpenTab={setTab}
            initial={initialTrending}
            active={movingVisible}
          />
        </div>
      ) : null}

      {showMovingCatalog ? <DiscoverCatalogResults query={query} /> : null}

      {visitedTabs.has('profiles') ? (
        <div hidden={tab !== 'profiles'}>
          <DiscoverTabLead>
            {discoverProfilesLead(faceCounts, face, industry, craft)}
          </DiscoverTabLead>
          <DiscoverFaceFilterRail />

          {loadError ? (
            errorPresentation === 'overlay' ? (
              <OsChromeListAlert message={loadError} onRetry={retryLoad} />
            ) : (
              <ListLoadError message={loadError} onRetry={retryLoad} />
            )
          ) : null}

          {actionError ? <OsChromeListAlert message={actionError} /> : null}

          <div
            id="discover-panel-profiles"
            role="tabpanel"
            aria-labelledby="discover-tab-profiles"
            className={`standing-panel-body${
              showListRefreshing ? ' is-refreshing' : ''
            }`}
          >
            <DiscoverRecommendedPeek
              onShownIdsChange={handleRecommendedShownIds}
            />

            <div className="discover-profiles-list-slot">
              {showProfilesSkeleton ? (
                <ProfileSocialListSkeleton rowVariant="discover" />
              ) : profilesForList.length === 0 ? (
                !hasRecommended && (!isSearchEmpty || searchSettled) ? (
                  <OsPageBodyAppear>
                    <div
                      className={`standing-panel-empty-block${
                        isSearchEmpty ? ' is-search' : ''
                      }`}
                    >
                      <div className="standing-panel-empty-state">
                        <p className="standing-panel-empty-primary">
                          {emptyState.primary}
                        </p>
                        {emptyState.secondary ? (
                          <p className="standing-panel-empty-secondary">
                            {emptyState.secondary}
                          </p>
                        ) : null}
                        {emptyState.showClearSearch ? (
                          <div className="standing-panel-empty-actions">
                            <OsEmptyAction onClick={clearSearch}>
                              Clear search
                            </OsEmptyAction>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </OsPageBodyAppear>
                ) : null
              ) : (
                <ProfileSocialList
                  accounts={profilesWithOffers}
                  listKey={listKey}
                  viewerAccountId={viewerAccountId}
                  showSolidarityBadge
                  standingTimeMode="viewer-only"
                  viewerRelationshipsLoading={
                    isConnected &&
                    Boolean(viewerAccountId) &&
                    !relationshipSynced
                  }
                  canUpdateStandingFor={(account) =>
                    isConnected &&
                    Boolean(viewerAccountId) &&
                    viewerAccountId !== account.accountId
                  }
                  isPendingFor={isStandingPendingForTarget}
                  onUpdateStanding={(account, shouldStand) => {
                    if (
                      !viewerAccountId ||
                      viewerAccountId === account.accountId
                    ) {
                      return;
                    }
                    void handleUpdateStanding(account, shouldStand);
                  }}
                  loadMoreSentinelRef={loadMoreRef}
                  footerSummary={footerSummary}
                  isLoadingMore={showAppendPending}
                  showLoadMoreSentinel={showLoadMoreSentinel}
                  directoryLine={
                    face === 'offers' || face === 'hiring' ? face : undefined
                  }
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

      {visitedTabs.has('daos') ? (
        <div hidden={tab !== 'daos'}>
          <DiscoverDaosPanel />
        </div>
      ) : null}

      {visitedTabs.has('guilds') ? (
        <div hidden={tab !== 'guilds'}>
          <DiscoverGuildsPanel />
        </div>
      ) : null}

      {visitedTabs.has('hubs') ? (
        <div hidden={tab !== 'hubs'}>
          <DiscoverHubsPanel />
        </div>
      ) : null}

      {visitedTabs.has('topics') ? (
        <div hidden={tab !== 'topics'}>
          <DiscoverFocusListPanel
            kind="hashtag"
            filterPrefix={topicFilterPrefix}
            tabId="discover-panel-topics"
            initialRows={initialTrending?.topics ?? null}
          />
        </div>
      ) : null}

      {visitedTabs.has('tickers') ? (
        <div hidden={tab !== 'tickers'}>
          <DiscoverFocusListPanel
            kind="ticker"
            filterPrefix={topicFilterPrefix}
            tabId="discover-panel-tickers"
            initialRows={initialTrending?.tickers ?? null}
          />
        </div>
      ) : null}
    </OsAppChromePage>
  );
}
