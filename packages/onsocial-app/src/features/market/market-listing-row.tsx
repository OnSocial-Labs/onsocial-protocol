'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import {
  marketListingRowKey,
  formatMarketVerbStamp,
  type MarketListingItem,
} from '@/features/market/market-listings';
import { marketListingRowTarget } from '@/features/market/market-row-targets';
import { heldEditionMark } from '@/features/collectibles/held-editions';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import { MarketListingRowMenu } from '@/features/market/market-listing-row-menu';
import { marketAuctionClockLabel } from '@/features/scarces/scarce-auction';
import {
  postScarceKey,
  setScarceEmbedOverride,
} from '@/features/scarces/scarce-embed-ledger';
import { socialTimeProps } from '@/lib/post-display';
import { personalPostPath } from '@/lib/post-routes';
import { seedCollectionViewFromMarketListing } from '@/features/market/market-drop-open';
import {
  marketPostLayerLinkHandlers,
  useMarketPostLayer,
} from '@/features/market/market-post-layer';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import { scarceRowPartyLead } from '@/lib/scarce-row-kind';

interface MarketListingRowProps {
  item: MarketListingItem;
  isOwnListing?: boolean;
  cancelPending?: boolean;
  /** Shared clock for auction countdowns (ms). */
  nowMs?: number;
  /** Highest open offer (NEAR) on this native/auction token. */
  highestOfferNear?: string | null;
  /** Viewer already owns an edition of this drop / source post. */
  alreadyOwnsEdition?: boolean;
  /** Catalog place-scroll key — remount leave lands on this row id. */
  placeMemoryKey?: string | null;
  onBuy: (item: MarketListingItem) => void;
  onCancel?: (item: MarketListingItem) => void;
}

