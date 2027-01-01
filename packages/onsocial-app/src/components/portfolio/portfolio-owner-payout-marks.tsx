'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  FireFillIcon,
  GiftFillIcon,
  MessageFillIcon,
  ShopFillIcon,
  TrophyFillIcon,
} from '@onsocial/ui';
import {
  PortfolioListingActionsMark,
  PortfolioListingActionsSheet,
} from '@/components/portfolio/portfolio-listing-actions-sheet';
import { BOOST_CLAIM_DUST_YOCTO } from '@/features/boost/boost-position';
import { useBoostSheet } from '@/features/boost/boost-sheet-host';
import { useBoostPosition } from '@/features/boost/use-boost-position';
import { useRallySheet } from '@/features/rally/rally-sheet-host';
import { PortfolioScarceEarningsSheet } from '@/components/portfolio/portfolio-scarce-earnings-sheet';
import { PortfolioSupportCollectInfoSheet } from '@/components/portfolio/portfolio-support-collect-info-sheet';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import {
  fetchListingActions,
  type ListingActionItem,
} from '@/features/scarces/listing-actions';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import {
  formatPortfolioUnreadBadge,
  portfolioMessagesAriaLabel,
  useDmUnreadCount,
} from '@/features/messages/dm-read-cursor';
import { messagesPath } from '@/lib/app-routes';
import { extractNearTransactionHashes } from '@/lib/app-near-rpc';
import { refreshAppSocialBalanceAfterClaim } from '@/lib/app-social-balance-sync';
import { formatSocialCompact } from '@/lib/format-social-balance';
import {
  fetchScarceCreatorEarnings,
  fetchScarceCreatorEarningsTotal,
  formatEarningsNearCompact,
  type ScarceCreatorEarningRow,
} from '@/lib/scarce-creator-earnings';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';
import {
  emptyOwnerPayoutMarks,
  ownerPayoutMarksFresh,
  ownerPayoutMarksSeedComplete,
  peekOwnerPayoutMarks,
  subscribeOwnerPayoutMarks,
  writeOwnerPayoutMarks,
  type OwnerPayoutMarksSnapshot,
} from '@/lib/owner-payout-marks-cache';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface PortfolioOwnerPayoutMarksProps {
  accountId: string;
  initialMarks?: OwnerPayoutMarksSnapshot | null;
}

/**
 * Owner face — Boost and Messages paint immediately. Listings, gift,
 * sales, and Rally join when those reads are known and above zero.
 */
