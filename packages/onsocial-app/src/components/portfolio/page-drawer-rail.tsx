'use client';

import { useState } from 'react';
import { PageDrawerCollectionList } from '@/components/portfolio/page-drawer-collection';
import {
  PageDrawerHubsPanel,
  PageDrawerHubsSkeleton,
} from '@/components/portfolio/page-drawer-hubs';
import { PageDrawerScarcesPanel } from '@/components/portfolio/page-drawer-scarces';
import {
  isProfileFeedTab,
  type PortfolioRailTab,
} from '@/components/portfolio/profile-feed-tabs';
import {
  ProfileFeedClient,
  type ProfileFeedTab,
} from '@/features/home/profile-feed-client';
import type { AppView } from '@/features/scarces/apps-data';
import type { ProfileCreatedPeek } from '@/lib/fetch-profile-peeks';
import type { PortfolioHoldingPeek } from '@/lib/portfolio-holdings';
import type { ProfileStoreShelf as ProfileStoreShelfData } from '@/lib/profile-store-types';

export interface PageDrawerRailPanelsProps {
  pageAccountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  tab: PortfolioRailTab;
  postCount: number;
  storeShelf: ProfileStoreShelfData;
  createdPeeks: ProfileCreatedPeek[];
  holdings: PortfolioHoldingPeek[];
  ownedHubs: AppView[];
  hubsPending?: boolean;
}

function defaultFeedTab(tab: PortfolioRailTab): ProfileFeedTab {
  return isProfileFeedTab(tab) ? tab : 'posts';
}

/** Active rail tab content inside the page drawer. */
export function PageDrawerRailPanels({
  pageAccountId,
  profileName,
  avatarUrl,
  tab,
  postCount,
  storeShelf,
  createdPeeks,
  holdings,
  ownedHubs,
  hubsPending = false,
}: PageDrawerRailPanelsProps) {
  const feedActive = isProfileFeedTab(tab);
  const [feedVisited, setFeedVisited] = useState(feedActive);
  const [keptFeedTab, setKeptFeedTab] = useState<ProfileFeedTab>(() =>
    defaultFeedTab(tab)
  );
  // Adjust during render when the rail returns to a feed tab (React docs).
  if (feedActive) {
    if (!feedVisited) setFeedVisited(true);
    if (tab !== keptFeedTab) setKeptFeedTab(tab);
  }

  return (
    <div className="page-drawer-sections">
      {feedVisited ? (
        <div hidden={!feedActive}>
          <ProfileFeedClient
            key={pageAccountId}
            accountId={pageAccountId}
            postCount={postCount}
            tab={feedActive ? tab : keptFeedTab}
          />
        </div>
      ) : null}
      {tab === 'scarces' ? (
        <PageDrawerScarcesPanel
          pageAccountId={pageAccountId}
          profileName={profileName}
          avatarUrl={avatarUrl}
          storeShelf={storeShelf}
          createdPeeks={createdPeeks}
        />
      ) : null}
      {tab === 'collection' ? (
        <PageDrawerCollectionList
          pageAccountId={pageAccountId}
          initialHoldings={holdings}
        />
      ) : null}
      {tab === 'hubs' ? (
        hubsPending && ownedHubs.length === 0 ? (
          <PageDrawerHubsSkeleton />
        ) : (
          <PageDrawerHubsPanel hubs={ownedHubs} />
        )
      ) : null}

      <div className="page-drawer-scroll-end" aria-hidden />
    </div>
  );
}
