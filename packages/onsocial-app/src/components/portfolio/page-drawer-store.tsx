'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { indexerTimestampMs } from '@onsocial/sdk';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PulsingDots } from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { CATALOG_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { PageDrawerSectionEmpty } from '@/components/portfolio/page-drawer-section-empty';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import { MarketListingRow } from '@/features/market/market-listing-row';
import {
  auctionExpiresAtMs,
  collectionIdFromTokenId,
  fetchMarketListings,
  invalidateLiveListingsCache,
  marketListingRowKey,
  type MarketListingItem,
} from '@/features/market/market-listings';
import { refreshOwnedHoldings } from '@/lib/owned-holdings-refresh';
import {
  forgetMarketListing,
  marketListingMatches,
  registerDropForget,
  registerDropReprice,
  registerMarketForget,
  registerMarketReprice,
} from '@/lib/catalog-trade';
import {
  ScarceBidSheet,
  type ScarceBidListing,
} from '@/features/scarces/scarce-bid-sheet';
import {
  ScarceBuySheet,
  type ScarceBuyListing,
} from '@/features/scarces/scarce-buy-sheet';
import {
  postScarceKey,
  setScarceEmbedOverride,
} from '@/features/scarces/scarce-embed-ledger';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  PortfolioDropRow,
  isDropMintable,
} from '@/components/portfolio/portfolio-drop-row';
import {
  mergeDropFanRoster,
  useDropFanRosters,
} from '@/hooks/use-drop-fan-rosters';
import { useScarceCollectionSaves } from '@/hooks/use-scarce-collection-saves';
import { accountIdsEqual } from '@/lib/account-match';
import {
  filterBuyableStoreDrops,
  filterDropsNotListed,
} from '@/lib/profile-store-available';
import type {
  ProfileStoreDrop,
  ProfileStoreShelf,
} from '@/lib/profile-store-types';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

/** Full-list page size — matches Market's creator view. */
const PAGE_DRAWER_STORE_PAGE = 24;

function sourcePostCoords(
  path: string | undefined
): { author: string; postId: string } | null {
  if (!path?.trim()) return null;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  if (!match?.[1] || !match[2]) return null;
  return { author: match[1], postId: match[2] };
}

function listedCollectionIds(
  listings: MarketListingItem[]
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const item of listings) {
    if (item.kind !== 'lazy') continue;
    const collectionId =
      item.collectionId?.trim() ||
      (item.tokenId ? collectionIdFromTokenId(item.tokenId) : null);
    if (collectionId) ids.add(collectionId);
  }
  return ids;
}

function dropToBuyListing(
  drop: ProfileStoreDrop,
  creatorId: string
): ScarceBuyListing {
  return {
    status: 'drop',
    collectionId: drop.collectionId,
    priceNear: drop.priceNear ?? '0',
    title: drop.title,
    mediaUrl: drop.mediaUrl,
    creatorId,
    ...(drop.totalSupply > 0 ? { copies: drop.totalSupply } : {}),
    ...(drop.remaining >= 0 ? { remaining: drop.remaining } : {}),
  };
}

interface ListingsState {
  items: MarketListingItem[];
  nextOffset: number;
  hasMore: boolean;
  status: 'loading' | 'ready' | 'error';
}

function appendUniqueItems(
  current: MarketListingItem[],
  incoming: MarketListingItem[]
): MarketListingItem[] {
  const seen = new Set(current.map(marketListingRowKey));
  return [
    ...current,
    ...incoming.filter((item) => !seen.has(marketListingRowKey(item))),
  ];
}

/**
 * Scarces → Available: the creator's Market view in place. Vertical sections
 * (For sale, then Drops) with the same rows and actions as Market — Buy /
 * Bid / Mint for visitors, Listed / Cancel on the viewer's own listings.
 */