export function PortfolioOwnerPayoutMarks({
  accountId,
  initialMarks = null,
}: PortfolioOwnerPayoutMarksProps) {
  const router = useRouter();
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const { openBoostSheet } = useBoostSheet();
  const subscribeMarks = useCallback(
    (listener: () => void) => subscribeOwnerPayoutMarks(accountId, listener),
    [accountId]
  );
  const cachedMarks = useSyncExternalStore(
    subscribeMarks,
    () => peekOwnerPayoutMarks(accountId) ?? initialMarks,
    () => initialMarks ?? peekOwnerPayoutMarks(accountId) ?? null
  );
  const seedMarks = cachedMarks ?? initialMarks;
  const [claimableYocto, setClaimableYocto] = useState<bigint | null>(() =>
    seedMarks?.claimableYocto != null ? BigInt(seedMarks.claimableYocto) : null
  );
  const [salesYocto, setSalesYocto] = useState<string | null>(
    () => seedMarks?.salesYocto ?? null
  );
  const [salesKindSalesYocto, setSalesKindSalesYocto] = useState(
    () => seedMarks?.salesKindSalesYocto ?? '0'
  );
  const [salesKindRoyaltiesYocto, setSalesKindRoyaltiesYocto] = useState(
    () => seedMarks?.salesKindRoyaltiesYocto ?? '0'
  );
  const [salesItems, setSalesItems] = useState<ScarceCreatorEarningRow[]>(
    () => seedMarks?.salesItems ?? []
  );
  const [salesHasMore, setSalesHasMore] = useState(
    () => seedMarks?.salesHasMore ?? false
  );
  const [salesFetchedAt, setSalesFetchedAt] = useState(
    () => seedMarks?.salesFetchedAt ?? 0
  );
  const [listingActions, setListingActions] = useState<ListingActionItem[]>(
    () => seedMarks?.listingActions ?? []
  );
  const [listingsFetchedAt, setListingsFetchedAt] = useState(
    () => seedMarks?.listingsFetchedAt ?? 0
  );
  const [listingsLoaded, setListingsLoaded] = useState(
    () => seedMarks?.listingsLoaded ?? false
  );
  const [listingsFailed, setListingsFailed] = useState(
    () => seedMarks?.listingsFailed ?? false
  );
  const listingActionsRef = useRef<ListingActionItem[]>(
    seedMarks?.listingActions ?? []
  );
  const [collectPending, setCollectPending] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [listingsOpen, setListingsOpen] = useState(false);
  const boost = useBoostPosition(accountId, {
    seedLockedYocto: seedMarks?.boostLockedYocto,
    skipMountRefresh: Boolean(
      seedMarks?.boostLockedYocto != null &&
        (ownerPayoutMarksSeedComplete(seedMarks) ||
          ownerPayoutMarksFresh(accountId))
    ),
  });
  const rally = useRallySheet();
  const unreadCount = useDmUnreadCount(accountId);
  const unreadBadge =
    unreadCount > 0 ? formatPortfolioUnreadBadge(unreadCount) : '';

  const refreshSupport = useCallback(
    async (options: { fresh?: boolean } = {}) => {
      try {
        const next = await fetchProfileSupportBalanceYocto(accountId, options);
        setClaimableYocto(next);
        const previous =
          peekOwnerPayoutMarks(accountId) ?? emptyOwnerPayoutMarks(accountId);
        writeOwnerPayoutMarks({
          ...previous,
          accountId,
          claimableYocto: next.toString(),
        });
      } catch {
        // Keep a painted gift. A failed refresh is not a zero balance.
        setClaimableYocto((current) => current ?? 0n);
      }
    },
    [accountId]
  );

  const refreshSales = useCallback(async () => {
    // Lifetime total is the indexer view. The sheet still seeds from this page.
    // A failed recent-sales page must not hide a total that already loaded.
    const [pageResult, totalsResult] = await Promise.allSettled([
      fetchScarceCreatorEarnings(accountId, { limit: 40 }),
      fetchScarceCreatorEarningsTotal(accountId),
    ]);
    if (totalsResult.status === 'fulfilled') {
      setSalesYocto(totalsResult.value.totalYocto);
      setSalesKindSalesYocto(totalsResult.value.salesYocto);
      setSalesKindRoyaltiesYocto(totalsResult.value.royaltiesYocto);
    } else {
      setSalesYocto((current) => current ?? '0');
      setSalesKindSalesYocto((current) => current || '0');
      setSalesKindRoyaltiesYocto((current) => current || '0');
    }
    if (pageResult.status === 'fulfilled') {
      setSalesItems(pageResult.value.items);
      setSalesHasMore(pageResult.value.hasMore);
      setSalesFetchedAt(Date.now());
    }
    const previous =
      peekOwnerPayoutMarks(accountId) ?? emptyOwnerPayoutMarks(accountId);
    writeOwnerPayoutMarks({
      ...previous,
      accountId,
      salesYocto:
        totalsResult.status === 'fulfilled'
          ? totalsResult.value.totalYocto
          : (previous.salesYocto ?? '0'),
      salesKindSalesYocto:
        totalsResult.status === 'fulfilled'
          ? totalsResult.value.salesYocto
          : previous.salesKindSalesYocto || '0',
      salesKindRoyaltiesYocto:
        totalsResult.status === 'fulfilled'
          ? totalsResult.value.royaltiesYocto
          : previous.salesKindRoyaltiesYocto || '0',
      salesItems:
        pageResult.status === 'fulfilled'
          ? pageResult.value.items
          : previous.salesItems,
      salesHasMore:
        pageResult.status === 'fulfilled'
          ? pageResult.value.hasMore
          : previous.salesHasMore,
      salesFetchedAt:
        pageResult.status === 'fulfilled'
          ? Date.now()
          : previous.salesFetchedAt,
    });
  }, [accountId]);

  const refreshListingActions = useCallback(async () => {
    let listingsFailed = false;
    try {
      const page = await fetchListingActions(accountId);
      listingsFailed = Boolean(page.failed);
      setListingsFailed(listingsFailed);
      if (
        !page.failed ||
        page.items.length > 0 ||
        listingActionsRef.current.length === 0
      ) {
        listingActionsRef.current = page.items;
        setListingActions(page.items);
      }
      setListingsFetchedAt(Date.now());
    } catch {
      listingsFailed = true;
      if (listingActionsRef.current.length === 0) {
        setListingsFailed(true);
      }
      setListingsFetchedAt(Date.now());
    } finally {
      setListingsLoaded(true);
      const previous =
        peekOwnerPayoutMarks(accountId) ?? emptyOwnerPayoutMarks(accountId);
      writeOwnerPayoutMarks({
        ...previous,
        accountId,
        listingActions: listingActionsRef.current,
        listingsFetchedAt: Date.now(),
        listingsLoaded: true,
        listingsFailed,
      });
    }
  }, [accountId]);

  const mountRefreshedAccountRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialMarks) return;
    if (peekOwnerPayoutMarks(accountId) === initialMarks) return;
    writeOwnerPayoutMarks(initialMarks);
  }, [accountId, initialMarks]);

  useEffect(() => {
    if (!seedMarks) return;
    if (claimableYocto == null && seedMarks.claimableYocto != null) {
      setClaimableYocto(BigInt(seedMarks.claimableYocto));
    }
    if (salesYocto == null && seedMarks.salesYocto != null) {
      setSalesYocto(seedMarks.salesYocto);
      setSalesKindSalesYocto(seedMarks.salesKindSalesYocto);
      setSalesKindRoyaltiesYocto(seedMarks.salesKindRoyaltiesYocto);
      setSalesItems(seedMarks.salesItems);
      setSalesHasMore(seedMarks.salesHasMore);
      setSalesFetchedAt(seedMarks.salesFetchedAt);
    }
    if (!listingsLoaded && seedMarks.listingsLoaded) {
      listingActionsRef.current = seedMarks.listingActions;
      setListingActions(seedMarks.listingActions);
      setListingsFetchedAt(seedMarks.listingsFetchedAt);
      setListingsLoaded(true);
      setListingsFailed(seedMarks.listingsFailed);
    }
  }, [claimableYocto, listingsLoaded, salesYocto, seedMarks]);

  useEffect(() => {
    if (mountRefreshedAccountRef.current === accountId) return;
    mountRefreshedAccountRef.current = accountId;
    const seeded = initialMarks ?? peekOwnerPayoutMarks(accountId);
    if (
      ownerPayoutMarksSeedComplete(seeded) &&
      (initialMarks != null || ownerPayoutMarksFresh(accountId))
    ) {
      return;
    }
    queueMicrotask(() => {
      void refreshSupport();
      void refreshSales();
      void refreshListingActions();
    });
  }, [
    accountId,
    initialMarks,
    refreshSupport,
    refreshSales,
    refreshListingActions,
  ]);

  useEffect(() => {
    // A failed read is not a zero lock. Caching 0 would mark Boost ready
    // and skip the next mount read.
    if (!boost.loaded || boost.status !== 'ready') return;
    const previous =
      peekOwnerPayoutMarks(accountId) ?? emptyOwnerPayoutMarks(accountId);
    const next = boost.lockedYocto.toString();
    if (previous.boostLockedYocto === next) return;
    writeOwnerPayoutMarks({
      ...previous,
      accountId,
      boostLockedYocto: next,
    });
  }, [accountId, boost.loaded, boost.lockedYocto, boost.status]);

  async function handleCollect() {
    if (collectPending || !claimableYocto || claimableYocto <= 0n) return;

    setCollectPending(true);
    try {
      const { client, accountId: signingAccountId, wallet } = await getClient();
      const payload = client.socialSpend.buildClaimTargetBalanceTransaction();
      const payment = await wallet.signAndSendTransaction({
        network: ACTIVE_NEAR_NETWORK,
        signerId: signingAccountId,
        receiverId: payload.receiverId,
        actions: payload.actions.map((action) => ({
          type: 'FunctionCall' as const,
          params: {
            methodName: action.methodName,
            args: action.args,
            gas: action.gas,
            deposit: action.deposit,
          },
        })),
      });
      const txHashes = extractNearTransactionHashes(payment);
      const confirmed = await trackTransaction({
        txHashes,
        successMessage: txToastSuccess.supportCollected,
        failureMessage: txToastError.claimSupportFailed,
      });
      if (confirmed) {
        setClaimableYocto(0n);
        setSupportOpen(false);
        await Promise.all([
          refreshSupport({ fresh: true }),
          refreshAppSocialBalanceAfterClaim(),
        ]);
      }
    } catch (cause) {
      if (!isWalletUserCancellation(cause)) {
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure(txToastError.claimSupportFailed),
        });
      }
    } finally {
      setCollectPending(false);
    }
  }

  const showSupport = claimableYocto != null && claimableYocto > 0n;
  const showSales = salesYocto != null && salesYocto !== '0';
  const showListings =
    listingsLoaded && (listingActions.length > 0 || listingsFailed);
  const showRally = rally.occasion.loaded && rally.mark.visible;

  const supportLabel = showSupport
    ? formatSocialCompact(claimableYocto!.toString())
    : '';
  const salesLabel = showSales ? formatEarningsNearCompact(salesYocto!) : '';
  const seededBoostYocto =
    cachedMarks?.boostLockedYocto != null
      ? BigInt(cachedMarks.boostLockedYocto)
      : null;
  const boostLockedYocto = boost.loaded
    ? boost.lockedYocto
    : (seededBoostYocto ?? 0n);
  const boostHasPosition = boostLockedYocto > 0n;
  const boostLabel = boostHasPosition
    ? formatSocialCompact(boostLockedYocto)
    : '';
  /** Fire nudges when rewards are collectable or the lock can be released. */
  const boostActionable =
    boostHasPosition &&
    (boost.canUnlock || boost.claimableYocto >= BOOST_CLAIM_DUST_YOCTO);

  return (
    <>
      <div className="portfolio-identity-gestures">
        <div
          className="portfolio-identity-gesture-row"
          role="group"
          aria-label="Payouts, listings, and messages"
        >
          {showListings ? (
            <PortfolioListingActionsMark
              count={listingActions.length}
              failed={listingsFailed}
              onOpen={() => setListingsOpen(true)}
            />
          ) : null}

          {showListings && (showSupport || showSales) ? (
            <span className="portfolio-identity-gesture-sep" aria-hidden>
              ·
            </span>
          ) : null}

          {showSupport ? (
            <button
              type="button"
              className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
              onClick={() => setSupportOpen(true)}
              aria-label={`${supportLabel} SOCIAL ready to collect`}
            >
              <span
                className="signal-group signal-group-reputation"
                aria-hidden
              >
                <span className="portfolio-payout-mark-icon portfolio-payout-mark-icon--nudge">
                  <GiftFillIcon className="portfolio-payout-mark-svg" />
                </span>
              </span>
              <span className="portfolio-payout-mark-amount">
                {supportLabel}
              </span>
            </button>
          ) : null}

          {showSupport && showSales ? (
            <span className="portfolio-identity-gesture-sep" aria-hidden>
              ·
            </span>
          ) : null}

          {showSales ? (
            <button
              type="button"
              className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
              onClick={() => setSalesOpen(true)}
              aria-label={`${salesLabel} NEAR from scarce sales`}
            >
              <span className="signal-group signal-group-endorse" aria-hidden>
                <span className="portfolio-payout-mark-icon portfolio-payout-mark-icon--shop">
                  <ShopFillIcon className="portfolio-payout-mark-svg" />
                </span>
              </span>
              <span className="portfolio-payout-mark-amount">{salesLabel}</span>
            </button>
          ) : null}

          {showListings || showSupport || showSales ? (
            <span className="portfolio-identity-gesture-sep" aria-hidden>
              ·
            </span>
          ) : null}

          <button
            type="button"
            className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
            onClick={() => openBoostSheet()}
            aria-label={
              boost.status === 'error' && !boostHasPosition
                ? 'Boost'
                : boostHasPosition
                  ? `${boostLabel} SOCIAL boosting — manage`
                  : 'Boost — lock SOCIAL to grow influence'
            }
          >
            <span className="signal-group signal-group-standing" aria-hidden>
              <span
                className={`portfolio-payout-mark-icon portfolio-payout-mark-icon--boost${
                  boostActionable ? ' portfolio-payout-mark-icon--nudge' : ''
                }`}
              >
                <FireFillIcon className="portfolio-payout-mark-svg" />
              </span>
            </span>
            {boostLabel ? (
              <span className="portfolio-payout-mark-amount">{boostLabel}</span>
            ) : null}
          </button>

          {showRally ? (
            <>
              <span className="portfolio-identity-gesture-sep" aria-hidden>
                ·
              </span>
              <button
                type="button"
                className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
                onClick={() => rally.openRallySheet()}
                aria-label={rally.mark.ariaLabel}
              >
                <span
                  className="signal-group signal-group-standing"
                  aria-hidden
                >
                  <span
                    className={`portfolio-payout-mark-icon portfolio-payout-mark-icon--rally${
                      rally.mark.nudge
                        ? ' portfolio-payout-mark-icon--nudge'
                        : ''
                    }`}
                  >
                    <TrophyFillIcon className="portfolio-payout-mark-svg" />
                  </span>
                </span>
                {rally.mark.label ? (
                  <span className="portfolio-payout-mark-amount">
                    {rally.mark.label}
                  </span>
                ) : null}
              </button>
            </>
          ) : null}

          <span className="portfolio-identity-gesture-sep" aria-hidden>
            ·
          </span>

          <button
            type="button"
            className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
            onClick={() => router.push(messagesPath())}
            aria-label={portfolioMessagesAriaLabel(unreadCount)}
          >
            <span className="signal-group signal-group-standing" aria-hidden>
              <span
                className={`portfolio-payout-mark-icon portfolio-payout-mark-icon--messages${
                  unreadBadge ? ' portfolio-payout-mark-icon--nudge' : ''
                }`}
              >
                <MessageFillIcon className="portfolio-payout-mark-svg" />
              </span>
            </span>
            {unreadBadge ? (
              <span className="portfolio-payout-mark-amount portfolio-payout-mark-amount--unread">
                {unreadBadge}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* Keep the host up while Buy, Bid, or Offers replaces the list. */}
      {showListings || listingsOpen ? (
        <PortfolioListingActionsSheet
          open={listingsOpen}
          accountId={accountId}
          initialItems={listingActions}
          initialFetchedAt={listingsFetchedAt}
          initialFailed={listingsFailed}
          onOpenChange={setListingsOpen}
          onActionsChanged={() => {
            void refreshListingActions();
          }}
        />
      ) : null}

      {showSupport ? (
        <PortfolioSupportCollectInfoSheet
          open={supportOpen}
          accountId={accountId}
          claimableLabel={supportLabel}
          collectPending={collectPending}
          onCollect={() => void handleCollect()}
          onOpenChange={setSupportOpen}
        />
      ) : null}

      {showSales ? (
        <PortfolioScarceEarningsSheet
          open={salesOpen}
          accountId={accountId}
          totalLabel={salesLabel}
          salesYocto={salesKindSalesYocto}
          royaltiesYocto={salesKindRoyaltiesYocto}
          initialItems={salesItems}
          initialHasMore={salesHasMore}
          initialFetchedAt={salesFetchedAt}
          onOpenChange={setSalesOpen}
        />
      ) : null}
    </>
  );
}
