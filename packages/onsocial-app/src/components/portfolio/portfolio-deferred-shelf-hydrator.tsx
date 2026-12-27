'use client';

import { useEffect } from 'react';
import { usePortfolioDrawerDataHydrate } from '@/contexts/portfolio-drawer-data-context';
import { usePortfolioShelfHydrate } from '@/contexts/portfolio-shelf-context';
import { usePortfolioPostPeeksHydrate } from '@/contexts/portfolio-post-peeks-context';
import { usePortfolioPostsSeedHydrate } from '@/contexts/portfolio-posts-seed-context';
import type { PortfolioPostsSeedResult } from '@/lib/load-portfolio-posts-seed';
import type {
  ProfileCreatedPeek,
  ProfilePostPeek,
} from '@/lib/fetch-profile-peeks';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import type { PortfolioHoldingPeek } from '@/lib/portfolio-holdings';
import type { ProfileGuildSummary } from '@/lib/profile-guilds';
import type { ProfileStoreShelf } from '@/lib/profile-store-types';

/** Pushes streamed SSR peeks + drawer meta into portfolio drawer contexts. */
export function PortfolioDeferredShelfHydrator({
  postPeeks,
  createdPeeks,
  storeShelf,
  holdings,
  holdingsKnown,
  postsSeed,
  guilds,
  drawerMeta,
}: {
  postPeeks: ProfilePostPeek[];
  createdPeeks: ProfileCreatedPeek[];
  storeShelf: ProfileStoreShelf;
  holdings: PortfolioHoldingPeek[];
  holdingsKnown: boolean;
  postsSeed: PortfolioPostsSeedResult;
  guilds: ProfileGuildSummary[];
  drawerMeta: PageDrawerMeta;
}) {
  const hydratePosts = usePortfolioPostPeeksHydrate();
  const hydratePostsSeed = usePortfolioPostsSeedHydrate();
  const hydrateShelf = usePortfolioShelfHydrate();
  const hydrateDrawerData = usePortfolioDrawerDataHydrate();

  useEffect(() => {
    hydratePosts(postPeeks);
    hydratePostsSeed(
      postsSeed.known
        ? {
            status: 'ready',
            accountId: postsSeed.accountId,
            posts: postsSeed.posts,
            hasMore: postsSeed.hasMore,
            nextBeforeBlockHeight: postsSeed.nextBeforeBlockHeight,
            nextBeforeEventKey: postsSeed.nextBeforeEventKey,
            pinnedPost: postsSeed.pinnedPost,
          }
        : { status: 'error', accountId: postsSeed.accountId }
    );
    hydrateShelf({
      createdPeeks,
      storeShelf,
      holdings,
      holdingsState: holdingsKnown ? 'ready' : 'error',
    });
    hydrateDrawerData({ drawerMeta, guilds });
  }, [
    createdPeeks,
    drawerMeta,
    guilds,
    holdings,
    holdingsKnown,
    hydrateDrawerData,
    hydratePosts,
    hydratePostsSeed,
    hydrateShelf,
    postPeeks,
    postsSeed,
    storeShelf,
  ]);

  return null;
}
