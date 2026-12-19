import { cache } from 'react';
import { fetchOwnedScarcesPage } from '@/features/market/market-listings';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import {
  PAGE_DRAWER_HOLDINGS_PEEK,
  toPortfolioHoldingPeek,
  type PortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';

/** Indexer holdings for the drawer tab. No per-token chain read. */
export type ProfileHoldingsPeekResult = {
  items: PortfolioHoldingPeek[];
  /** False when the read failed. Empty items with known true means none held. */
  known: boolean;
};

/** First-page Collectibles peeks for the page drawer — streamed with Store. */
export const fetchProfileHoldingsPeeks = cache(
  async (accountId: string): Promise<ProfileHoldingsPeekResult> => {
    const owner = accountId.trim();
    if (!owner) return { items: [], known: true };
    try {
      let client: ReturnType<typeof createServerOnSocialClient> | undefined;
      try {
        client = createServerOnSocialClient();
      } catch {
        client = undefined;
      }
      const page = await fetchOwnedScarcesPage(owner, {
        pageSize: PAGE_DRAWER_HOLDINGS_PEEK,
        hydrateTokenMeta: false,
        ...(client ? { client } : {}),
      });
      return {
        items: page.items.map(toPortfolioHoldingPeek),
        known: true,
      };
    } catch {
      return { items: [], known: false };
    }
  }
);
