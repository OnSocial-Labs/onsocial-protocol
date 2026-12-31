import { BOOST_CONTRACT, SOCIAL_SPEND_CONTRACT } from '@/lib/app-config';
import { normalizeFtBalanceYocto, viewNearContract } from '@/lib/app-near-rpc';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { fetchListingActions } from '@/features/scarces/listing-actions';
import {
  fetchScarceCreatorEarnings,
  fetchScarceCreatorEarningsTotal,
} from '@/lib/scarce-creator-earnings';
import {
  emptyOwnerPayoutMarks,
  type OwnerPayoutMarksSnapshot,
} from '@/lib/owner-payout-marks-cache';

/** Owner payout marks for the first HTML of your own profile. */
export async function loadOwnerPayoutMarksServer(
  accountId: string
): Promise<OwnerPayoutMarksSnapshot> {
  const key = accountId.trim().toLowerCase();
  const empty = emptyOwnerPayoutMarks(key);
  if (!key) return empty;
  let os: ReturnType<typeof createServerOnSocialClient> | null = null;
  try {
    os = createServerOnSocialClient();
  } catch {
    os = null;
  }
  const [support, salesPage, salesTotal, listings, boost] =
    await Promise.allSettled([
      viewNearContract<unknown>(SOCIAL_SPEND_CONTRACT, 'get_target_balance', {
        account_id: key,
      }).then((raw) => normalizeFtBalanceYocto(raw).toString()),
      os
        ? fetchScarceCreatorEarnings(key, {
            limit: 40,
            client: os,
            enrich: false,
          })
        : Promise.reject(new Error('server client unavailable')),
      os
        ? fetchScarceCreatorEarningsTotal(key, os)
        : Promise.reject(new Error('server client unavailable')),
      os
        ? fetchListingActions(key, { client: os })
        : Promise.reject(new Error('server client unavailable')),
      viewNearContract<{ locked_amount?: unknown }>(
        BOOST_CONTRACT,
        'get_account',
        { account_id: key }
      ).then((raw) => normalizeFtBalanceYocto(raw?.locked_amount).toString()),
    ]);
  return {
    ...empty,
    claimableYocto: support.status === 'fulfilled' ? support.value : null,
    salesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.totalYocto : null,
    salesKindSalesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.salesYocto : '0',
    salesKindRoyaltiesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.royaltiesYocto : '0',
    salesItems: salesPage.status === 'fulfilled' ? salesPage.value.items : [],
    salesHasMore:
      salesPage.status === 'fulfilled' ? salesPage.value.hasMore : false,
    salesFetchedAt: salesPage.status === 'fulfilled' ? Date.now() : 0,
    listingActions: listings.status === 'fulfilled' ? listings.value.items : [],
    listingsFetchedAt: listings.status === 'fulfilled' ? Date.now() : 0,
    listingsLoaded: listings.status === 'fulfilled' && !listings.value.failed,
    listingsFailed:
      listings.status === 'fulfilled' && Boolean(listings.value.failed),
    boostLockedYocto: boost.status === 'fulfilled' ? boost.value : null,
  };
}
