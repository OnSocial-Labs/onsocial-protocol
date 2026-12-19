import { cache } from 'react';
import type { JobSearchRow, OfferRecord } from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';

/** Standing offers for the face meta line. `known` is false when the read failed. */
export const loadPortfolioFaceOffers = cache(
  async (
    accountId: string
  ): Promise<{ offers: OfferRecord[]; known: boolean }> => {
    // Playwright stubs `/api/offers` in the browser. SSR `/data/keys` is live,
    // so a successful empty read would skip that stub and hide the meta line.
    if (process.env.E2E_GRAPH_STUBS === '1') {
      return { offers: [], known: false };
    }
    try {
      const os = createServerOnSocialClient();
      return { offers: await os.offers.list(accountId), known: true };
    } catch {
      return { offers: [], known: false };
    }
  }
);

/** Open roles for an org meta line. Person and DAO faces do not call this. */
export const loadPortfolioFaceJobs = cache(
  async (accountId: string): Promise<JobSearchRow[]> => {
    try {
      const os = createServerOnSocialClient();
      return await os.query.jobs.forAccount(accountId);
    } catch {
      return [];
    }
  }
);
