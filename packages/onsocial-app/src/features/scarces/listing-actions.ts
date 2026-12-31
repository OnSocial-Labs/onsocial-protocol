import type { NearWalletBase } from '@hot-labs/near-connect';
import { compareHasuraInt, indexerTimestampMs } from '@onsocial/sdk';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  auctionExpiresAtMs,
  formatMarketRelativePhrase,
  formatMarketRelativeTime,
  resolveScarceMediaUrl,
  resolveTokenDisplayTitle,
} from '@/features/market/market-listings';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import { fetchOfferSummariesByTokenIds } from '@/features/scarces/scarce-offers';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { accountIdsEqual } from '@/lib/account-match';
import { yoctoToNear } from '@/lib/app-near-rpc';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import type {
  OnSocial,
  ScarcesActiveListingRow,
  ScarcesEventRow,
} from '@onsocial/sdk';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';

/** Listing actions the viewer can take now (settle / cancel / delist). */
export type ListingActionKind =
  | 'collect_win'
  | 'complete_sale'
  | 'cancel_auction'
  | 'delist'
  | 'cancel_lazy';

export interface ListingActionItem {
  id: string;
  kind: ListingActionKind;
  title: string;
  mediaUrl?: string | null;
  /** Native token id when present. */
  tokenId?: string;
  /** Lazy listing id when present. */
  listingId?: string;
  sellerId: string;
  priceNear: string | null;
  /** Indexed dollar sticker in millionths. Empty when the ask is in NEAR. */
  usdE6?: string | null;
  bidCount: number;
  expiresAtNs: string | number | null;
  /** Listed time (ms) from indexer `listedBlockTimestamp`. */
  listedAtMs?: number | null;
  ended: boolean;
  reserveMet?: boolean;
  sourcePostPath?: string;
  /** Open token offers — native listed rows only. */
  offerCount?: number;
  highestOfferNear?: string | null;
}

export interface ListingActionsPage {
  items: ListingActionItem[];
  /** A listing, bid, or offer read failed. `items` may be incomplete. */
  failed?: boolean;
}

function listedAtMsFromRow(
  listedBlockTimestamp: number | string | null | undefined
): number | null {
  const ms = indexerTimestampMs(listedBlockTimestamp);
  return ms > 0 ? ms : null;
}

/** Compact age (`5m`, `3h`, `Mar 12`) — section / row kind carries Ended vs Listed. */
export function listingActionAgeLabel(item: ListingActionItem): string {
  if (item.kind === 'collect_win' || item.kind === 'complete_sale') {
    const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
    if (endsAtMs == null) return '';
    return formatMarketRelativeTime(endsAtMs) || '';
  }
  if (item.listedAtMs != null && item.listedAtMs > 0) {
    return formatMarketRelativeTime(item.listedAtMs) || '';
  }
  return '';
}

function listingActionPhrase(item: ListingActionItem): string {
  if (item.kind === 'collect_win' || item.kind === 'complete_sale') {
    const endsAtMs = auctionExpiresAtMs(item.expiresAtNs);
    if (endsAtMs == null) return '';
    return formatMarketRelativePhrase(endsAtMs) || '';
  }
  if (item.listedAtMs != null && item.listedAtMs > 0) {
    return formatMarketRelativePhrase(item.listedAtMs) || '';
  }
  return '';
}

/** Row time with its verb: `Listed Nov 7, 2026` or `Ended 5m ago`. */
export function listingActionTimeLabel(item: ListingActionItem): string {
  const phrase = listingActionPhrase(item);
  if (!phrase) {
    if (item.kind === 'collect_win' || item.kind === 'complete_sale') {
      return 'Ended';
    }
    return '';
  }
  if (item.kind === 'collect_win' || item.kind === 'complete_sale') {
    return `Ended ${phrase}`;
  }
  return `Listed ${phrase}`;
}

/**
 * Section headers when the drawer mixes settle vs manage.
 * Manage-only stays untitled — sheet is already “Listings”.
 */
export function listingActionSectionTitle(kind: ListingActionKind): string {
  switch (kind) {
    case 'collect_win':
      return 'Won auctions';
    case 'complete_sale':
      return 'Sales to complete';
    case 'cancel_auction':
    case 'delist':
    case 'cancel_lazy':
      return '';
  }
}

