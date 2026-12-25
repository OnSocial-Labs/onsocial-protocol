'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PostRow, PostScarceEmbed } from '@onsocial/sdk';
import { CollectionQtyStepper } from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  useAppWallet,
  WalletConnectedReviewError,
} from '@/contexts/app-wallet-context';
import '@/features/scarces/scarce-buy-deal.css';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import {
  heldCopySuccessLine,
  heldEditionDrawerLine,
} from '@/features/collectibles/held-editions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  collectionIdFromTokenId,
  formatMarketRelativePhrase,
  findLiveListingForPost,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import {
  executeListingAction,
  type ListingActionItem,
} from '@/features/scarces/listing-actions';
import {
  fetchOfferFromBuyer,
  viewerOfferCta,
  viewerOfferCtaLabel,
} from '@/features/scarces/scarce-offers';
import { ScarceBuyFactsMeta } from '@/features/scarces/scarce-buy-facts-meta';

import {
  formatScarceBuyNearAsk,
  formatScarceBuyPrice,
  scarceBuyCommitActionLabel,
  scarceBuyDealParts,
  scarceBuyDisplayDollarLabel,
  scarceBuyPriceLine,
} from '@/features/scarces/scarce-buy-deal';
import { supplyUnitForMediumKind } from '@/features/scarces/drop-templates';
import {
  mintSupplyClosed,
  pollDropRemaining,
  pollLazyListing,
} from '@/features/scarces/mint-index-confirm';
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
import {
  useScarceCollectionHydrate,
  useScarceListingStory,
  useScarceMintSummary,
  useScarceRoyalty,
} from '@/features/scarces/use-scarce-commerce-hydrate';
import { ScarceTraits } from '@/features/scarces/scarce-traits';
import {
  createAppScarcesWalletClient,
  fetchLazyListingPriceYocto,
  LazyListingNotFoundError,
  readFixedSalePriceYocto,
  resolveLazyListingDepositYocto,
} from '@/features/scarces/scarces-wallet-client';
import {
  buyerMaxNear,
  dollarBuyPricePending,
  dollarNearEstimateLabel,
  dollarStickerLabel,
  fetchDollarOracle,
  fetchDollarSticker,
  fetchNearUsdQuote,
  formatUsdE6,
  ORACLE_CALL_FEE,
  yoctoForUsd,
  type DollarOracle,
  type DollarScope,
  type DollarSticker,
} from '@/features/scarces/dollar-price';
import {
  nearChainPayTokens,
  purchaseDollarScarce,
  quoteDryTokenAmountIn,
  type DollarPayToken,
} from '@/features/scarces/dollar-purchase';
import { scarceBuyAfford } from '@/features/scarces/scarce-buy-afford';
import {
  judgeDropAsk,
  judgeNearAsk,
  settleBuyAsk,
} from '@/features/scarces/scarce-buy-quote';
import {
  forgetDrop,
  forgetMarketListing,
  repriceDrop,
  repriceMarketListing,
} from '@/lib/catalog-trade';
import { refreshOwnedHoldings } from '@/lib/owned-holdings-refresh';
import { useKeyedLoad } from '@/hooks/use-keyed-load';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { useWalletNearBalance } from '@/hooks/use-wallet-near-balance';
import { accountIdsEqual } from '@/lib/account-match';
import {
  nearToYocto,
  yoctoToNear,
  normalizeFtBalanceYocto,
  viewNearContract,
} from '@/lib/app-near-rpc';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { parseDropPaintSnapshot, parsePostText } from '@/lib/post-display';
import {
  scarceAskNote,
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
} from '@/lib/wallet-errors';

export interface ScarceBuySuccessDetail {
  listingId?: string;
  tokenId?: string;
}

export interface ScarceBuyGoneDetail {
  listingId?: string;
  tokenId?: string;
  collectionId?: string;
}

interface ScarceBuyFormProps {
  formId: string;
  post?: PostRow | null;
  /** Standalone market listing (no feed post). */
  listing?: {
    listingId?: string;
    tokenId?: string;
    collectionId?: string;
    status: PostScarceEmbed['status'];
    priceNear?: string;
    /** Indexed dollar sticker in millionths. Empty when the ask is NEAR. */
    usdE6?: string;
    title?: string;
    description?: string;
    mediaUrl?: string | null;
    creatorId?: string;
    /** Original mint creator when different from seller (resale). */
    artistId?: string;
    cardBg?: string;
    copies?: number;
    remaining?: number;
    /** Medium kind for supply nouns (tickets / copies / editions). */
    mediumKind?: string | null;
    sourcePostPath?: string;
    postHref?: string | null;
    listedAtMs?: number;
    /** Known viewer offer — Buy paints Update offer on first paint. */
    viewerOfferNear?: string | null;
    playable?: ScarcePlayableMedia;
    playables?: ScarcePlayableMedia[];
    alreadyOwnsEdition?: boolean;
    maxQuantity?: number;
  } | null;
  embed?: PostScarceEmbed | null;
  /** Profile display name for text-card preview byline. */
  authorName?: string | null;
  onSuccess?: (detail: ScarceBuySuccessDetail) => void;
  /** Listing sold or the drop closed before the wallet opened. */
  onListingGone?: (detail: ScarceBuyGoneDetail) => void;
  /** Secondary path for fixed-price resales — opens offer sheet. */
  onMakeOffer?: (detail?: { amountNear?: string | null }) => void;
  /** Viewer already owns an edition — Mint/Buy another. */
  alreadyOwnsEdition?: boolean;
  onFooterStateChange?: (state: CommerceSheetFooterState | null) => void;
}

