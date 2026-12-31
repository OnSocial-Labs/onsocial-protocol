import { SOCIAL_SPEND_CONTRACT } from '@/lib/app-config';
import { normalizeFtBalanceYocto, viewNearContract } from '@/lib/app-near-rpc';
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
  const [support, salesPage, salesTotal, listings] = await Promise.allSettled([
    viewNearContract<unknown>(SOCIAL_SPEND_CONTRACT, 'get_target_balance', {
      account_id: key,
    }).then((raw) => normalizeFtBalanceYocto(raw).toString()),
    fetchScarceCreatorEarnings(key, { limit: 40 }),
    fetchScarceCreatorEarningsTotal(key),
    fetchListingActions(key),
  ]);
  return {
    ...empty,
    claimableYocto: support.status === 'fulfilled' ? support.value : '0',
    salesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.totalYocto : '0',
    salesKindSalesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.salesYocto : '0',
    salesKindRoyaltiesYocto:
      salesTotal.status === 'fulfilled' ? salesTotal.value.royaltiesYocto : '0',
    salesItems: salesPage.status === 'fulfilled' ? salesPage.value.items : [],
    salesHasMore:
      salesPage.status === 'fulfilled' ? salesPage.value.hasMore : false,
    salesFetchedAt: salesPage.status === 'fulfilled' ? Date.now() : 0,
    listingActions: listings.status === 'fulfilled' ? listings.value.items : [],
    listingsFetchedAt: Date.now(),
    listingsLoaded: true,
    listingsFailed:
      listings.status !== 'fulfilled' || Boolean(listings.value.failed),
  };
}
