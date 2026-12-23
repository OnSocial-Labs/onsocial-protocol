'use client';

import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import {
  indexerTimestampMs,
  type PostRow,
  type PostScarceEmbed,
  type ScarcesEventRow,
} from '@onsocial/sdk';
import { AmountField, normalizeSocialTimestamp } from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import '@/features/scarces/scarce-buy-deal.css';
import {
  heldCopySuccessLine,
  heldEditionDrawerLine,
} from '@/features/collectibles/held-editions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  formatMarketRelativePhrase,
  formatMarketRelativeTime,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  buyNowNear,
  currentBidNear,
  fetchScarceAuctionView,
  formatAuctionCountdown,
  minBidIncrementNear,
  minNextBidNear,
  minNextBidYocto,
} from '@/features/scarces/scarce-auction';
import {
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { ScarceBuyFactsMeta } from '@/features/scarces/scarce-buy-facts-meta';
import {
  ScarceListingFactsSheet,
  type ScarceListingFacts,
} from '@/features/scarces/scarce-listing-facts-sheet';
import { SCARCE_Z } from '@/features/scarces/scarce-overlay-z';
import {
  postScarceKey,
  setScarceEmbedOverride,
} from '@/features/scarces/scarce-embed-ledger';
import { ScarceCommerceSummary } from '@/features/scarces/scarce-commerce-summary';
import { ScarceBuyCover } from '@/features/scarces/scarce-buy-cover';
import { collectionCoverPostcard } from '@/features/scarces/collection-page-view';
import { ScarceClipPlayer } from '@/features/scarces/scarce-clip-player';
import { scarcePlaybackSessionId } from '@/features/scarces/scarce-playback-session';
import { ScarcePartyLine } from '@/features/scarces/scarce-party-line';
import {
  resolveScarcePartyIds,
  scarceMakerPartyLabel,
} from '@/features/scarces/scarce-party-ids';
import { ScarcePostPreview } from '@/features/scarces/scarce-post-preview';
import {
  ScarceProvenanceCopy,
  isScarceOriginalSelf,
  resolveScarceBodyText,
} from '@/features/scarces/scarce-provenance-copy';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  useScarceCollectionHydrate,
  useScarceListingStory,
  useScarceMintSummary,
  useScarceRoyalty,
} from '@/features/scarces/use-scarce-commerce-hydrate';
import { useKeyedLoad } from '@/hooks/use-keyed-load';
import { useMobileFieldFocusScroll } from '@/hooks/use-mobile-field-focus-scroll';
import { finalizeAmountInput, normalizeAmountInput } from '@/lib/amount-input';
import { accountIdsEqual } from '@/lib/account-match';
import { nearToYocto, yoctoToNear } from '@/lib/app-near-rpc';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  parseDropPaintSnapshot,
  parsePostText,
  socialTimeProps,
} from '@/lib/post-display';
import { fallbackLabel } from '@/lib/profile-display';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { collectionIdFromTokenId } from '@/features/market/market-listings';
const NEAR_INPUT_DECIMALS = 4;
const NO_BID_ROWS: ScarcesEventRow[] = [];

export interface ScarceBidSuccessDetail {
  tokenId: string;
  amountNear?: string;
  settled?: boolean;
}

interface ScarceBidFormProps {
  formId: string;
  post?: PostRow | null;
  embed?: PostScarceEmbed | null;
  listing?: {
    tokenId: string;
    title?: string;
    description?: string;
    mediaUrl?: string | null;
    mediumKind?: string | null;
    sellerId: string;
    artistId?: string;
    priceNear?: string;
    sourcePostPath?: string;
    postHref?: string | null;
    listedAtMs?: number;
    playable?: ScarcePlayableMedia;
    playables?: ScarcePlayableMedia[];
  } | null;
  authorName?: string | null;
  onSuccess?: (detail: ScarceBidSuccessDetail) => void;
  onFooterStateChange?: (state: CommerceSheetFooterState | null) => void;
}

function authorFromSourcePostPath(
  path: string | null | undefined
): string | undefined {
  if (!path?.trim()) return undefined;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  return match?.[1]?.trim() || undefined;
}