/**
 * Short row facts — no account ids, no age (age sits above the CTA).
 * Example: `3 bids · 0.5 NEAR` or `Auction · 0.5 NEAR`.
 */
export function listingActionRowMeta(item: ListingActionItem): string {
  const bits: string[] = [];
  if (item.kind === 'cancel_auction') bits.push('Auction');
  else if (item.kind === 'delist') bits.push('Fixed');
  else if (item.kind === 'cancel_lazy') bits.push('Edition');

  if (
    (item.kind === 'collect_win' || item.kind === 'complete_sale') &&
    item.bidCount > 0
  ) {
    bits.push(item.bidCount === 1 ? '1 bid' : `${item.bidCount} bids`);
  }
  const usdLabel = dollarStickerLabel(item.usdE6);
  if (usdLabel) {
    bits.push(usdLabel);
  } else if (item.priceNear) {
    bits.push(`${item.priceNear} NEAR`);
  }
  if (listingActionHasOffers(item) && item.highestOfferNear) {
    bits.push(
      item.offerCount === 1
        ? `Offer ${item.highestOfferNear} NEAR`
        : `${item.offerCount} offers · top ${item.highestOfferNear} NEAR`
    );
  }
  if (item.kind === 'collect_win' && item.reserveMet === false) {
    bits.push('reserve unmet');
  }
  return bits.join(' · ');
}

/** Native listed rows that can accept an open token offer. */
export function listingActionHasOffers(item: ListingActionItem): boolean {
  return (
    (item.kind === 'delist' || item.kind === 'cancel_auction') &&
    Boolean(item.tokenId?.trim()) &&
    (item.offerCount ?? 0) > 0 &&
    Boolean(item.highestOfferNear?.trim())
  );
}

/** True when the Market auction detail sheet can open for this row. */
export function listingActionOpensBidSheet(kind: ListingActionKind): boolean {
  return (
    kind === 'collect_win' ||
    kind === 'complete_sale' ||
    kind === 'cancel_auction'
  );
}

/** Fixed / lazy listings — row tap opens the Buy sheet (listing view). */
export function listingActionOpensBuySheet(kind: ListingActionKind): boolean {
  return kind === 'delist' || kind === 'cancel_lazy';
}

/**
 * Destructive manage actions.
 * Seller listings use the Manage menu and the shared confirmation.
 * Lazy listings confirm with Cancel listing, then Cancel.
 */
export function listingActionNeedsConfirm(kind: ListingActionKind): boolean {
  return (
    kind === 'delist' || kind === 'cancel_auction' || kind === 'cancel_lazy'
  );
}

function listingEnded(
  expiresAtNs: string | number | null,
  nowMs: number
): boolean {
  const endsAtMs = auctionExpiresAtMs(expiresAtNs);
  return endsAtMs != null && endsAtMs <= nowMs;
}

function compactNear(near: string): string {
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n)) return near.trim();
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function priceNearFromYocto(raw: string | null | undefined): string | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const near = yoctoToNear(raw);
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n)) return near;
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function displayTitle(
  title: string | null | undefined,
  tokenId: string | null | undefined
): string {
  const raw =
    title?.trim() ||
    (tokenId && tokenId.includes(':') && !tokenId.startsWith('s:')
      ? tokenId
      : 'Scarce');
  return resolveTokenDisplayTitle(raw, tokenId?.trim() || '');
}

const LISTING_PAGE_SIZE = 80;
const TOKEN_BATCH_SIZE = 100;