function formatPriceNear(priceNear: string): string {
  const n = Number.parseFloat(priceNear);
  if (!Number.isFinite(n)) return priceNear;
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function sourcePostCoords(
  path: string | undefined
): { author: string; postId: string } | null {
  if (!path?.trim()) return null;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  if (!match?.[1] || !match[2]) return null;
  return { author: match[1], postId: match[2] };
}

function postHrefFromSourcePath(path: string | undefined): string | null {
  const coords = sourcePostCoords(path);
  if (!coords) return null;
  return personalPostPath(coords.author, coords.postId);
}

/** Seed post so Market → post shows Cancel + the Market cover (not a prior card). */
function seedListedEmbed(item: MarketListingItem) {
  const coords = sourcePostCoords(item.sourcePostPath);
  if (!coords || item.kind !== 'lazy' || !item.listingId) return;
  const mediaUrl = item.mediaUrl?.trim() || undefined;
  const cardBg = item.cardBg?.trim() || undefined;
  setScarceEmbedOverride(postScarceKey(coords.author, coords.postId), {
    status: 'lazy_listing',
    listingId: item.listingId,
    priceNear: item.priceNear,
    ...(item.usdE6?.trim() ? { usdE6: item.usdE6.trim() } : {}),
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(cardBg ? { cardBg } : {}),
    ...(item.copies != null ? { copies: item.copies } : {}),
    ...(item.remaining != null ? { remaining: item.remaining } : {}),
    events: [],
  });
}

const CONFIRM_LEAVE_MS = 4_000;

export function MarketListingRow({
  item,
  isOwnListing = false,
  cancelPending = false,
  nowMs,
  highestOfferNear = null,
  alreadyOwnsEdition = false,
  placeMemoryKey = null,
  onBuy,
  onCancel,
}: MarketListingRowProps) {
  const openMarketPost = useMarketPostLayer();
  const rowKey = marketListingRowKey(item);
  const sellerId = item.creatorId;
  const postHref = item.postHref ?? postHrefFromSourcePath(item.sourcePostPath);
  // The row opens the drop. Show pass / Mint stay on the button.
  // A post scarce with no drop still opens the post.
  const rowTarget = marketListingRowTarget({
    collectionId: item.collectionId,
    tokenId: item.tokenId,
    postHref,
  });
  const dropInitial =
    rowTarget?.kind === 'drop'
      ? seedCollectionViewFromMarketListing(item)
      : null;
  const dropCreator = collectionCreatorFaceSeed({
    displayName: item.creatorDisplayName,
    avatarUrl: item.creatorAvatarUrl,
  });
  const postOpenHandlers =
    rowTarget?.kind === 'post'
      ? marketPostLayerLinkHandlers(rowTarget.href, openMarketPost, () =>
          seedListedEmbed(item)
        )
      : null;
  const [confirmRowKey, setConfirmRowKey] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const confirmingCancel =
    confirmRowKey === rowKey && isOwnListing && !cancelPending;
  const bidCount =
    item.kind === 'auction' && item.bidCount != null && item.bidCount > 0
      ? item.bidCount
      : null;
  const auctionClockLabel =
    item.kind === 'auction' && typeof nowMs === 'number'
      ? marketAuctionClockLabel(item.expiresAtNs, nowMs)
      : null;
  const listedTime = formatMarketVerbStamp('Listed', item.blockTimestamp);
  const timeLabel = auctionClockLabel
    ? auctionClockLabel
    : item.kind !== 'auction' && listedTime
      ? listedTime
      : null;
  const timeAt =
    item.kind === 'auction' ? (item.expiresAtNs ?? null) : item.blockTimestamp;

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const clearConfirm = () => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmRowKey(null);
  };

  const handleOwnClick = () => {
    if (cancelPending || !onCancel) return;
    if (!confirmingCancel) {
      setConfirmRowKey(rowKey);
      confirmTimerRef.current = window.setTimeout(() => {
        confirmTimerRef.current = null;
        setConfirmRowKey(null);
      }, CONFIRM_LEAVE_MS);
      return;
    }
    clearConfirm();
    onCancel(item);
  };

  const isPrimaryMint = item.kind === 'lazy';
  // Specific edition on resale / auction — never on open mint supply.
  const seatMark =
    !isPrimaryMint && item.tokenId
      ? heldEditionMark(item.tokenId)
      : null;
  const buyLabel =
    item.kind === 'auction'
      ? auctionClockLabel === 'Ended'
        ? 'Settle'
        : 'Bid'
      : isPrimaryMint
        ? alreadyOwnsEdition
          ? 'Mint another'
          : 'Mint'
        : alreadyOwnsEdition
          ? 'Buy another'
          : 'Buy';
  const buyAriaLabel =
    item.kind === 'auction'
      ? auctionClockLabel === 'Ended'
        ? `Settle auction for ${item.title}`
        : `Bid on ${item.title}`
      : isPrimaryMint
        ? alreadyOwnsEdition
          ? `Mint another ${item.title}`
          : `Mint ${item.title}`
        : alreadyOwnsEdition
          ? `Buy another ${item.title}`
          : `Buy ${item.title}`;

  const thumbClass = `market-listing-thumb${item.mediaUrl ? ' has-media' : ''}`;
  const thumbArt = item.mediaUrl ? (
    <CatalogThumbImage src={item.mediaUrl} />
  ) : (
    <span className="market-listing-thumb-fallback" aria-hidden />
  );
  return (
    <div className="market-listing-row" role="listitem">
      {rowTarget?.kind === 'drop' ? (
        <DropPlaceLink
          href={rowTarget.href}
          initial={dropInitial}
          initialCreator={dropCreator}
          fanCount={item.fanCount}
          placeMemoryKey={placeMemoryKey}
          placeMemoryRowKey={rowKey}
          className="market-listing-row-open"
          aria-label={`Open drop for ${item.title}`}
        />
      ) : rowTarget?.kind === 'post' ? (
        <Link
          href={rowTarget.href}
          scroll={false}
          className="market-listing-row-open"
          aria-label={`Open post for ${item.title}`}
          {...(postOpenHandlers ?? {})}
        />
      ) : null}
      {rowTarget ? (
        <div className={thumbClass} aria-hidden>
          {thumbArt}
        </div>
      ) : (
        <button
          type="button"
          className={thumbClass}
          onClick={() => {
            if (!isOwnListing) onBuy(item);
          }}
          disabled={isOwnListing}
          aria-label={
            isOwnListing ? `${item.title} (your listing)` : buyAriaLabel
          }
        >
          {thumbArt}
        </button>
      )}
      <div className="drops-discovery-body">
        <div className="drops-discovery-top">
          <div className="market-listing-head drops-discovery-head">
            <p className="market-listing-title">{item.title}</p>
          </div>
          <div className="market-listing-action-col">
            <div className="drops-discovery-head-trail">
              {timeLabel ? (
                <time
                  className="market-listing-meta-right"
                  {...socialTimeProps(timeAt)}
                >
                  {timeLabel}
                </time>
              ) : null}
              <MarketListingRowMenu
                item={item}
                sharePath={rowTarget?.href ?? null}
              />
            </div>
          </div>
        </div>
        <div className="drops-discovery-ledger">
          <div className="drops-discovery-stack">
            <DiscoveryPartyStack
              accountId={sellerId}
              displayName={item.creatorDisplayName}
              avatarUrl={item.creatorAvatarUrl}
              lead={scarceRowPartyLead({}, { role: 'listed' })}
            />
            <p className="market-listing-meta market-listing-meta--price">
              <span className="market-listing-price">
                {item.priceLabel && item.priceLabel !== 'Ask'
                  ? `${item.priceLabel} · `
                  : ''}
                {dollarStickerLabel(item.usdE6) ??
                  `${formatPriceNear(item.priceNear)} NEAR`}
              </span>
              {seatMark ? (
                <span className="market-listing-own">
                  {' · '}
                  {seatMark}
                </span>
              ) : null}
              {bidCount != null ? (
                <span className="market-listing-own">
                  {' · '}
                  {bidCount === 1 ? '1 bid' : `${bidCount} bids`}
                </span>
              ) : highestOfferNear?.trim() ? (
                <span className="market-listing-own">
                  {' · '}
                  Offer {formatPriceNear(highestOfferNear)} NEAR
                </span>
              ) : item.kind === 'native' ? (
                <span className="market-listing-own"> · Resale</span>
              ) : isPrimaryMint && !isOwnListing ? (
                <span className="market-listing-own"> · Primary</span>
              ) : isOwnListing ? (
                <span className="market-listing-own"> · Yours</span>
              ) : null}
              {isPrimaryMint &&
              item.copies != null &&
              item.remaining != null &&
              item.remaining >= 0 ? (
                <span className="market-listing-own">
                  {' · '}
                  {item.remaining} of {item.copies} left
                </span>
              ) : null}
            </p>
          </div>
          <div className="market-listing-action-col">
            <OsSheetActions
              layout="row-compact"
              tone="frosted-primary"
              size="sm"
              borderless
              className="market-listing-action"
            >
              {isOwnListing ? (
                <OsSheetAction
                  type="button"
                  variant={confirmingCancel ? 'danger' : 'primary'}
                  ready
                  pending={cancelPending}
                  pendingLabel="Canceling…"
                  aria-label={
                    cancelPending
                      ? 'Canceling listing'
                      : confirmingCancel
                        ? 'Confirm cancel listing'
                        : 'Cancel listing'
                  }
                  onClick={handleOwnClick}
                  onBlur={confirmingCancel ? clearConfirm : undefined}
                >
                  {confirmingCancel ? 'Cancel?' : 'Listed'}
                </OsSheetAction>
              ) : (
                <OsSheetAction
                  type="button"
                  variant="primary"
                  ready
                  aria-label={buyAriaLabel}
                  onClick={() => onBuy(item)}
                >
                  {buyLabel}
                </OsSheetAction>
              )}
            </OsSheetActions>
          </div>
        </div>
      </div>
    </div>
  );
}
