import {
  fetchProfileCreatedPeeks,
  fetchProfilePostPeeks,
} from '@/lib/fetch-profile-peeks';
import { fetchPageDrawerMeta } from '@/lib/fetch-page-drawer-meta';
import { fetchProfileGuilds } from '@/lib/profile-guilds';
import { fetchProfileHoldingsPeeks } from '@/lib/fetch-profile-holdings';
import { loadPortfolioPostsSeed } from '@/lib/load-portfolio-posts-seed';
import { fetchProfileStoreShelf } from '@/lib/fetch-profile-store';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import { PortfolioDeferredShelfHydrator } from '@/components/portfolio/portfolio-deferred-shelf-hydrator';

/** Stream below-fold drawer data after the portfolio hero paints. */
export async function PortfolioDeferredShelf({
  accountId,
  drawerName,
  drawerTags = [],
  guildCountHint = 0,
  postCountHint = 0,
}: {
  accountId: string;
  drawerName: string;
  drawerTags?: string[];
  guildCountHint?: number;
  postCountHint?: number;
}) {
  const [
    postPeeks,
    createdPeeks,
    storeShelf,
    holdingsResult,
    guilds,
    drawerMetaBase,
    postsSeed,
  ] = await Promise.all([
    fetchProfilePostPeeks(accountId),
    fetchProfileCreatedPeeks(accountId),
    fetchProfileStoreShelf(accountId),
    fetchProfileHoldingsPeeks(accountId),
    fetchProfileGuilds(accountId),
    fetchPageDrawerMeta(accountId, {
      profileName: drawerName,
      profileTags: drawerTags,
      guildCount: guildCountHint,
      postCount: postCountHint,
    }),
    loadPortfolioPostsSeed(accountId),
  ]);
  const drawerMeta: PageDrawerMeta = {
    ...drawerMetaBase,
    guildCount: Math.max(guilds.length, drawerMetaBase.guildCount ?? 0),
    postCount: Math.max(postCountHint, drawerMetaBase.postCount ?? 0),
  };

  return (
    <PortfolioDeferredShelfHydrator
      postPeeks={postPeeks}
      createdPeeks={createdPeeks}
      storeShelf={storeShelf}
      holdings={holdingsResult.items}
      holdingsKnown={holdingsResult.known}
      postsSeed={postsSeed}
      guilds={guilds}
      drawerMeta={drawerMeta}
    />
  );
}