async function readAllPages<T>(
  read: (offset: number, limit: number) => Promise<T[]>
): Promise<{ rows: T[]; failed: boolean }> {
  const rows: T[] = [];
  let offset = 0;
  try {
    for (;;) {
      const page = await read(offset, LISTING_PAGE_SIZE);
      rows.push(...page);
      if (page.length < LISTING_PAGE_SIZE) break;
      offset += page.length;
    }
    return { rows, failed: false };
  } catch {
    return { rows, failed: true };
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function eventOrder(event: ScarcesEventRow): [number, string] {
  return [Number(event.blockHeight) || 0, event.id ?? ''];
}

function isLaterEvent(
  next: ScarcesEventRow,
  current: ScarcesEventRow
): boolean {
  const [nextHeight, nextId] = eventOrder(next);
  const [currentHeight, currentId] = eventOrder(current);
  if (nextHeight !== currentHeight) return nextHeight > currentHeight;
  return nextId > currentId;
}

function usdFromRow(row: ScarcesActiveListingRow): string | null {
  return row.kind === 'auction' ? null : row.usdE6?.trim() || null;
}

/**
 * Listings the viewer can settle, cancel, or delist — portfolio claim drawer
 * and action-needed pill. Seller listings, buyer bids, and auction winners
 * all come from the indexer.
 */
export async function fetchListingActions(
  accountId: string,
  opts: { nowMs?: number; client?: OnSocial } = {}
): Promise<ListingActionsPage> {
  const viewer = accountId.trim();
  if (!viewer) return { items: [] };
  const nowMs = opts.nowMs ?? Date.now();
  const client = opts.client ?? createReadOnlyOnSocialClient();
  let failed = false;

  const [sellerPage, bidPage] = await Promise.all([
    readAllPages((offset, limit) =>
      client.query.scarces.activeListings({ sellerId: viewer, limit, offset })
    ),
    readAllPages((offset, limit) =>
      client.query.scarces.events({
        eventType: 'SCARCE_UPDATE',
        operation: 'auction_bid',
        author: viewer,
        limit,
        offset,
      })
    ),
  ]);
  failed = sellerPage.failed || bidPage.failed;
  const sellerRows = sellerPage.rows;
  const bidEvents = bidPage.rows;

  const byId = new Map<string, ListingActionItem>();

  for (const row of sellerRows) {
    const sellerId = row.sellerId?.trim() || viewer;
    const tokenId = row.tokenId?.trim() || undefined;
    const listingId = row.listingId?.trim() || undefined;
    const title = displayTitle(row.title, tokenId);
    const mediaUrl = resolveScarceMediaUrl(row.media);
    const bidCount =
      row.bidCount != null && Number.isFinite(row.bidCount)
        ? Math.max(0, Math.floor(row.bidCount))
        : 0;
    const expiresAtNs =
      row.expiresAt != null && compareHasuraInt(row.expiresAt, 0) > 0
        ? row.expiresAt
        : null;
    const ended = listingEnded(expiresAtNs, nowMs);
    const priceNear = priceNearFromYocto(row.price ?? row.highestBid);
    const usdE6 = usdFromRow(row);
    const listedAtMs = listedAtMsFromRow(row.listedBlockTimestamp);
    const sourcePostPath = row.sourcePostPath?.trim() || undefined;

    if (row.kind === 'auction' && tokenId) {
      if (bidCount > 0 && ended) {
        const id = `complete_sale:${tokenId}`;
        byId.set(id, {
          id,
          kind: 'complete_sale',
          title,
          mediaUrl,
          tokenId,
          sellerId,
          priceNear,
          bidCount,
          expiresAtNs,
          listedAtMs,
          ended: true,
          ...(sourcePostPath ? { sourcePostPath } : {}),
        });
      } else if (bidCount === 0) {
        const id = `cancel_auction:${tokenId}`;
        byId.set(id, {
          id,
          kind: 'cancel_auction',
          title,
          mediaUrl,
          tokenId,
          sellerId,
          priceNear,
          bidCount: 0,
          expiresAtNs,
          listedAtMs,
          ended,
          ...(sourcePostPath ? { sourcePostPath } : {}),
        });
      }
      continue;
    }

    if (row.kind === 'native' && tokenId) {
      const id = `delist:${tokenId}`;
      byId.set(id, {
        id,
        kind: 'delist',
        title,
        mediaUrl,
        tokenId,
        sellerId,
        priceNear,
        usdE6,
        bidCount: 0,
        expiresAtNs,
        listedAtMs,
        ended: false,
        ...(sourcePostPath ? { sourcePostPath } : {}),
      });
      continue;
    }

    if (row.kind === 'lazy' && listingId) {
      const remaining =
        row.remaining != null && Number.isFinite(row.remaining)
          ? Math.max(0, Math.floor(row.remaining))
          : null;
      if (remaining === 0) continue;
      const id = `cancel_lazy:${listingId}`;
      byId.set(id, {
        id,
        kind: 'cancel_lazy',
        title,
        mediaUrl,
        listingId,
        sellerId,
        priceNear,
        usdE6,
        bidCount: 0,
        expiresAtNs,
        listedAtMs,
        ended: false,
        ...(sourcePostPath ? { sourcePostPath } : {}),
      });
    }
  }

  // Buyer collect — tokens we bid on that are still unsettled, ended, and
  // whose latest indexed bid is ours. Settled and cancelled auctions leave
  // `scarces_active_listings`.
  const candidateTokenIds = [
    ...new Set(
      bidEvents
        .map((event) => event.tokenId?.trim())
        .filter((tokenId): tokenId is string => Boolean(tokenId))
    ),
  ];

  if (candidateTokenIds.length > 0) {
    const auctionRows: ScarcesActiveListingRow[] = [];
    const auctionBids: ScarcesEventRow[] = [];
    for (const tokenIds of chunks(candidateTokenIds, TOKEN_BATCH_SIZE)) {
      const [listings, bids] = await Promise.all([
        readAllPages((offset, limit) =>
          client.query.scarces.activeListings({
            tokenIds,
            kind: 'auction',
            limit,
            offset,
          })
        ),
        readAllPages((offset, limit) =>
          client.query.scarces.events({
            eventType: 'SCARCE_UPDATE',
            operation: 'auction_bid',
            tokenIds,
            limit,
            offset,
          })
        ),
      ]);
      if (listings.failed || bids.failed) failed = true;
      auctionRows.push(...listings.rows);
      auctionBids.push(...bids.rows);
    }

    const listingByToken = new Map<string, ScarcesActiveListingRow>();
    for (const row of auctionRows) {
      const tokenId = row.tokenId?.trim();
      if (tokenId) listingByToken.set(tokenId, row);
    }
    const latestBidByToken = new Map<string, ScarcesEventRow>();
    for (const event of auctionBids) {
      const tokenId = event.tokenId?.trim();
      if (!tokenId) continue;
      const current = latestBidByToken.get(tokenId);
      if (!current || isLaterEvent(event, current)) {
        latestBidByToken.set(tokenId, event);
      }
    }

    for (const tokenId of candidateTokenIds) {
      const row = listingByToken.get(tokenId);
      const latestBid = latestBidByToken.get(tokenId);
      if (!row || !latestBid) continue;
      const expiresAtNs =
        row.expiresAt != null && compareHasuraInt(row.expiresAt, 0) > 0
          ? row.expiresAt
          : null;
      if (!listingEnded(expiresAtNs, nowMs)) continue;
      const highestBidder = latestBid.bidder?.trim() || latestBid.author.trim();
      if (!accountIdsEqual(highestBidder, viewer)) continue;
      const sellerId = row.sellerId?.trim() || '';
      // Seller complete_sale already covers own auctions.
      if (accountIdsEqual(sellerId, viewer)) continue;
      const id = `collect_win:${tokenId}`;
      if (byId.has(id) || byId.has(`complete_sale:${tokenId}`)) continue;
      const bidCount =
        row.bidCount != null && Number.isFinite(row.bidCount)
          ? Math.max(0, Math.floor(row.bidCount))
          : 0;
      const highestBid = row.highestBid ?? latestBid.bidAmount;
      const reserve = row.reservePrice?.trim();
      const reserveMet =
        reserve &&
        /^\d+$/.test(reserve) &&
        highestBid &&
        /^\d+$/.test(highestBid)
          ? BigInt(highestBid) >= BigInt(reserve)
          : undefined;
      const sourcePostPath = row.sourcePostPath?.trim() || undefined;
      byId.set(id, {
        id,
        kind: 'collect_win',
        title: displayTitle(row.title, tokenId),
        mediaUrl: resolveScarceMediaUrl(row.media),
        tokenId,
        sellerId,
        priceNear: priceNearFromYocto(highestBid),
        bidCount,
        expiresAtNs,
        ended: true,
        ...(reserveMet === undefined ? {} : { reserveMet }),
        ...(sourcePostPath ? { sourcePostPath } : {}),
      });
    }
  }

  const nativeTokenIds = [
    ...new Set(
      [...byId.values()]
        .filter(
          (item) =>
            (item.kind === 'delist' || item.kind === 'cancel_auction') &&
            Boolean(item.tokenId?.trim())
        )
        .map((item) => item.tokenId!.trim())
    ),
  ];
  if (nativeTokenIds.length > 0) {
    const summaries = await fetchOfferSummariesByTokenIds(nativeTokenIds);
    if (!summaries) failed = true;
    if (summaries) {
      for (const item of byId.values()) {
        const tokenId = item.tokenId?.trim();
        if (!tokenId) continue;
        const summary = summaries.get(tokenId);
        if (!summary || summary.offerCount <= 0) continue;
        item.offerCount = summary.offerCount;
        item.highestOfferNear = compactNear(summary.highestAmountNear);
      }
    }
  }

  const priority: Record<ListingActionKind, number> = {
    collect_win: 0,
    complete_sale: 1,
    cancel_auction: 2,
    delist: 3,
    cancel_lazy: 4,
  };

  const items = [...byId.values()].sort(
    (a, b) =>
      priority[a.kind] - priority[b.kind] ||
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
  );

  return failed ? { items, failed: true } : { items };
}

/** Short primary CTA — section / header carry the rest of the meaning. */
export function listingActionPrimaryLabel(kind: ListingActionKind): string {
  switch (kind) {
    case 'collect_win':
      return 'Collect';
    case 'complete_sale':
      return 'Complete';
    case 'cancel_auction':
      return 'Cancel';
    case 'delist':
      return 'Delist';
    case 'cancel_lazy':
      return 'Cancel';
  }
}

export function listingActionPendingLabel(kind: ListingActionKind): string {
  switch (kind) {
    case 'collect_win':
    case 'complete_sale':
      return 'Confirming…';
    case 'cancel_auction':
    case 'cancel_lazy':
      return 'Canceling…';
    case 'delist':
      return 'Delisting…';
  }
}

type TrackTransaction = (args: {
  txHashes: string[];
  submittedMessage: string;
  successMessage: string;
  failureMessage: string;
}) => Promise<boolean>;

/** Run settle / cancel / delist for one action item. */
export async function executeListingAction(opts: {
  item: ListingActionItem;
  accountId: string;
  wallet: NearWalletBase;
  trackTransaction: TrackTransaction;
}): Promise<boolean> {
  const { item, accountId, wallet, trackTransaction } = opts;
  const client = createAppScarcesWalletClient(accountId, wallet);

  let response: unknown;
  let submittedMessage: string;
  let successMessage: string;
  let failureMessage: string;

  switch (item.kind) {
    case 'collect_win':
    case 'complete_sale': {
      if (!item.tokenId) return false;
      response = await client.scarces.auctions.settle(item.tokenId);
      submittedMessage = txToastConfirming.settlingScarceAuction;
      successMessage =
        item.kind === 'collect_win'
          ? txToastSuccess.scarceAuctionCollected
          : txToastSuccess.scarceAuctionSettled;
      failureMessage = txToastError.settleScarceAuctionFailed;
      break;
    }
    case 'cancel_auction': {
      if (!item.tokenId) return false;
      response = await client.scarces.auctions.cancel(item.tokenId);
      submittedMessage = txToastConfirming.cancelingScarceListing;
      successMessage = txToastSuccess.scarceListingCanceled;
      failureMessage = txToastError.cancelScarceListingFailed;
      break;
    }
    case 'delist': {
      if (!item.tokenId) return false;
      response = await client.scarces.market.delist(item.tokenId);
      submittedMessage = txToastConfirming.cancelingScarceListing;
      successMessage = txToastSuccess.scarceListingDelisted;
      failureMessage = txToastError.delistScarceListingFailed;
      break;
    }
    case 'cancel_lazy': {
      if (!item.listingId) return false;
      response = await client.scarces.lazy.cancel(item.listingId);
      submittedMessage = txToastConfirming.cancelingScarceListing;
      successMessage = txToastSuccess.scarceListingCanceled;
      failureMessage = txToastError.cancelScarceListingFailed;
      break;
    }
  }

  return trackTransaction({
    txHashes: collectRelayTxHashes(response),
    submittedMessage,
    successMessage,
    failureMessage,
  });
}