function titleFromPost(post: PostRow | null | undefined): string | null {
  if (!post) return null;
  const text = parsePostText(post.value).trim();
  if (!text) return null;
  const firstLine = text.split(/\r?\n/)[0]?.trim() ?? text;
  if (firstLine.length <= 80) return firstLine;
  const window = firstLine.slice(0, 80);
  const lastSpace = window.lastIndexOf(' ');
  return (lastSpace >= 40 ? window.slice(0, lastSpace) : window).trimEnd();
}

function formatNearLabel(near: string | null | undefined): string {
  if (!near?.trim()) return '—';
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n)) return `${near.trim()} NEAR`;
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} NEAR`;
}

/** Compact amount for meta chips (no repeated “NEAR” on every segment). */
function formatNearShort(near: string | null | undefined): string {
  if (!near?.trim()) return '—';
  const n = Number.parseFloat(near);
  if (!Number.isFinite(n)) return near.trim();
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** Bare stamp on a bid ledger row. The section already says this is the auction. */
export function bidHistoryClock(
  blockTimestamp: number | string | null | undefined,
  nowMs = Date.now()
): { label: string; atMs: number } | null {
  const atMs = normalizeSocialTimestamp(indexerTimestampMs(blockTimestamp));
  if (!atMs) return null;
  const label = formatMarketRelativeTime(atMs, nowMs);
  return label ? { label, atMs } : null;
}

function bidRowAmountNear(row: ScarcesEventRow): string | null {
  let raw = row.bidAmount ?? row.amount ?? row.price;
  if (!raw?.trim() && row.extraData?.trim()) {
    try {
      const extra = JSON.parse(row.extraData) as Record<string, unknown>;
      const fromExtra = extra.bid_amount ?? extra.bidAmount ?? extra.amount;
      if (typeof fromExtra === 'string' || typeof fromExtra === 'number') {
        raw = String(fromExtra);
      }
    } catch {
      /* ignore */
    }
  }
  if (!raw?.trim()) return null;
  if (/^\d+$/.test(raw.trim())) return yoctoToNear(raw.trim());
  return raw.trim();
}

export function ScarceBidForm({
  formId,
  post = null,
  embed = null,
  listing = null,
  authorName = null,
  onSuccess,
  onFooterStateChange,
}: ScarceBidFormProps) {
  const {
    accountId: viewerAccountId,
    isConnected,
    getSigningWallet,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const onAmountFocus = useMobileFieldFocusScroll<HTMLInputElement>();
  const [pending, setPending] = useState<'bid' | 'buyNow' | 'settle' | null>(
    null
  );
  const [fieldError, setFieldError] = useState<string | null>(null);
  /** Null until they type — the field follows the live minimum until then. */
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [factsOpen, setFactsOpen] = useState(false);

  const tokenId = listing?.tokenId ?? embed?.tokenId ?? '';
  const mediumKind =
    listing?.mediumKind?.trim() || embed?.mediumKind?.trim() || null;
  const collectionId =
    embed?.collectionId?.trim() ||
    (tokenId ? collectionIdFromTokenId(tokenId) : null) ||
    undefined;
  const playbackSessionId = scarcePlaybackSessionId({
    collectionId,
    tokenId,
  });
  const auctionLoad = useKeyedLoad(
    tokenId.trim() || null,
    fetchScarceAuctionView
  );
  const auction = auctionLoad.value ?? null;
  const auctionLoading = !auctionLoad.settled;
  const amountInput =
    amountDraft ?? (auction && !auction.isEnded ? minNextBidNear(auction) : '');
  const story = useScarceListingStory({
    tokenId,
    known: {
      description: listing?.description,
      mediaUrl: listing?.mediaUrl?.trim() || embed?.mediaUrl,
      sourcePostPath: listing?.sourcePostPath,
      playable: listing?.playable,
      playables: listing?.playables,
    },
  });
  const storySettled =
    Boolean(listing?.description?.trim() || post) || story.settled;
  const mint = useScarceMintSummary(tokenId || null);
  const { mintedAtMs, mintPriceNear } = mint;
  const mintSettled = mint.settled;
  const { royalty, settled: royaltySettled } = useScarceRoyalty(
    tokenId.trim() ? { tokenId } : null
  );
  const tokenBidRows =
    useKeyedLoad(tokenId.trim() || null, (id) =>
      createReadOnlyOnSocialClient().query.scarces.bids(id, { limit: 80 })
    ).value ?? NO_BID_ROWS;
  const sellerId = listing?.sellerId ?? auction?.sellerId ?? post?.accountId;
  const title = listing?.title?.trim() || titleFromPost(post) || 'Scarce';
  const resolvedDescription =
    listing?.description?.trim() || story.description || null;
  const descriptionPending =
    !storySettled &&
    !resolveScarceBodyText({
      title,
      description: resolvedDescription,
      post,
    });
  const resolvedMediaUrl =
    listing?.mediaUrl?.trim() ||
    embed?.mediaUrl?.trim() ||
    story.mediaUrl ||
    null;
  const resolvedSourcePostPath =
    listing?.sourcePostPath?.trim() ||
    story.sourcePostPath ||
    parseDropPaintSnapshot(post?.value ?? '')?.sourcePostPath?.trim() ||
    null;
  const resolvedPlayable = listing?.playable ?? story.playable;
  const resolvedPlayables = listing?.playables ?? story.playables ?? undefined;
  const knownArtistId =
    listing?.artistId?.trim() ||
    authorFromSourcePostPath(resolvedSourcePostPath) ||
    null;
  const {
    artistId: hydratedArtistId,
    artistSettled: artistHydrateSettled,
    event: hydratedEvent,
  } = useScarceCollectionHydrate(collectionId, !listing?.artistId?.trim());
  const parties = resolveScarcePartyIds({
    sellerId,
    knownArtistId,
    hydratedArtistId,
    artistReady: Boolean(knownArtistId) || artistHydrateSettled,
  });
  const artistId = parties.artistId;
  const showDistinctSeller = parties.showDistinctSeller;
  const isOwnAuction =
    Boolean(viewerAccountId) &&
    Boolean(sellerId) &&
    accountIdsEqual(viewerAccountId!, sellerId!);
  const isHighestBidder =
    Boolean(viewerAccountId) &&
    Boolean(auction?.highestBidder) &&
    accountIdsEqual(viewerAccountId!, auction!.highestBidder!);
  const expiresAtNs = auction?.expiresAtNs ?? null;
  const countdown = expiresAtNs
    ? formatAuctionCountdown(expiresAtNs, nowMs)
    : auction?.isEnded
      ? 'Ended'
      : null;
  const ended = Boolean(auction?.isEnded) || countdown === 'Ended';
  const clockRunning = Boolean(expiresAtNs) && countdown !== 'Ended';
  /** Clock says ended before the chain does — re-read until it agrees. */
  const clockFlipped = countdown === 'Ended' && auction?.isEnded === false;
  const buyNow = auction && !ended ? buyNowNear(auction) : null;

  // Only this listing’s bids — last `bid_count` events match on-chain state.
  const bidHistory = useMemo(() => {
    const count = auction?.bidCount ?? 0;
    if (count <= 0 || tokenBidRows.length === 0) return [];
    const current = tokenBidRows.slice(-count);
    return [...current].reverse();
  }, [auction?.bidCount, tokenBidRows]);

  useEffect(() => {
    if (!clockRunning || !expiresAtNs) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs((prev) =>
        formatAuctionCountdown(expiresAtNs, prev) ===
        formatAuctionCountdown(expiresAtNs, now)
          ? prev
          : now
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [clockRunning, expiresAtNs]);

  const reloadAuction = useEffectEvent(async () => {
    auctionLoad.replace(await fetchScarceAuctionView(tokenId));
  });
  useEffect(() => {
    if (!clockFlipped) return;
    void reloadAuction();
    const timer = window.setInterval(() => void reloadAuction(), 1000);
    return () => window.clearInterval(timer);
  }, [clockFlipped]);

  const minNear = auction && !ended ? minNextBidNear(auction) : null;
  const highNear = auction ? currentBidNear(auction) : null;
  const stepNear = auction ? minBidIncrementNear(auction) : null;
  const normalizedAmount = finalizeAmountInput(
    amountInput,
    NEAR_INPUT_DECIMALS
  );
  const buyNowYocto = (() => {
    if (!auction?.buyNowPriceYocto) return 0n;
    try {
      return BigInt(auction.buyNowPriceYocto);
    } catch {
      return 0n;
    }
  })();
  const bidMeetsBuyNow = (() => {
    if (buyNowYocto <= 0n || !normalizedAmount) return false;
    try {
      return BigInt(nearToYocto(normalizedAmount)) >= buyNowYocto;
    } catch {
      return false;
    }
  })();
  const bidMeetsMin = (() => {
    if (!auction || !normalizedAmount) return false;
    try {
      return BigInt(nearToYocto(normalizedAmount)) >= minNextBidYocto(auction);
    } catch {
      return false;
    }
  })();
  // Next-bid floor already at/above Buy now → primary is Buy now.
  const minMeetsBuyNow =
    buyNowYocto > 0n &&
    Boolean(auction) &&
    minNextBidYocto(auction!) >= buyNowYocto;
  const canBid =
    isConnected &&
    !pending &&
    !auctionLoading &&
    Boolean(tokenId) &&
    Boolean(auction) &&
    !ended &&
    !isOwnAuction &&
    bidMeetsMin;

  function applyAmountInput(raw: string) {
    setAmountDraft(normalizeAmountInput(raw, NEAR_INPUT_DECIMALS));
    setFieldError(null);
  }

  async function placeBidAmount(amountNear: string, kind: 'bid' | 'buyNow') {
    if (!tokenId || !auction) {
      setFieldError('Auction isn’t ready yet. Try again in a moment.');
      return;
    }
    let depositYocto: string;
    try {
      depositYocto = nearToYocto(amountNear);
    } catch {
      setFieldError('Enter a valid NEAR amount.');
      return;
    }
    // Under-min is blocked in the CTA (disabled + label shows the floor).
    if (kind === 'bid' && BigInt(depositYocto) < minNextBidYocto(auction)) {
      return;
    }

    // Contract auto-settles when bid >= buy_now — mirror that in UX/toasts.
    const buyNowYocto = auction.buyNowPriceYocto
      ? BigInt(auction.buyNowPriceYocto)
      : 0n;
    const settlesImmediately =
      kind === 'buyNow' ||
      (buyNowYocto > 0n && BigInt(depositYocto) >= buyNowYocto);

    setPending(settlesImmediately ? 'buyNow' : kind);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const response = await client.scarces.auctions.placeBid(
        tokenId,
        amountNear,
        { depositYocto }
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: settlesImmediately
          ? txToastConfirming.buyingScarceNow
          : txToastConfirming.biddingScarce,
        successMessage: settlesImmediately
          ? (heldCopySuccessLine(tokenId, mediumKind, 'collected') ??
            txToastSuccess.scarceBoughtNow)
          : txToastSuccess.scarceBidPlaced,
        failureMessage: settlesImmediately
          ? txToastError.buyScarceNowFailed
          : txToastError.bidScarceFailed,
      });
      if (!confirmed) return;

      if (post) {
        setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
          status: settlesImmediately ? 'sold' : 'auction',
          tokenId,
          priceNear: amountNear,
          events: [],
        });
      }

      onSuccess?.({
        tokenId,
        amountNear,
        settled: settlesImmediately,
      });
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : settlesImmediately
              ? txToastError.buyScarceNowFailed
              : txToastError.bidScarceFailed,
      });
    } finally {
      setPending(null);
    }
  }

  async function handleSubmit() {
    setFieldError(null);
    if (isOwnAuction) {
      setFieldError('You can’t bid on your own auction.');
      return;
    }
    if (ended) {
      setFieldError('This auction has ended. Settle it below.');
      return;
    }
    const amountNear = finalizeAmountInput(amountInput, NEAR_INPUT_DECIMALS);
    if (!amountNear) {
      setFieldError('Enter a bid amount.');
      return;
    }
    // Bidding at/above Buy now settles immediately on-chain — use that path.
    await placeBidAmount(
      amountNear,
      bidMeetsBuyNow || minMeetsBuyNow ? 'buyNow' : 'bid'
    );
  }

  async function handleBuyNow() {
    setFieldError(null);
    if (!buyNow) {
      setFieldError('Buy now isn’t available on this auction.');
      return;
    }
    if (isOwnAuction) {
      setFieldError('You can’t buy your own auction.');
      return;
    }
    await placeBidAmount(buyNow, 'buyNow');
  }

  async function handleSettle() {
    setFieldError(null);
    if (!tokenId || !ended) {
      setFieldError('Auction hasn’t ended yet.');
      return;
    }
    setPending('settle');
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const response = await client.scarces.auctions.settle(tokenId);
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.settlingScarceAuction,
        successMessage:
          isHighestBidder && !isOwnAuction
            ? (heldCopySuccessLine(tokenId, mediumKind, 'collected') ??
              txToastSuccess.scarceAuctionCollected)
            : txToastSuccess.scarceAuctionSettled,
        failureMessage: txToastError.settleScarceAuctionFailed,
      });
      if (!confirmed) return;
      if (post) {
        setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
          status: auction?.reserveMet ? 'sold' : 'none',
          tokenId,
          events: [],
        });
      }
      onSuccess?.({ tokenId, settled: true });
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.settleScarceAuctionFailed,
      });
    } finally {
      setPending(null);
    }
  }

  const footerState = ((): CommerceSheetFooterState | null => {
    if (auctionLoading && !isOwnAuction) {
      return {
        visible: true,
        primaryLoading: true,
        primaryLabel: 'Bid',
        primaryPendingLabel: 'Bidding…',
        canSubmit: false,
        pending: false,
        disabled: true,
      };
    }
    const visible = ended || (!isOwnAuction && Boolean(auction));
    if (!visible) return null;

    if (ended) {
      const settleLabel = !isConnected
        ? 'Connect'
        : isHighestBidder && !isOwnAuction
          ? 'Collect'
          : isOwnAuction
            ? 'Complete sale'
            : 'Settle auction';
      return {
        visible: true,
        primaryType: 'button',
        primaryLabel: settleLabel,
        primaryPendingLabel:
          isHighestBidder && !isOwnAuction ? 'Collecting…' : 'Settling…',
        canSubmit: isConnected ? !pending : true,
        pending: pending === 'settle',
        disabled: Boolean(pending) || (isConnected && !tokenId),
        onPrimaryClick: () => {
          void handleSettle();
        },
      };
    }

    const buyNowPath = bidMeetsBuyNow || minMeetsBuyNow;
    const bidAmountLabel = bidMeetsMin
      ? formatNearLabel(normalizedAmount)
      : formatNearLabel(minNear);
    return {
      visible: true,
      primaryLabel: isConnected
        ? buyNowPath
          ? `Buy now · ${formatNearLabel(buyNow ?? normalizedAmount ?? minNear)}`
          : `Bid · ${bidAmountLabel}`
        : 'Connect',
      primaryPendingLabel: buyNowPath ? 'Buying…' : 'Bidding…',
      canSubmit: isConnected ? canBid : true,
      pending: pending === 'bid' || pending === 'buyNow',
      disabled: Boolean(pending) || (isConnected && !canBid),
      secondary:
        buyNow && isConnected && !buyNowPath
          ? {
              label: `Buy now · ${formatNearLabel(buyNow)}`,
              pending: pending === 'buyNow',
              pendingLabel: 'Buying…',
              disabled: Boolean(pending),
              onClick: () => {
                void handleBuyNow();
              },
            }
          : null,
    };
  })();

  useSyncCommerceSheetFooter(footerState, onFooterStateChange);

  const listingFacts: ScarceListingFacts = {
    title,
    kind: 'auction',
    askNear: highNear ?? minNear ?? listing?.priceNear ?? null,
    mintPriceNear,
    mintedAtMs,
    listedAtMs: listing?.listedAtMs ?? null,
    mediumKind,
    authorId: artistId ?? null,
    sellerId: sellerId ?? null,
    sourcePostPath: resolvedSourcePostPath,
    postHref: listing?.postHref ?? null,
    tokenId: tokenId || null,
    collectionId: collectionId ?? null,
    royalty,
    royaltyLoading: !royaltySettled,
    mintLoading: !mintSettled,
    eventStartsAtMs: hydratedEvent?.eventStartsAtMs ?? null,
    eventEndsAtMs: hydratedEvent?.eventEndsAtMs ?? null,
    eventStartsAtPreviousMs: hydratedEvent?.eventStartsAtPreviousMs ?? null,
    eventEndsAtPreviousMs: hydratedEvent?.eventEndsAtPreviousMs ?? null,
    place: hydratedEvent?.place ?? null,
    placeName: hydratedEvent?.placeName ?? null,
    accessEndsAtMs: hydratedEvent?.accessEndsAtMs ?? null,
    description: resolvedDescription ?? hydratedEvent?.description ?? null,
  };

  return (
    <>
      <form
        id={formId}
        className="profile-support-form"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        {/* Same cover plane as Market — post preview only when no scarce media. */}
        {resolvedPlayable ? (
          <ScarceClipPlayer
            key={resolvedPlayable.url}
            clip={resolvedPlayable}
            {...(resolvedPlayables?.length
              ? { tracks: resolvedPlayables }
              : {})}
            poster={resolvedMediaUrl}
            commerce
            postcard={collectionCoverPostcard(mediumKind)}
            {...(playbackSessionId
              ? {
                  persist: {
                    collectionId: playbackSessionId,
                    title,
                  },
                  creatorId: sellerId,
                }
              : {})}
          />
        ) : resolvedMediaUrl ? (
          <ScarceBuyCover
            src={resolvedMediaUrl}
            label={title}
            postcard={collectionCoverPostcard(mediumKind)}
          />
        ) : post ? (
          <ScarcePostPreview
            post={post}
            creatorDisplayName={authorName}
            mediaUrl={resolvedMediaUrl}
            disableLiveSvg
            cardBg={embed?.cardBg}
          />
        ) : null}

        <ScarceCommerceSummary
          title={title}
          mark={heldEditionDrawerLine(tokenId, mediumKind)}
          story={
            <ScarceProvenanceCopy
              title={title}
              description={resolvedDescription}
              post={post}
              postHref={listing?.postHref}
              sourcePostPath={resolvedSourcePostPath ?? listing?.sourcePostPath}
              hideOriginalLink={isScarceOriginalSelf(
                post,
                resolvedSourcePostPath ?? listing?.sourcePostPath,
                listing?.postHref
              )}
              descriptionPending={descriptionPending}
              event={
                hydratedEvent
                  ? {
                      eventStartsAtMs: hydratedEvent.eventStartsAtMs,
                      eventEndsAtMs: hydratedEvent.eventEndsAtMs,
                      eventStartsAtPreviousMs:
                        hydratedEvent.eventStartsAtPreviousMs,
                      eventEndsAtPreviousMs:
                        hydratedEvent.eventEndsAtPreviousMs,
                      place: hydratedEvent.place,
                      placeName: hydratedEvent.placeName,
                      accessEndsAtMs: hydratedEvent.accessEndsAtMs,
                      kind: hydratedEvent.kind,
                    }
                  : null
              }
            />
          }
          parties={
            parties.artistPending ||
            artistId ||
            (showDistinctSeller && sellerId) ? (
              <>
                {parties.artistPending ? (
                  <ScarcePartyLine pending />
                ) : artistId ? (
                  <ScarcePartyLine
                    label={scarceMakerPartyLabel(showDistinctSeller)}
                    accountId={artistId}
                  />
                ) : null}
                {showDistinctSeller && sellerId ? (
                  <ScarcePartyLine label="Seller" accountId={sellerId} />
                ) : null}
              </>
            ) : null
          }
          price={
            <>
              <div className="scarce-buy-deal-row">
                <p className="scarce-buy-price">
                  {auctionLoading ? (
                    <span
                      className="standing-row-shimmer scarce-buy-price-skel"
                      aria-hidden
                    />
                  ) : ended ? (
                    auction?.reserveMet ? (
                      `Ended · ${formatNearLabel(highNear)}`
                    ) : (
                      'Ended · reserve not met'
                    )
                  ) : highNear ? (
                    `High bid · ${formatNearLabel(highNear)}`
                  ) : minNear ? (
                    `Reserve · ${formatNearLabel(minNear)}`
                  ) : (
                    'Auction'
                  )}
                </p>
                <ScarceBuyFactsMeta
                  parts={
                    listing?.listedAtMs
                      ? [
                          `Listed ${formatMarketRelativePhrase(listing.listedAtMs)}`,
                        ]
                      : []
                  }
                  onOpenFacts={() => setFactsOpen(true)}
                />
              </div>
              {!ended && !auctionLoading ? (
                <p className="profile-support-hint scarce-buy-meta">
                  {[
                    countdown
                      ? countdown === 'Ended'
                        ? 'Ended'
                        : `Ends ${countdown}`
                      : auction?.expiresAtNs == null
                        ? 'Starts on first bid'
                        : null,
                    stepNear ? `Step ${formatNearShort(stepNear)}` : null,
                    buyNow && !bidMeetsBuyNow && !minMeetsBuyNow
                      ? `Buy now ${formatNearShort(buyNow)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {stepNear || (buyNow && !bidMeetsBuyNow && !minMeetsBuyNow)
                    ? ' NEAR'
                    : ''}
                </p>
              ) : null}
            </>
          }
        />

        {bidHistory.length > 0 ? (
          <div className="scarce-bid-history" aria-label="Bids this auction">
            <p className="scarce-mood-picker-label">This auction</p>
            <ul className="scarce-bid-history-list">
              {bidHistory.map((row, index) => {
                const amountNear = bidRowAmountNear(row);
                const amount = amountNear ? formatNearLabel(amountNear) : '—';
                const bidder = row.bidder || row.buyerId || row.author;
                const clock = bidHistoryClock(row.blockTimestamp);
                return (
                  <li
                    key={`${row.blockTimestamp}:${bidder}:${index}`}
                    className="scarce-bid-history-row"
                  >
                    <span className="scarce-bid-history-bidder">
                      @{fallbackLabel(bidder)}
                    </span>
                    <span className="scarce-bid-history-end">
                      <span className="scarce-bid-history-amount">
                        {amount}
                      </span>
                      {clock ? (
                        <time
                          className="standing-row-time"
                          {...socialTimeProps(clock.atMs)}
                        >
                          {clock.label}
                        </time>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : !auctionLoading && !ended ? (
          <p className="profile-support-hint">No bids yet this auction.</p>
        ) : null}

        {!isOwnAuction && auction && !ended ? (
          <>
            <AmountField
              inputRef={markSheetInitialField}
              value={amountInput}
              onValueChange={applyAmountInput}
              maxDecimals={NEAR_INPUT_DECIMALS}
              onFocus={onAmountFocus}
              placeholder={minNear ?? '0'}
              aria-label="Bid in NEAR"
              invalid={Boolean(fieldError)}
              unit="NEAR"
              disabled={Boolean(pending) || auctionLoading}
            />
            {bidMeetsBuyNow && !minMeetsBuyNow ? (
              <p className="profile-support-hint">
                Meets Buy now — you win immediately.
              </p>
            ) : null}
          </>
        ) : null}

        {fieldError ? (
          <p className="profile-support-error" role="alert">
            {fieldError}
          </p>
        ) : isOwnAuction && !ended ? (
          <p className="profile-support-hint">Your auction.</p>
        ) : !isConnected && !ended ? (
          <p className="profile-support-hint">Connect to bid.</p>
        ) : null}
      </form>
      <ScarceListingFactsSheet
        open={factsOpen}
        onClose={() => setFactsOpen(false)}
        zIndex={SCARCE_Z.nestedOverCommerce}
        facts={listingFacts}
      />
    </>
  );
}
