import { createAppCache } from '@/lib/app-cache';
import type { ListingActionItem } from '@/features/scarces/listing-actions';
import { fetchListingActions } from '@/features/scarces/listing-actions';
import {
  fetchScarceCreatorEarnings,
  fetchScarceCreatorEarningsTotal,
  type ScarceCreatorEarningRow,
} from '@/lib/scarce-creator-earnings';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';

export type OwnerPayoutMarksSnapshot = {
  accountId: string;
  claimableYocto: string | null;
  salesYocto: string | null;
  salesKindSalesYocto: string;
  salesKindRoyaltiesYocto: string;
  salesItems: ScarceCreatorEarningRow[];
  salesHasMore: boolean;
  salesFetchedAt: number;
  listingActions: ListingActionItem[];
  listingsFetchedAt: number;
  listingsLoaded: boolean;
  listingsFailed: boolean;
};

const marks = createAppCache<OwnerPayoutMarksSnapshot>({
  name: 'owner-payout-marks',
  max: 8,
  staleMs: 30_000,
  viewer: true,
});

function marksKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

export function peekOwnerPayoutMarks(
  accountId: string
): OwnerPayoutMarksSnapshot | undefined {
  return marks.peek(marksKey(accountId));
}

export function writeOwnerPayoutMarks(
  snapshot: OwnerPayoutMarksSnapshot
): void {
  marks.set(marksKey(snapshot.accountId), snapshot);
}

export function clearOwnerPayoutMarksCacheForTests(): void {
  marks.clear();
}

export function emptyOwnerPayoutMarks(
  accountId: string
): OwnerPayoutMarksSnapshot {
  return {
    accountId: marksKey(accountId),
    claimableYocto: null,
    salesYocto: null,
    salesKindSalesYocto: '0',
    salesKindRoyaltiesYocto: '0',
    salesItems: [],
    salesHasMore: false,
    salesFetchedAt: 0,
    listingActions: [],
    listingsFetchedAt: 0,
    listingsLoaded: false,
    listingsFailed: false,
  };
}

/** Warm the owner row so Boost / Messages / gift / sales / listings paint with the header. */
export function preloadOwnerPayoutMarks(accountId: string): void {
  const key = marksKey(accountId);
  if (!key) return;
  if (marks.has(key) && !marks.stale(key)) return;
  void marks.load(key, async () => {
    const current = marks.peek(key) ?? emptyOwnerPayoutMarks(key);
    const [support, salesPage, salesTotal, listings] = await Promise.allSettled(
      [
        fetchProfileSupportBalanceYocto(key),
        fetchScarceCreatorEarnings(key, { limit: 40 }),
        fetchScarceCreatorEarningsTotal(key),
        fetchListingActions(key),
      ]
    );
    return {
      ...current,
      accountId: key,
      claimableYocto:
        support.status === 'fulfilled' ? support.value.toString() : '0',
      salesYocto:
        salesTotal.status === 'fulfilled' ? salesTotal.value.totalYocto : '0',
      salesKindSalesYocto:
        salesTotal.status === 'fulfilled' ? salesTotal.value.salesYocto : '0',
      salesKindRoyaltiesYocto:
        salesTotal.status === 'fulfilled'
          ? salesTotal.value.royaltiesYocto
          : '0',
      salesItems: salesPage.status === 'fulfilled' ? salesPage.value.items : [],
      salesHasMore:
        salesPage.status === 'fulfilled' ? salesPage.value.hasMore : false,
      salesFetchedAt: salesPage.status === 'fulfilled' ? Date.now() : 0,
      listingActions:
        listings.status === 'fulfilled' ? listings.value.items : [],
      listingsFetchedAt: Date.now(),
      listingsLoaded: true,
      listingsFailed:
        listings.status !== 'fulfilled' || Boolean(listings.value.failed),
    };
  });
}