export function PageDrawerStoreList({
  pageAccountId,
  profileName,
  avatarUrl,
  shelf,
}: {
  pageAccountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  shelf: ProfileStoreShelf;
}) {
  const { accountId: viewerAccountId, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const router = useRouter();

  const [listingsState, setListingsState] = useState<ListingsState>({
    items: [],
    nextOffset: 0,
    hasMore: shelf.hasMore,
    status: 'loading',
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [cancelRowKey, setCancelRowKey] = useState<string | null>(null);
  const [buyListing, setBuyListing] = useState<ScarceBuyListing | null>(null);
  const [bidListing, setBidListing] = useState<ScarceBidListing | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [hiddenDropIds, setHiddenDropIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [dropPrices, setDropPrices] = useState<ReadonlyMap<string, string>>(
    () => new Map()
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    setLoadMoreFailed(false);
    setListingsState((prev) => ({ ...prev, status: 'loading' }));
    void fetchMarketListings({
      sellerId: pageAccountId,
      limit: PAGE_DRAWER_STORE_PAGE,
    })
      .then((page) => {
        if (cancelled) return;
        setListingsState({
          items: page.items,
          nextOffset: page.nextOffset,
          hasMore: page.hasMore,
          status: 'ready',
        });
      })
      .catch(() => {
        if (cancelled) return;
        setListingsState((prev) => ({ ...prev, status: 'error' }));
      });
    return () => {
      cancelled = true;
    };
  }, [pageAccountId, retryKey]);

  useEffect(() => {
    const unforget = registerMarketForget((target) => {
      setListingsState((current) => {
        const items = current.items.filter(
          (row) => !marketListingMatches(row, target)
        );
        return items.length === current.items.length
          ? current
          : { ...current, items };
      });
    });
    const unreprice = registerMarketReprice((target) => {
      setListingsState((current) => {
        let changed = false;
        const items = current.items.map((row) => {
          if (
            !marketListingMatches(row, target) ||
            row.priceNear === target.priceNear
          ) {
            return row;
          }
          changed = true;
          return { ...row, priceNear: target.priceNear };
        });
        return changed ? { ...current, items } : current;
      });
    });
    const unforgetDrop = registerDropForget((collectionId) => {
      setHiddenDropIds((current) => {
        if (current.has(collectionId)) return current;
        const next = new Set(current);
        next.add(collectionId);
        return next;
      });
    });
    const unrepriceDrop = registerDropReprice((collectionId, priceNear) => {
      setDropPrices((current) => {
        const next = new Map(current);
        next.set(collectionId, priceNear);
        return next;
      });
    });
    return () => {
      unforget();
      unreprice();
      unforgetDrop();
      unrepriceDrop();
    };
  }, []);

  const hasLiveAuctionClocks = useMemo(
    () =>
      listingsState.items.some(
        (item) => item.kind === 'auction' && item.expiresAtNs != null
      ),
    [listingsState.items]
  );

  useEffect(() => {
    if (!hasLiveAuctionClocks) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [hasLiveAuctionClocks]);

  const drops = useMemo(
    () =>
      filterDropsNotListed(
        filterBuyableStoreDrops(shelf.drops),
        listedCollectionIds(listingsState.items)
      )
        .filter((drop) => !hiddenDropIds.has(drop.collectionId))
        .map((drop) => {
          const priceNear = dropPrices.get(drop.collectionId);
          return priceNear ? { ...drop, priceNear } : drop;
        }),
    [dropPrices, hiddenDropIds, listingsState.items, shelf.drops]
  );
  const fanRosters = useDropFanRosters(drops.map((drop) => drop.collectionId));
  const dropCollectionIds = useMemo(
    () => drops.map((drop) => drop.collectionId),
    [drops]
  );
  const listingKeys = useMemo(
    () => listingsState.items.map((item) => marketListingRowKey(item)),
    [listingsState.items]
  );
  const dropKeys = useMemo(() => drops.map((drop) => drop.key), [drops]);
  const listingsListRef = useRef<HTMLDivElement | null>(null);
  const listingsSentinelRef = useRef<HTMLDivElement | null>(null);
  const [listingsScrollRoot, setListingsScrollRoot] = useState<Element | null>(
    null
  );
  const setListingsListNode = useCallback((node: HTMLDivElement | null) => {
    listingsListRef.current = node;
    setListingsScrollRoot(node?.closest('.page-drawer-body') ?? null);
  }, []);
  const dropsListRef = useRef<HTMLDivElement | null>(null);
  const listingsWindow = useFeedWindow({
    keys: listingKeys,
    hostRef: listingsListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  const dropsWindow = useFeedWindow({
    keys: dropKeys,
    hostRef: dropsListRef,
    anchorQuery: CATALOG_ANCHOR_QUERY,
    estimate: 112,
  });
  const { viewerSaved, isSavePending, toggleSave } = useScarceCollectionSaves({
    collectionIds: dropCollectionIds,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });

  const handleDropOwnerManaged = useCallback(
    (change: 'paused' | 'resumed' | 'deleted') => {
      if (change === 'deleted' || change === 'paused') {
        router.refresh();
      }
    },
    [router]
  );

  const loadMore = useCallback(async () => {
    if (loadingMore || !listingsState.hasMore) return;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const page = await fetchMarketListings({
        sellerId: pageAccountId,
        limit: PAGE_DRAWER_STORE_PAGE,
        offset: listingsState.nextOffset,
      });
      setListingsState((prev) => ({
        items: appendUniqueItems(prev.items, page.items),
        nextOffset: page.nextOffset,
        hasMore: page.hasMore,
        status: 'ready',
      }));
    } catch {
      setLoadMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }, [
    listingsState.hasMore,
    listingsState.nextOffset,
    loadingMore,
    pageAccountId,
  ]);

  const handleBuy = useCallback(
    (item: MarketListingItem) => {
      const isOwn =
        Boolean(viewerAccountId) &&
        accountIdsEqual(viewerAccountId!, item.creatorId);
      const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
      const auctionEnded =
        item.kind === 'auction' && endsAtMs != null && endsAtMs <= Date.now();
      const listingCollectionId =
        item.collectionId?.trim() ||
        (item.tokenId ? collectionIdFromTokenId(item.tokenId) : null) ||
        undefined;
      // Own live listings aren't buyable; ended own auctions open settle.
      if (isOwn && !auctionEnded) return;
      if (item.kind === 'auction') {
        const tokenId = item.tokenId?.trim();
        if (!tokenId) return;
        setBidListing({
          tokenId,
          title: item.title,
          ...(item.description ? { description: item.description } : {}),
          mediaUrl: item.mediaUrl,
          sellerId: item.creatorId,
          priceNear: item.priceNear,
          ...(item.sourcePostPath
            ? { sourcePostPath: item.sourcePostPath }
            : {}),
          ...(item.postHref ? { postHref: item.postHref } : {}),
          ...(item.playable ? { playable: item.playable } : {}),
          ...(item.playables?.length ? { playables: item.playables } : {}),
          ...(indexerTimestampMs(item.blockTimestamp) > 0
            ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
            : {}),
        });
        return;
      }
      if (isOwn) return;
      if (item.kind === 'native' && item.tokenId) {
        setBuyListing({
          tokenId: item.tokenId,
          status: 'listed',
          priceNear: item.priceNear,
          title: item.title,
          ...(item.description ? { description: item.description } : {}),
          mediaUrl: item.mediaUrl,
          creatorId: item.creatorId,
          ...(listingCollectionId ? { collectionId: listingCollectionId } : {}),
          ...(item.artistId?.trim() ? { artistId: item.artistId.trim() } : {}),
          ...(item.cardBg ? { cardBg: item.cardBg } : {}),
          ...(item.sourcePostPath
            ? { sourcePostPath: item.sourcePostPath }
            : {}),
          ...(item.postHref ? { postHref: item.postHref } : {}),
          ...(item.playable ? { playable: item.playable } : {}),
          ...(item.playables?.length ? { playables: item.playables } : {}),
          ...(indexerTimestampMs(item.blockTimestamp) > 0
            ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
            : {}),
        });
        return;
      }
      if (!item.listingId) return;
      setBuyListing({
        listingId: item.listingId,
        status: 'lazy_listing',
        priceNear: item.priceNear,
        title: item.title,
        ...(item.description ? { description: item.description } : {}),
        mediaUrl: item.mediaUrl,
        creatorId: item.creatorId,
        ...(listingCollectionId ? { collectionId: listingCollectionId } : {}),
        ...(item.artistId?.trim() ? { artistId: item.artistId.trim() } : {}),
        ...(item.cardBg ? { cardBg: item.cardBg } : {}),
        copies: item.copies,
        remaining: item.remaining,
        ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
        ...(item.postHref ? { postHref: item.postHref } : {}),
        ...(item.playable ? { playable: item.playable } : {}),
        ...(item.playables?.length ? { playables: item.playables } : {}),
        ...(indexerTimestampMs(item.blockTimestamp) > 0
          ? { listedAtMs: indexerTimestampMs(item.blockTimestamp) }
          : {}),
      });
    },
    [viewerAccountId]
  );

  const handleMintDrop = useCallback(
    (drop: ProfileStoreDrop) => {
      setBuyListing(dropToBuyListing(drop, pageAccountId));
    },
    [pageAccountId]
  );

  const handlePurchased = useCallback(
    (detail?: { tokenId?: string }) => {
      setBuyListing(null);
      if (viewerAccountId) {
        refreshOwnedHoldings(viewerAccountId, {
          arrivedTokenIds: detail?.tokenId ? [detail.tokenId] : undefined,
        });
      }
      setRetryKey((value) => value + 1);
    },
    [viewerAccountId]
  );

  const handleBid = useCallback(() => {
    setBidListing(null);
    setRetryKey((value) => value + 1);
  }, []);

  const handleCancel = useCallback(
    async (item: MarketListingItem) => {
      const rowKey = marketListingRowKey(item);
      if (cancelRowKey) return;
      setCancelRowKey(rowKey);
      try {
        const { accountId, wallet } = await getSigningWallet();
        const client = createAppScarcesWalletClient(accountId, wallet);
        const response =
          item.kind === 'auction' && item.tokenId
            ? await client.scarces.auctions.cancel(item.tokenId)
            : item.kind === 'native' && item.tokenId
              ? await client.scarces.market.delist(item.tokenId)
              : item.listingId
                ? await client.scarces.lazy.cancel(item.listingId)
                : null;
        if (!response) return;

        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: txToastConfirming.cancelingScarceListing,
          successMessage: txToastSuccess.scarceListingCanceled,
          failureMessage: txToastError.cancelScarceListingFailed,
        });
        if (!confirmed) return;

        forgetMarketListing({
          tokenId: item.tokenId,
          listingId: item.listingId,
        });
        refreshOwnedHoldings(accountId);
        setListingsState((current) => ({
          ...current,
          items: current.items.filter(
            (row) => marketListingRowKey(row) !== rowKey
          ),
        }));
        invalidateLiveListingsCache(item.creatorId);
        refreshOwnedHoldings(item.creatorId);
        const coords = sourcePostCoords(item.sourcePostPath);
        if (coords && item.kind === 'lazy') {
          setScarceEmbedOverride(postScarceKey(coords.author, coords.postId), {
            status: 'none',
            events: [],
          });
        }
      } catch (cause) {
        if (isWalletUserCancellation(cause)) return;
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure(txToastError.cancelScarceListingFailed),
        });
      } finally {
        setCancelRowKey(null);
      }
    },
    [cancelRowKey, getSigningWallet, setTxResult, trackTransaction]
  );

  const viewerIsPageOwner =
    Boolean(viewerAccountId) &&
    accountIdsEqual(viewerAccountId!, pageAccountId);
  const loading = listingsState.status === 'loading';
  const showListings = listingsState.items.length > 0;
  const showDrops = drops.length > 0;
  const isEmpty =
    !loading && !showListings && !showDrops && !listingsState.hasMore;

  useInfiniteScrollSentinel({
    root: listingsScrollRoot,
    sentinelRef: listingsSentinelRef,
    enabled:
      showListings &&
      listingsState.hasMore &&
      listingsState.status !== 'error' &&
      !loadingMore &&
      !loadMoreFailed,
    onIntersect: () => {
      void loadMore();
    },
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });

  return (
    <div className="portfolio-store">
      {loading && !showListings ? <MarketListSkeleton rows={3} /> : null}

      {showListings ? (
        <section
          className="market-section"
          aria-labelledby="page-drawer-store-listings"
        >
          <h3 id="page-drawer-store-listings" className="market-section-title">
            For sale
          </h3>
          <div
            ref={setListingsListNode}
            className="market-listing-list"
            role="list"
          >
            {listingsWindow.windowed && listingsWindow.topSpacer > 0 ? (
              <div
                style={{ height: listingsWindow.topSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="top"
              />
            ) : null}
            {listingsState.items
              .slice(listingsWindow.start, listingsWindow.end)
              .map((item) => {
                const rowKey = marketListingRowKey(item);
                return (
                  <div
                    key={rowKey}
                    ref={listingsWindow.registerRow(rowKey)}
                    data-catalog-key={rowKey}
                  >
                    <MarketListingRow
                      item={item}
                      nowMs={nowMs}
                      isOwnListing={(() => {
                        if (
                          !viewerAccountId ||
                          !accountIdsEqual(viewerAccountId, item.creatorId)
                        ) {
                          return false;
                        }
                        // Own ended auctions keep Bid/Settle; live own rows are Listed.
                        if (item.kind !== 'auction') return true;
                        const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
                        return endsAtMs == null || endsAtMs > Date.now();
                      })()}
                      cancelPending={cancelRowKey === rowKey}
                      onBuy={handleBuy}
                      onCancel={(row) => {
                        void handleCancel(row);
                      }}
                    />
                  </div>
                );
              })}
            {listingsWindow.windowed && listingsWindow.bottomSpacer > 0 ? (
              <div
                style={{ height: listingsWindow.bottomSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="bottom"
              />
            ) : null}
          </div>
          {listingsState.hasMore &&
          listingsState.status !== 'error' &&
          !loadMoreFailed ? (
            <>
              {loadingMore ? (
                <div className="list-append-pending">
                  <PulsingDots size="sm" label="Loading more" />
                </div>
              ) : null}
              <div
                ref={listingsSentinelRef}
                className="market-listing-sentinel"
                aria-hidden
              />
            </>
          ) : null}
        </section>
      ) : null}

      {showDrops ? (
        <section
          className="market-section"
          aria-labelledby="page-drawer-store-drops"
        >
          <h3 id="page-drawer-store-drops" className="market-section-title">
            Drops
          </h3>
          <div ref={dropsListRef} className="market-listing-list" role="list">
            {dropsWindow.windowed && dropsWindow.topSpacer > 0 ? (
              <div
                style={{ height: dropsWindow.topSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="top"
              />
            ) : null}
            {drops.slice(dropsWindow.start, dropsWindow.end).map((drop) => (
              <div
                key={drop.key}
                ref={dropsWindow.registerRow(drop.key)}
                data-catalog-key={drop.key}
              >
                <PortfolioDropRow
                  pageAccountId={pageAccountId}
                  displayName={profileName}
                  avatarUrl={avatarUrl}
                  drop={mergeDropFanRoster(
                    drop,
                    fanRosters.get(drop.collectionId.trim())
                  )}
                  saved={viewerSaved(drop.collectionId)}
                  savePending={isSavePending(drop.collectionId)}
                  onToggleSave={() => {
                    void toggleSave(drop.collectionId);
                  }}
                  onOwnerManaged={handleDropOwnerManaged}
                  onMint={
                    !viewerIsPageOwner && isDropMintable(drop)
                      ? handleMintDrop
                      : undefined
                  }
                />
              </div>
            ))}
            {dropsWindow.windowed && dropsWindow.bottomSpacer > 0 ? (
              <div
                style={{ height: dropsWindow.bottomSpacer }}
                aria-hidden="true"
                data-feed-window-spacer="bottom"
              />
            ) : null}
          </div>
        </section>
      ) : null}

      {listingsState.status === 'error' && showListings ? (
        <OsChromeListAlert
          message="Couldn’t refresh listings."
          retryLabel="Retry"
          onRetry={() => setRetryKey((value) => value + 1)}
        />
      ) : null}

      {loadMoreFailed && showListings ? (
        <OsChromeListAlert
          message="Couldn’t load more."
          retryLabel="Retry"
          onRetry={() => void loadMore()}
        />
      ) : null}

      {!showListings && !showDrops && !loading ? (
        <OsPageBodyAppear>
          {listingsState.status === 'error' ? (
            <ListLoadError
              message="Couldn’t load listings."
              retryLabel="Retry"
              onRetry={() => setRetryKey((value) => value + 1)}
            />
          ) : isEmpty ? (
            <PageDrawerSectionEmpty primary="Nothing for sale right now." />
          ) : null}
        </OsPageBodyAppear>
      ) : null}

      <ScarceBuySheet
        open={buyListing != null}
        listing={buyListing}
        onOpenChange={(open) => {
          if (!open) setBuyListing(null);
        }}
        onPurchased={handlePurchased}
      />

      <ScarceBidSheet
        open={bidListing != null}
        listing={bidListing}
        onOpenChange={(open) => {
          if (!open) setBidListing(null);
        }}
        onBid={handleBid}
      />
    </div>
  );
}
