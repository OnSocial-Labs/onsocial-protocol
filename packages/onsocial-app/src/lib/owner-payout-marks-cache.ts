import { createAppCache } from '@/lib/app-cache';
import type { ListingActionItem } from '@/features/scarces/listing-actions';
import { fetchListingActions } from '@/features/scarces/listing-actions';
import {
  fetchScarceCreatorEarnings,
  fetchScarceCreatorEarningsTotal,
  type ScarceCreatorEarningRow,
} from '@/lib/scarce-creator-earnings';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';
import {
  fetchBoostAccount,
  parseYoctoOrZero,
} from '@/features/boost/boost-position';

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
  /** Locked SOCIAL for the Boost mark. Null until that read is known. */
  boostLockedYocto: string | null;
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

export function ownerPayoutMarksFresh(accountId: string): boolean {
  const key = marksKey(accountId);
  return Boolean(key) && marks.has(key) && !marks.stale(key);
}

export function ownerPayoutMarksSeedComplete(
  snapshot: OwnerPayoutMarksSnapshot | null | undefined
): boolean {
  return Boolean(
    snapshot &&
      snapshot.claimableYocto != null &&
      snapshot.salesYocto != null &&
      snapshot.listingsLoaded &&
      snapshot.boostLockedYocto != null
  );
}

export function subscribeOwnerPayoutMarks(
  accountId: string,
  listener: () => void
): () => void {
  return marks.subscribeKeys([marksKey(accountId)], listener);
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
    boostLockedYocto: null,
  };
}

/** Warm the owner row so Boost / Messages / gift / sales / listings paint with the header. */
export function preloadOwnerPayoutMarks(accountId: string): void {
  const key = marksKey(accountId);
  if (!key) return;
  if (marks.has(key) && !marks.stale(key)) return;
  void marks.load(key, async () => {
    const current = marks.peek(key) ?? emptyOwnerPayoutMarks(key);
    const [support, salesPage, salesTotal, listings, boost] =
      await Promise.allSettled([
        fetchProfileSupportBalanceYocto(key),
        fetchScarceCreatorEarnings(key, { limit: 40 }),
        fetchScarceCreatorEarningsTotal(key),
        fetchListingActions(key),
        fetchBoostAccount(key),
      ]);
    return {
      ...current,
      accountId: key,
      claimableYocto:
        support.status === 'fulfilled'
          ? support.value.toString()
          : (current.claimableYocto ?? '0'),
      salesYocto:
        salesTotal.status === 'fulfilled'
          ? salesTotal.value.totalYocto
          : (current.salesYocto ?? '0'),
      salesKindSalesYocto:
        salesTotal.status === 'fulfilled'
          ? salesTotal.value.salesYocto
          : current.salesKindSalesYocto || '0',
      salesKindRoyaltiesYocto:
        salesTotal.status === 'fulfilled'
          ? salesTotal.value.royaltiesYocto
          : current.salesKindRoyaltiesYocto || '0',
      salesItems:
        salesPage.status === 'fulfilled'
          ? salesPage.value.items
          : current.salesItems,
      salesHasMore:
        salesPage.status === 'fulfilled'
          ? salesPage.value.hasMore
          : current.salesHasMore,
      salesFetchedAt:
        salesPage.status === 'fulfilled' ? Date.now() : current.salesFetchedAt,
      listingActions:
        listings.status === 'fulfilled'
          ? listings.value.items
          : current.listingActions,
      listingsFetchedAt: Date.now(),
      listingsLoaded: true,
      listingsFailed:
        listings.status !== 'fulfilled'
          ? current.listingActions.length === 0
          : Boolean(listings.value.failed),
      boostLockedYocto:
        boost.status === 'fulfilled'
          ? parseYoctoOrZero(boost.value.locked_amount).toString()
          : current.boostLockedYocto,
    };
  });
}
