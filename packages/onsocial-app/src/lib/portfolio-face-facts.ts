import { cache } from 'react';
import type { JobSearchRow, OfferRecord } from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';

/** Standing offers for the face meta line. `known` is false when the read failed. */
export const loadPortfolioFaceOffers = cache(
  async (
    accountId: string
  ): Promise<{ offers: OfferRecord[]; known: boolean }> => {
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