const NO_PAY_TOKENS: DollarPayToken[] = [];

function scalePriceNear(
  priceNear: string | undefined,
  quantity: number
): string | undefined {
  if (!priceNear?.trim()) return undefined;
  const n = Number.parseFloat(priceNear);
  if (!Number.isFinite(n)) return priceNear.trim();
  const total = n * Math.max(1, quantity);
  return String(total);
}

function resolveMintMaxQuantity(opts: {
  listingMax?: number | null;
  remaining?: number | null;
}): number {
  const caps: number[] = [];
  if (
    typeof opts.listingMax === 'number' &&
    Number.isFinite(opts.listingMax) &&
    opts.listingMax > 0
  ) {
    caps.push(Math.floor(opts.listingMax));
  }
  if (
    typeof opts.remaining === 'number' &&
    Number.isFinite(opts.remaining) &&
    opts.remaining > 0
  ) {
    caps.push(Math.floor(opts.remaining));
  }
  if (caps.length === 0) return 1;
  return Math.max(1, Math.min(...caps, 10));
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

function authorFromSourcePostPath(
  path: string | null | undefined
): string | undefined {
  if (!path?.trim()) return undefined;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  return match?.[1]?.trim() || undefined;
}

export function ScarceBuyForm({
  formId,
  post = null,
  listing = null,
  embed = null,
  authorName = null,
  onSuccess,
  onListingGone,
  onMakeOffer,
  alreadyOwnsEdition: alreadyOwnsEditionProp = false,
  onFooterStateChange,
}: ScarceBuyFormProps) {
  const {
    accountId: viewerAccountId,
    isConnected,
    getSigningWallet,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [pending, setPending] = useState(false);
  /** Listing the Delist / Cancel tap armed — a new listing reads unarmed. */
  const [confirmDelistFor, setConfirmDelistFor] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [sessionHint, setSessionHint] = useState<string | null>(null);
  const [payAssetId, setPayAssetId] = useState('near');
  const [quantityInput, setQuantity] = useState(1);
  const [factsOpen, setFactsOpen] = useState(false);
  const [quotedPriceNear, setQuotedPriceNear] = useState<string | null>(null);
  const [quotedRemaining, setQuotedRemaining] = useState<number | null>(null);
  const [askNote, setAskNote] = useState<string | null>(null);

  const status = listing?.status ?? embed?.status ?? 'none';
  const listingId = listing?.listingId ?? embed?.listingId;
  const tokenId = listing?.tokenId ?? embed?.tokenId;
  const collectionId =
    listing?.collectionId?.trim() ||
    embed?.collectionId?.trim() ||
    (tokenId ? collectionIdFromTokenId(tokenId) : null) ||
    undefined;
  const playbackSessionId = scarcePlaybackSessionId({
    collectionId,
    tokenId,
  });
  const priceNear = quotedPriceNear ?? listing?.priceNear ?? embed?.priceNear;
  const copies = listing?.copies ?? embed?.copies;
  const remaining = quotedRemaining ?? listing?.remaining ?? embed?.remaining;
  const mediumKind =
    listing?.mediumKind?.trim() || embed?.mediumKind?.trim() || null;
  const supplyUnit = supplyUnitForMediumKind(mediumKind).unit;
  const title = listing?.title?.trim() || titleFromPost(post) || 'Scarce';
  const story = useScarceListingStory({
    listingId,
    tokenId,
    known: {
      description: listing?.description,
      mediaUrl: listing?.mediaUrl?.trim() || embed?.mediaUrl,
      sourcePostPath: listing?.sourcePostPath,
      playable: listing?.playable,
      playables: listing?.playables,
    },
  });
  /** False until catalog story hydrate finishes — holds the teaser line. */
  const storySettled =
    Boolean(listing?.description?.trim() || post) || story.settled;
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
  const sellerId =
    listing?.creatorId ?? embed?.creatorId ?? post?.accountId ?? null;
  const artistFromListing = listing?.artistId?.trim() || undefined;
  // Provenance author — not post.accountId (often the listing poster / seller).
  const artistFromPost =
    authorFromSourcePostPath(resolvedSourcePostPath) || undefined;
  const knownArtistId = artistFromListing || artistFromPost || null;
  const {
    artistId: hydratedArtistId,
    artistSettled: artistHydrateSettled,
    event: hydratedEvent,
  } = useScarceCollectionHydrate(collectionId, !knownArtistId);
  const parties = resolveScarcePartyIds({
    sellerId,
    knownArtistId,
    hydratedArtistId,
    artistReady: Boolean(knownArtistId) || artistHydrateSettled,
  });
  const artistId = parties.artistId;
  const showDistinctSeller = parties.showDistinctSeller;
  const artistFace = usePostAuthorProfiles(artistId?.trim() ? [artistId] : []);
  const artistProfileName =
    (artistId === post?.accountId ? authorName : null) ||
    (artistId ? artistFace[artistId]?.displayName : null) ||
    null;
  const artistAvatarUrl = artistId
    ? (artistFace[artistId]?.avatarUrl ?? null)
    : null;

  const mint = useScarceMintSummary(
    status === 'lazy_listing' || status === 'drop' ? null : (tokenId ?? null)
  );
  const { mintedAtMs, mintPriceNear } = mint;
  const mintSettled = mint.settled;
  const { royalty, settled: royaltySettled } = useScarceRoyalty({
    collectionId,
    listingId,
    tokenId,
  });

  const isOwnListing =
    Boolean(viewerAccountId) &&
    Boolean(sellerId) &&
    accountIdsEqual(viewerAccountId!, sellerId!);

  const isLazyBuy = status === 'lazy_listing' && Boolean(listingId);
  const isDropBuy = status === 'drop' && Boolean(collectionId);
  const copyMark =
    !isDropBuy && tokenId ? heldEditionDrawerLine(tokenId, mediumKind) : null;
  const isMarketBuy = status === 'listed' && Boolean(tokenId);
  const isPrimaryMint = isLazyBuy || isDropBuy;
  const dollarScope: DollarScope | null = isMarketBuy
    ? 'sale'
    : isLazyBuy
      ? 'lazy'
      : isDropBuy
        ? 'collection'
        : null;
  const dollarId = isMarketBuy
    ? tokenId
    : isLazyBuy
      ? listingId
      : isDropBuy
        ? collectionId
        : null;

  const dollarKey =
    dollarScope && dollarId ? `${dollarScope}:${dollarId}` : null;
  const dollarLookup = useKeyedLoad(
    dollarKey,
    async (): Promise<{
      sticker: DollarSticker | null;
      oracle: DollarOracle | null;
      failed: boolean;
    }> => {
      try {
        const sticker = await fetchDollarSticker(dollarScope!, dollarId!);
        if (!sticker) return { sticker: null, oracle: null, failed: false };
        const oracle = await fetchDollarOracle();
        return { sticker, oracle, failed: false };
      } catch {
        // A missing view (contract not upgraded yet) leaves the NEAR purchase open.
        return { sticker: null, oracle: null, failed: true };
      }
    }
  );
  const dollarSticker = dollarLookup.value?.sticker ?? null;
  const dollarOracle = dollarLookup.value?.oracle ?? null;
  const dollarLookupFailed = dollarLookup.value?.failed ?? false;
  const dollarLookupSettled = dollarLookup.settled;

  const dollarQuote = useKeyedLoad(
    dollarSticker && dollarOracle
      ? `${dollarKey}|${dollarSticker.usdE6}`
      : null,
    async () => {
      const quote = await fetchNearUsdQuote();
      return yoctoForUsd(dollarSticker!.usdE6, quote.price, quote.expo);
    }
  );
  const dollarUnitYocto = dollarQuote.value ?? null;
  const dollarQuoteSettled = dollarQuote.settled;

  const knownUsdE6Raw = listing?.usdE6?.trim() || embed?.usdE6?.trim() || '';
  const knownUsdE6 =
    !dollarSticker && /^\d+$/.test(knownUsdE6Raw) && BigInt(knownUsdE6Raw) > 0n
      ? knownUsdE6Raw
      : null;
  const knownDollarUnitYocto =
    useKeyedLoad(knownUsdE6, async (usdE6) => {
      const quote = await fetchNearUsdQuote();
      return yoctoForUsd(BigInt(usdE6), quote.price, quote.expo);
    }).value ?? null;

  const payTokens =
    useKeyedLoad(
      dollarSticker && ACTIVE_NEAR_NETWORK === 'mainnet' ? dollarKey : null,
      async () => {
        const response = await fetch('/api/onapi/intents/tokens');
        return nearChainPayTokens(response.ok ? await response.json() : []);
      }
    ).value ?? NO_PAY_TOKENS;

  const seededOfferNear = listing?.viewerOfferNear?.trim() || null;
  const offerKey =
    viewerAccountId && tokenId && isMarketBuy && !isOwnListing
      ? `${viewerAccountId}|${tokenId}`
      : null;
  const offerLookup = useKeyedLoad(offerKey, async () => {
    const offer = await fetchOfferFromBuyer(tokenId!, viewerAccountId!);
    return offer?.amountNear?.trim() || null;
  });
  const openOfferNear =
    offerKey && offerLookup.value !== undefined
      ? offerLookup.value
      : seededOfferNear;
  const offerReady = offerLookup.settled || Boolean(seededOfferNear);
  const isBuyable = !isOwnListing && (isLazyBuy || isDropBuy || isMarketBuy);
  /** Own fixed / lazy listing — Delist or Cancel in the footer (not primary drops). */
  const canManageOwnListing = isOwnListing && (isMarketBuy || isLazyBuy);
  const ownManageKind: ListingActionItem['kind'] | null = isMarketBuy
    ? 'delist'
    : isLazyBuy
      ? 'cancel_lazy'
      : null;
  const alreadyOwnsEdition =
    Boolean(listing?.alreadyOwnsEdition) || alreadyOwnsEditionProp;
  const maxQuantity = resolveMintMaxQuantity({
    listingMax: listing?.maxQuantity,
    remaining: isDropBuy ? remaining : null,
  });
  const showMintQty = isDropBuy && maxQuantity > 1;
  const quantity = Math.min(Math.max(1, quantityInput), maxQuantity);
  const mintQty = showMintQty ? quantity : 1;
  const totalPriceNear = scalePriceNear(priceNear, mintQty);
  const isPaidMint =
    Boolean(totalPriceNear?.trim()) && Number.parseFloat(totalPriceNear!) > 0;
  const primaryActionLabel = isPrimaryMint
    ? alreadyOwnsEdition
      ? 'Mint another'
      : 'Mint'
    : alreadyOwnsEdition
      ? 'Buy another'
      : 'Buy';
  const isPaidAsk =
    Boolean(priceNear?.trim()) && Number.parseFloat(priceNear!) > 0;
  const unitDollarLabel = dollarSticker
    ? formatUsdE6(dollarSticker.usdE6, 1)
    : null;
  const knownDollarLabel = scarceBuyDisplayDollarLabel({
    liveDollarLabel: unitDollarLabel,
    lookupSettled: dollarLookupSettled,
    lookupFailed: dollarLookupFailed,
    knownDollarLabel:
      dollarStickerLabel(listing?.usdE6) ?? dollarStickerLabel(embed?.usdE6),
  });
  const dollarNearLabel =
    dollarUnitYocto != null
      ? dollarNearEstimateLabel(dollarUnitYocto, mintQty)
      : null;
  const knownDollarNearLabel =
    !dollarSticker && knownDollarUnitYocto != null
      ? dollarNearEstimateLabel(knownDollarUnitYocto, mintQty)
      : null;
  const nearAskPriceNear = isDropBuy || isMarketBuy ? priceNear : undefined;
  const showSettledNearAsk =
    Boolean(dollarScope && dollarId) &&
    dollarLookupSettled &&
    !dollarLookupFailed &&
    !dollarSticker;
  const unitAskLabel = knownDollarLabel
    ? knownDollarLabel
    : showSettledNearAsk
      ? formatScarceBuyNearAsk(nearAskPriceNear)
      : scarceBuyPriceLine({
          priceNear: nearAskPriceNear,
        });
  const nearDepositYocto = ((): bigint | null => {
    if (dollarSticker) {
      if (!dollarOracle || dollarUnitYocto == null) return null;
      return buyerMaxNear(dollarUnitYocto, mintQty) + ORACLE_CALL_FEE;
    }
    const raw = isDropBuy ? totalPriceNear : priceNear;
    if (!raw?.trim() || Number.parseFloat(raw) <= 0) return 0n;
    try {
      return BigInt(nearToYocto(raw));
    } catch {
      return null;
    }
  })();
  const payWithToken =
    payAssetId !== 'near' &&
    Boolean(dollarSticker && dollarOracle) &&
    ACTIVE_NEAR_NETWORK === 'mainnet';
  const selectedPayToken =
    payTokens.find((token) => token.assetId === payAssetId) ?? null;
  const walletNear = useWalletNearBalance(
    viewerAccountId,
    isConnected && isBuyable && !isOwnListing
  );
  const otherPayLabel =
    payTokens.length === 1
      ? payTokens[0]!.symbol
      : payTokens.length > 1
        ? 'another coin'
        : null;
  const fundingKey =
    payWithToken &&
    selectedPayToken &&
    viewerAccountId &&
    nearDepositYocto != null &&
    nearDepositYocto > 0n
      ? `${selectedPayToken.assetId}|${nearDepositYocto}|${viewerAccountId}`
      : null;
  const liveTokenFunding =
    useKeyedLoad(fundingKey, async () => {
      const token = selectedPayToken!;
      try {
        const [amountIn, balance] = await Promise.all([
          quoteDryTokenAmountIn({
            originAsset: token.assetId,
            amountOutYocto: nearDepositYocto!.toString(),
            recipient: viewerAccountId!,
          }),
          viewNearContract<unknown>(token.contractId, 'ft_balance_of', {
            account_id: viewerAccountId,
          }).then(normalizeFtBalanceYocto),
        ]);
        return { amountIn: BigInt(amountIn), balance };
      } catch {
        return { amountIn: null, balance: null };
      }
    }).value ?? null;
  const afford =
    isConnected && isBuyable && !isOwnListing
      ? scarceBuyAfford({
          depositYocto: nearDepositYocto,
          nearBalanceYocto: walletNear.loading ? null : walletNear.balanceYocto,
          payWithToken,
          tokenAmountIn: liveTokenFunding?.amountIn ?? null,
          tokenBalance: liveTokenFunding?.balance ?? null,
          tokenSymbol: selectedPayToken?.symbol ?? null,
          tokenDecimals: selectedPayToken?.decimals ?? 0,
          otherPayLabel,
        })
      : { blocked: false, hint: null };

  // CTA uses the same currency as the price line — dollars win; never
  // `Mint · 0 NEAR` when the ask is a small dollar sticker.
  const showCommitPrice = unitDollarLabel
    ? isLazyBuy || isDropBuy || isMarketBuy
    : (isDropBuy && isPaidMint) || (isMarketBuy && isPaidAsk);
  const connectedPrimaryLabel = showCommitPrice
    ? scarceBuyCommitActionLabel({
        verb: primaryActionLabel,
        priceLabel: dollarSticker
          ? formatUsdE6(dollarSticker.usdE6, mintQty)
          : null,
        priceNear: isDropBuy ? totalPriceNear : priceNear,
      })
    : primaryActionLabel;
  const primaryLabelWithPrice = isConnected ? connectedPrimaryLabel : 'Connect';

  const dollarCheckoutBlocked = dollarSticker != null && dollarOracle == null;
  const dollarPricePending =
    Boolean(dollarScope && dollarId) &&
    dollarBuyPricePending({
      lookupSettled: dollarLookupSettled,
      hasSticker: dollarSticker != null,
      hasOracle: dollarOracle != null,
      quoteSettled: dollarQuoteSettled,
    });
  const canSubmit =
    isConnected &&
    !pending &&
    isBuyable &&
    !dollarPricePending &&
    !dollarCheckoutBlocked &&
    !afford.blocked;

  const delistKey = `${listingId ?? ''}|${tokenId ?? ''}|${status}`;
  const confirmDelist = confirmDelistFor === delistKey;

  const clearDelistConfirm = useCallback(() => {
    if (confirmTimerRef.current != null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmDelistFor(null);
  }, []);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current != null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleManageOwnListing = useCallback(async () => {
    if (!canManageOwnListing || !ownManageKind || pending) return;
    if (!confirmDelist) {
      clearDelistConfirm();
      setConfirmDelistFor(delistKey);
      confirmTimerRef.current = window.setTimeout(() => {
        confirmTimerRef.current = null;
        setConfirmDelistFor(null);
      }, 4_000);
      return;
    }
    clearDelistConfirm();
    setPending(true);
    setFieldError(null);
    try {
      const { accountId: signer, wallet } = await getSigningWallet({
        reviewAfterPicker: true,
      });
      const item: ListingActionItem = {
        id: `buy-sheet:${ownManageKind}:${tokenId ?? listingId ?? ''}`,
        kind: ownManageKind,
        title: title,
        sellerId: sellerId ?? signer,
        priceNear: priceNear ?? null,
        bidCount: 0,
        expiresAtNs: null,
        ended: false,
        ...(tokenId ? { tokenId } : {}),
        ...(listingId ? { listingId } : {}),
      };
      const confirmed = await executeListingAction({
        item,
        accountId: signer,
        wallet,
        trackTransaction,
      });
      if (!confirmed) return;
      forgetMarketListing({ tokenId, listingId });
      refreshOwnedHoldings(signer);
      onSuccess?.({
        ...(listingId ? { listingId } : {}),
        ...(tokenId ? { tokenId } : {}),
      });
    } catch (cause) {
      if (cause instanceof WalletConnectedReviewError) {
        const notice = walletMismatchInfoMessage(
          cause.accountId,
          ownManageKind === 'delist' ? 'Delist' : 'Cancel listing'
        );
        setSessionHint(`${notice.title}. ${notice.msg}`);
        return;
      }
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          ownManageKind === 'delist'
            ? txToastError.delistScarceListingFailed
            : txToastError.cancelScarceListingFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    canManageOwnListing,
    clearDelistConfirm,
    confirmDelist,
    delistKey,
    getSigningWallet,
    listingId,
    onSuccess,
    ownManageKind,
    pending,
    priceNear,
    sellerId,
    setTxResult,
    title,
    tokenId,
    trackTransaction,
  ]);

  const footerState = useMemo((): CommerceSheetFooterState | null => {
    if (canManageOwnListing) {
      const isDelist = ownManageKind === 'delist';
      return {
        visible: true,
        primaryLabel: confirmDelist
          ? isDelist
            ? 'Delist?'
            : 'Cancel?'
          : isDelist
            ? 'Delist'
            : 'Cancel listing',
        primaryPendingLabel: isDelist ? 'Delisting…' : 'Canceling…',
        canSubmit: !pending,
        pending,
        disabled: pending,
        primaryType: 'button',
        primaryVariant: confirmDelist ? 'danger' : 'primary',
        onPrimaryClick: () => {
          void handleManageOwnListing();
        },
        onPrimaryBlur: confirmDelist ? clearDelistConfirm : undefined,
      };
    }
    if (isOwnListing) return null;
    const offerCta = viewerOfferCta(offerReady, Boolean(openOfferNear));
    const showOfferCta = Boolean(isMarketBuy && onMakeOffer && isConnected);
    return {
      visible: true,
      primaryLabel: primaryLabelWithPrice,
      primaryPendingLabel: isPrimaryMint ? 'Minting…' : 'Buying…',
      canSubmit: isConnected ? canSubmit : true,
      pending,
      disabled: pending || (isConnected && !canSubmit),
      primaryLoading: Boolean(dollarPricePending && isConnected),
      leadingKey: showMintQty ? `qty:${mintQty}:${maxQuantity}` : undefined,
      leading: showMintQty ? (
        <CollectionQtyStepper
          value={mintQty}
          min={1}
          max={maxQuantity}
          disabled={pending}
          aria-label="Quantity"
          decreaseLabel="Decrease quantity"
          increaseLabel="Increase quantity"
          onChange={setQuantity}
        />
      ) : null,
      secondaryLoading: showOfferCta && !offerCta,
      secondary:
        showOfferCta && offerCta
          ? {
              label: viewerOfferCtaLabel(offerCta, 'buy'),
              disabled: pending,
              onClick: () => onMakeOffer?.({ amountNear: openOfferNear }),
            }
          : null,
    };
  }, [
    canManageOwnListing,
    canSubmit,
    dollarPricePending,
    clearDelistConfirm,
    confirmDelist,
    handleManageOwnListing,
    openOfferNear,
    offerReady,
    isConnected,
    isOwnListing,
    isPrimaryMint,
    isMarketBuy,
    maxQuantity,
    mintQty,
    onMakeOffer,
    ownManageKind,
    pending,
    primaryLabelWithPrice,
    showMintQty,
  ]);

  useSyncCommerceSheetFooter(footerState, onFooterStateChange);

  const listingFacts: ScarceListingFacts = {
    title,
    kind: isPrimaryMint ? 'mint' : 'resale',
    askNear: dollarSticker ? null : (priceNear ?? null),
    askLabel: knownDollarLabel,
    mintPriceNear:
      isPrimaryMint && dollarSticker
        ? null
        : isPrimaryMint
          ? (priceNear ?? null)
          : mintPriceNear,
    mintedAtMs,
    listedAtMs: listing?.listedAtMs ?? null,
    copies: copies ?? null,
    remaining: remaining ?? null,
    mediumKind,
    authorId: artistId ?? null,
    sellerId: sellerId ?? null,
    sourcePostPath: resolvedSourcePostPath,
    postHref: listing?.postHref ?? null,
    collectionId: collectionId ?? null,
    tokenId: tokenId ?? null,
    listingId: listingId ?? null,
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
    description:
      resolveScarceBodyText({
        title,
        description: resolvedDescription ?? hydratedEvent?.description,
        post,
      }) ??
      resolvedDescription ??
      hydratedEvent?.description ??
      null,
  };

  function markListingGone() {
    if (isDropBuy && collectionId) {
      forgetDrop(collectionId);
      if (post) {
        setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
          status: 'sold',
          collectionId,
          ...(priceNear ? { priceNear } : {}),
          events: [],
        });
      }
    } else {
      forgetMarketListing({ tokenId, listingId });
      if (post) {
        setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
          status: 'none',
          events: [],
        });
      }
    }
    setTxResult({
      type: 'error',
      msg: isDropBuy ? txToastError.dropClosed : txToastError.scarceJustSold,
    });
    onListingGone?.({
      ...(listingId ? { listingId } : {}),
      ...(tokenId ? { tokenId } : {}),
      ...(collectionId ? { collectionId } : {}),
    });
  }

  function holdNewAsk(price: string, nextRemaining?: number) {
    setQuotedPriceNear(price);
    if (nextRemaining != null) setQuotedRemaining(nextRemaining);
    if (isDropBuy && collectionId) repriceDrop(collectionId, price);
    else repriceMarketListing({ tokenId, listingId, priceNear: price });
    setAskNote(scarceAskNote.priceChanged);
  }

  async function readAskBeforeWallet(): Promise<
    { proceed: true; yocto: string | null } | { proceed: false }
  > {
    if (dollarPricePending) return { proceed: false };
    type Read =
      | { kind: 'drop'; verdict: ReturnType<typeof judgeDropAsk> }
      | { kind: 'near'; verdict: ReturnType<typeof judgeNearAsk> }
      | { kind: 'skip' }
      | { kind: 'failed' };
    let read: Read = { kind: 'skip' };
    try {
      if (isDropBuy && collectionId) {
        const row =
          await createReadOnlyOnSocialClient().query.scarces.collectionCurrent(
            collectionId
          );
        read = {
          kind: 'drop',
          verdict: judgeDropAsk({
            shownPriceNear: priceNear,
            row: row
              ? {
                  price: row.price,
                  remaining: row.remaining,
                  paused: row.paused,
                  cancelled: row.cancelled,
                  banned: row.banned,
                }
              : null,
          }),
        };
      } else if (isMarketBuy && tokenId) {
        const quoted = await readFixedSalePriceYocto(tokenId);
        read = {
          kind: 'near',
          verdict: judgeNearAsk({
            shownPriceNear: priceNear,
            quotedYocto: quoted,
          }),
        };
      } else if (isLazyBuy && listingId) {
        const quoted = await fetchLazyListingPriceYocto(listingId);
        read = {
          kind: 'near',
          verdict: judgeNearAsk({
            shownPriceNear: priceNear,
            quotedYocto: quoted,
          }),
        };
      }
    } catch {
      read = { kind: 'failed' };
    }

    const ask = settleBuyAsk(read);
    if (ask.status === 'gone') {
      markListingGone();
      return { proceed: false };
    }

    if (dollarSticker && dollarScope && dollarId) {
      try {
        const fresh = await fetchDollarSticker(dollarScope, dollarId);
        if (!fresh || fresh.usdE6 !== dollarSticker.usdE6) {
          dollarLookup.replace(
            fresh
              ? { sticker: fresh, oracle: dollarOracle, failed: false }
              : { sticker: null, oracle: null, failed: false }
          );
          if (ask.status === 'price') {
            holdNewAsk(ask.priceNear, ask.remaining);
            return { proceed: false };
          }
          if (!fresh && ask.status === 'open') {
            setQuotedPriceNear(yoctoToNear(ask.yocto));
            if (ask.remaining != null) setQuotedRemaining(ask.remaining);
          }
          setAskNote(scarceAskNote.priceChanged);
          return { proceed: false };
        }
        if (
          ask.status === 'open' &&
          ask.remaining != null &&
          ask.remaining < mintQty
        ) {
          setQuotedRemaining(ask.remaining);
          setAskNote(scarceAskNote.fewerLeft(ask.remaining));
          return { proceed: false };
        }
        if (ask.status === 'open' && ask.remaining != null) {
          setQuotedRemaining(ask.remaining);
        }
        return { proceed: true, yocto: null };
      } catch {
        // Sticker lookup failed — buy with the price already on screen.
      }
    }

    if (ask.status === 'failed' || ask.status === 'skip') {
      return { proceed: true, yocto: null };
    }
    if (ask.status === 'price') {
      holdNewAsk(ask.priceNear, ask.remaining);
      return { proceed: false };
    }
    if (ask.remaining != null && ask.remaining < mintQty) {
      setQuotedRemaining(ask.remaining);
      setAskNote(scarceAskNote.fewerLeft(ask.remaining));
      return { proceed: false };
    }
    if (ask.remaining != null) setQuotedRemaining(ask.remaining);
    return { proceed: true, yocto: ask.yocto };
  }

  async function handleSubmit() {
    setFieldError(null);
    setSessionHint(null);

    if (isOwnListing) {
      setFieldError('You can’t buy your own listing.');
      return;
    }

    if (!isLazyBuy && !isDropBuy && !isMarketBuy) {
      setFieldError(
        status === 'lazy_listing' || status === 'listed' || status === 'drop'
          ? 'Listing isn’t ready yet. Try again in a moment.'
          : 'This scarce isn’t for sale.'
      );
      return;
    }

    if (dollarPricePending) return;

    if (dollarSticker && !dollarOracle) {
      setFieldError('Dollar checkout isn’t available right now.');
      return;
    }

    if (afford.blocked) return;

    setPending(true);
    try {
      const ask = await readAskBeforeWallet();
      if (!ask.proceed) return;
      // Wallet only — paid scarces must not bootstrap the core social session.
      const { accountId, wallet } = await getSigningWallet({
        reviewAfterPicker: true,
      });
      const client = createAppScarcesWalletClient(accountId, wallet);
      const fallbackDeposit =
        ask.yocto ?? (priceNear ? nearToYocto(priceNear) : null);

      const knownCopyLine =
        mintQty === 1 && !isDropBuy && tokenId?.trim()
          ? heldCopySuccessLine(
              tokenId,
              mediumKind,
              isPrimaryMint ? 'minted' : 'collected'
            )
          : null;

      if (dollarSticker && dollarOracle && dollarScope && dollarId) {
        const confirmed = await purchaseDollarScarce({
          wallet,
          accountId,
          scope: dollarScope,
          id: dollarId,
          quantity: isMarketBuy ? 1 : mintQty,
          sticker: dollarSticker,
          oracle: dollarOracle,
          payAssetId,
          confirm: (txHashes, copy) =>
            trackTransaction({
              txHashes,
              submittedMessage: copy.submittedMessage,
              successMessage: knownCopyLine ?? copy.successMessage,
              failureMessage: copy.failureMessage,
            }),
        });
        if (!confirmed) return;
      } else {
        let response;
        if (isLazyBuy) {
          const depositYocto = await resolveLazyListingDepositYocto(
            listingId!,
            fallbackDeposit
          );
          response = await client.scarces.lazy.purchase(listingId!, {
            depositYocto,
          });
        } else if (isDropBuy) {
          // Free drops (priceNear null/"0") omit deposit opts — same as the
          // former collection-page mint path. Paid drops need a deposit × qty.
          const isFree = !fallbackDeposit || fallbackDeposit === '0';
          let depositYocto: string | undefined;
          if (!isFree && fallbackDeposit) {
            try {
              depositYocto = (
                BigInt(fallbackDeposit) * BigInt(mintQty)
              ).toString();
            } catch {
              depositYocto = fallbackDeposit;
            }
          }
          response = await client.scarces.collections.purchaseFrom(
            collectionId!,
            priceNear ?? '0',
            {
              quantity: mintQty,
              ...(depositYocto ? { depositYocto } : {}),
            }
          );
        } else {
          if (!fallbackDeposit || fallbackDeposit === '0') {
            setFieldError('Could not load listing price. Try again.');
            return;
          }
          response = await client.scarces.market.purchase(tokenId!, {
            depositYocto: fallbackDeposit,
          });
        }

        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: isPrimaryMint
            ? txToastConfirming.mintingCollection
            : txToastConfirming.buyingScarce,
          successMessage:
            knownCopyLine ??
            (isPrimaryMint
              ? txToastSuccess.collectionMinted
              : txToastSuccess.scarcePurchased),
          failureMessage: isPrimaryMint
            ? txToastError.mintCollectionFailed
            : txToastError.buyScarceFailed,
        });
        if (!confirmed) return;
      }

      const syncSupplyAfterMint = async () => {
        if (isDropBuy && collectionId) {
          const reader = createReadOnlyOnSocialClient();
          const confirmedSupply = await pollDropRemaining({
            beforeRemaining: remaining,
            quantity: mintQty,
            readShell: () =>
              reader.query.scarces.collectionCurrent(collectionId),
          });
          const nextRemaining = confirmedSupply.remaining;
          const closed = mintSupplyClosed(confirmedSupply);
          if (closed) forgetDrop(collectionId);
          if (post) {
            const key = postScarceKey(post.accountId, post.postId);
            const shell = confirmedSupply.shell;
            if (!closed && nextRemaining != null) {
              setScarceEmbedOverride(key, {
                status: 'drop',
                collectionId,
                ...(priceNear ? { priceNear } : {}),
                ...(shell?.totalSupply != null
                  ? { copies: shell.totalSupply }
                  : copies != null
                    ? { copies }
                    : {}),
                remaining: nextRemaining,
                events: [],
              });
            } else {
              setScarceEmbedOverride(key, {
                status: 'sold',
                collectionId,
                ...(priceNear ? { priceNear } : {}),
                events: [],
              });
            }
          }
        } else if (isLazyBuy && listingId && post) {
          const face = await pollLazyListing({
            beforeRemaining: remaining,
            quantity: 1,
            readListing: () =>
              findLiveListingForPost(
                post.accountId,
                post.accountId,
                post.postId
              ),
          });
          const key = postScarceKey(post.accountId, post.postId);
          const stillListed =
            face.remaining != null
              ? face.remaining > 0
              : Boolean(face.listingId);
          if (stillListed) {
            setScarceEmbedOverride(key, {
              status: 'lazy_listing',
              listingId: face.listingId ?? listingId,
              ...(priceNear || face.priceNear
                ? { priceNear: face.priceNear || priceNear }
                : {}),
              ...(face.copies != null ? { copies: face.copies } : {}),
              ...(face.remaining != null ? { remaining: face.remaining } : {}),
              events: [],
            });
          } else {
            forgetMarketListing({ tokenId, listingId });
            setScarceEmbedOverride(key, {
              status: 'sold',
              ...(listingId ? { listingId } : {}),
              ...(tokenId ? { tokenId } : {}),
              ...(priceNear ? { priceNear } : {}),
              events: [],
            });
          }
        } else if (isLazyBuy && listingId) {
          const quoted = await fetchLazyListingPriceYocto(listingId).catch(
            () => undefined
          );
          if (quoted === null) forgetMarketListing({ tokenId, listingId });
        }
      };

      if (isMarketBuy) {
        forgetMarketListing({ tokenId, listingId });
        if (post) {
          setScarceEmbedOverride(postScarceKey(post.accountId, post.postId), {
            status: 'sold',
            ...(listingId ? { listingId } : {}),
            ...(tokenId ? { tokenId } : {}),
            ...(priceNear ? { priceNear } : {}),
            events: [],
          });
        }
      }

      // Supply catches up after the drawer closes; the confirmed purchase does not wait on the index.
      void syncSupplyAfterMint().catch(() => undefined);
      refreshOwnedHoldings(accountId, {
        arrivedTokenIds: tokenId ? [tokenId] : undefined,
      });
      onSuccess?.({ listingId, tokenId });
    } catch (cause) {
      if (cause instanceof WalletConnectedReviewError) {
        const notice = walletMismatchInfoMessage(
          cause.accountId,
          connectedPrimaryLabel
        );
        setSessionHint(`${notice.title}. ${notice.msg}`);
        return;
      }
      if (isWalletUserCancellation(cause)) return;
      if (cause instanceof LazyListingNotFoundError) {
        markListingGone();
        return;
      }
      setTxResult({
        type: 'error',
        msg: isPrimaryMint
          ? txToastError.mintCollectionFailed
          : txToastError.buyScarceFailed,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form
        id={formId}
        className="profile-support-form scarce-buy-form"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        {/* Same cover plane as Market — post preview is list/compose only. */}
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
                  creatorId: artistId ?? sellerId,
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
            creatorDisplayName={artistProfileName ?? authorName}
            creatorAvatarUrl={artistAvatarUrl}
            mediaUrl={resolvedMediaUrl}
            disableLiveSvg
            cardBg={embed?.cardBg ?? listing?.cardBg}
          />
        ) : null}

        <ScarceCommerceSummary
          title={title}
          mark={copyMark}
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
              onReadMore={() => setFactsOpen(true)}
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
                    displayNameValue={artistProfileName}
                    avatarUrl={artistAvatarUrl}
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
                {unitAskLabel ? (
                  <p className="scarce-buy-price">{unitAskLabel}</p>
                ) : null}
                <ScarceBuyFactsMeta
                  parts={scarceBuyDealParts({
                    isPrimaryMint,
                    copies,
                    remaining,
                    unit: supplyUnit,
                    listedLabel:
                      !isPrimaryMint && listing?.listedAtMs
                        ? `Listed ${formatMarketRelativePhrase(listing.listedAtMs)}`
                        : null,
                  })}
                  onOpenFacts={() => setFactsOpen(true)}
                />
              </div>
              {askNote ? (
                <p className="scarce-buy-ask-note" role="status">
                  {askNote}
                </p>
              ) : null}
              {dollarSticker ? (
                <p className="profile-support-hint">
                  {!dollarOracle
                    ? 'Dollar checkout isn’t available right now.'
                    : (dollarNearLabel ??
                      'You pay in NEAR at the current dollar price.')}
                </p>
              ) : knownDollarNearLabel ? (
                <p className="profile-support-hint">{knownDollarNearLabel}</p>
              ) : null}
              {afford.hint ? (
                <p className="profile-support-hint">{afford.hint}</p>
              ) : null}
              {openOfferNear ? (
                <p className="profile-support-hint">
                  Your offer · {formatScarceBuyPrice(openOfferNear)}
                </p>
              ) : null}
              {dollarSticker &&
              dollarOracle &&
              ACTIVE_NEAR_NETWORK === 'mainnet' &&
              payTokens.length > 0 ? (
                <label className="profile-support-hint">
                  Pay with
                  <select
                    value={payAssetId}
                    disabled={pending}
                    aria-label="Pay with"
                    onChange={(event) => setPayAssetId(event.target.value)}
                  >
                    <option value="near">NEAR</option>
                    {payTokens.map((token) => (
                      <option key={token.assetId} value={token.assetId}>
                        {token.symbol}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </>
          }
        />

        {status !== 'lazy_listing' ? <ScarceTraits tokenId={tokenId} /> : null}

        {sessionHint ? (
          <p className="profile-support-hint" role="status">
            {sessionHint}
          </p>
        ) : null}
        {fieldError ? (
          <p className="profile-support-error" role="alert">
            {fieldError}
          </p>
        ) : isOwnListing || isBuyable || !isConnected ? null : (
          <p className="profile-support-hint">
            {status === 'lazy_listing' || status === 'listed'
              ? 'Listing isn’t ready yet. Try again in a moment.'
              : 'This scarce isn’t for sale.'}
          </p>
        )}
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
