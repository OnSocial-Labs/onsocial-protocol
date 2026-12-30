'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface PortfolioOwnerPayoutMarksProps {
  accountId: string;
}

/**
 * Owner face — Boost and Messages paint immediately. Listings, gift,
 * sales, and Rally join when those reads are known and above zero.
 */
export function PortfolioOwnerPayoutMarks({
  accountId,
}: PortfolioOwnerPayoutMarksProps) {
  const router = useRouter();
  const { getClient } = useAppOnSocialClient();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const { openBoostSheet } = useBoostSheet();
  const [claimableYocto, setClaimableYocto] = useState<bigint | null>(null);
  const [salesYocto, setSalesYocto] = useState<string | null>(null);
  const [salesKindSalesYocto, setSalesKindSalesYocto] = useState('0');
  const [salesKindRoyaltiesYocto, setSalesKindRoyaltiesYocto] = useState('0');
  const [salesItems, setSalesItems] = useState<ScarceCreatorEarningRow[]>([]);
  const [salesHasMore, setSalesHasMore] = useState(false);
  const [salesFetchedAt, setSalesFetchedAt] = useState(0);
  const [listingActions, setListingActions] = useState<ListingActionItem[]>([]);
  const [listingsFetchedAt, setListingsFetchedAt] = useState(0);
  const [listingsLoaded, setListingsLoaded] = useState(false);
  const [listingsFailed, setListingsFailed] = useState(false);
  const listingActionsRef = useRef<ListingActionItem[]>([]);
  const [collectPending, setCollectPending] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [listingsOpen, setListingsOpen] = useState(false);
  const boost = useBoostPosition(accountId);
  const rally = useRallySheet();
  const unreadCount = useDmUnreadCount(accountId);
  const unreadBadge =
    unreadCount > 0 ? formatPortfolioUnreadBadge(unreadCount) : '';

  const refreshSupport = useCallback(
    async (options: { fresh?: boolean } = {}) => {
      try {
        const next = await fetchProfileSupportBalanceYocto(accountId, options);
        setClaimableYocto(next);
      } catch {
        // Treat errors as loaded-empty so the row can still settle.
        setClaimableYocto(0n);
      }
    },
    [accountId]
  );

  const refreshSales = useCallback(async () => {
    try {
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
        setSalesYocto('0');
        setSalesKindSalesYocto('0');
        setSalesKindRoyaltiesYocto('0');
      }
      if (pageResult.status === 'fulfilled') {
        setSalesItems(pageResult.value.items);
        setSalesHasMore(pageResult.value.hasMore);
      } else {
        setSalesItems([]);
        setSalesHasMore(false);
      }
      setSalesFetchedAt(Date.now());
    } catch {
      setSalesYocto('0');
      setSalesKindSalesYocto('0');
      setSalesKindRoyaltiesYocto('0');
      setSalesItems([]);
      setSalesHasMore(false);
      setSalesFetchedAt(Date.now());
    }
  }, [accountId]);

  const refreshListingActions = useCallback(async () => {
    try {
      const page = await fetchListingActions(accountId);
      setListingsFailed(Boolean(page.failed));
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
      setListingsFailed(true);
      setListingsFetchedAt(Date.now());
    } finally {
      setListingsLoaded(true);
    }
  }, [accountId]);

  useEffect(() => {
    setClaimableYocto(null);
    setSalesYocto(null);
    setSalesKindSalesYocto('0');
    setSalesKindRoyaltiesYocto('0');
    setSalesItems([]);
    setSalesFetchedAt(0);
    setListingActions([]);
    setListingsFetchedAt(0);
    setListingsLoaded(false);
    setListingsFailed(false);
    listingActionsRef.current = [];
    void refreshSupport({ fresh: true });
    void refreshSales();
    void refreshListingActions();
  }, [refreshSupport, refreshSales, refreshListingActions]);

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
  const boostLabel = boost.hasPosition
    ? formatSocialCompact(boost.lockedYocto)
    : '';
  /** Fire nudges when rewards are collectable or the lock can be released. */
  const boostActionable =
    boost.hasPosition &&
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
              boost.status === 'error'
                ? 'Boost'
                : boost.hasPosition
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
