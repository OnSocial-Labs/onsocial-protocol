'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AmountField, AmountFieldMetaRow } from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { heldEditionDrawerLine } from '@/features/collectibles/held-editions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  collectionIdFromTokenId,
  fetchScarceListingMeta,
  type OwnedScarceItem,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from '@/features/scarces/commerce-sheet-footer';
import { useScarceCollectionHydrate } from '@/features/scarces/use-scarce-commerce-hydrate';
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
import { ScarceProvenanceCopy } from '@/features/scarces/scarce-provenance-copy';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { useMobileFieldFocusScroll } from '@/hooks/use-mobile-field-focus-scroll';
import { finalizeAmountInput, normalizeAmountInput } from '@/lib/amount-input';
import { prefersReducedMotion } from '@/lib/app-smooth-scroll';
import { nearToYocto } from '@/lib/app-near-rpc';
import { postHrefFromSourcePath } from '@/lib/scarce-creator-earnings';
import { scarcePriceChangeSeed } from '@/features/scarces/scarce-price';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

function sourcePostAuthor(path: string | undefined): string | null {
  if (!path?.trim()) return null;
  const match = path.trim().match(/^(.+)\/post\/(.+)$/);
  return match?.[1]?.trim() || null;
}

const NEAR_INPUT_DECIMALS = 5;
const USD_INPUT_DECIMALS = 2;
const MIN_PRICE_NEAR = '0.01';
const PRESETS = ['0.1', '1', '5', '10'] as const;
const USD_PRESETS = ['1', '5', '10', '50'] as const;
const INCREMENT_PRESETS = ['0.01', '0.1', '0.5'] as const;

const NS_PER_HOUR = 3_600_000_000_000;
const DURATION_PRESETS = [
  { label: '1h', ns: NS_PER_HOUR },
  { label: '24h', ns: 24 * NS_PER_HOUR },
  { label: '3d', ns: 72 * NS_PER_HOUR },
  { label: '7d', ns: 168 * NS_PER_HOUR },
] as const;

type SellMode = 'fixed' | 'auction';

export interface ScarceSellSuccessDetail {
  tokenId: string;
  priceNear: string;
  priceUsd?: string;
  mode: SellMode;
}

interface ScarceSellFormProps {
  item: OwnedScarceItem;
  formId: string;
  /** Listing seller — usually the connected owner. */
  sellerAccountId?: string | null;
  onSuccess?: (detail: ScarceSellSuccessDetail) => void;
  onFooterStateChange?: (state: CommerceSheetFooterState | null) => void;
}

/** Secondary resale — fixed price or auction for an owned scarce. */
export function ScarceSellForm({
  item,
  formId,
  sellerAccountId = null,
  onSuccess,
  onFooterStateChange,
}: ScarceSellFormProps) {
  const {
    accountId: viewerAccountId,
    isConnected,
    getSigningWallet,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const onAmountFocus = useMobileFieldFocusScroll<HTMLInputElement>();
  const [mode, setMode] = useState<SellMode>('fixed');
  const listSeed = scarcePriceChangeSeed({
    listedPriceNear: item.listedPriceNear,
    listedUsdE6: item.listedUsdE6,
  });
  const [quoteUnit, setQuoteUnit] = useState<'near' | 'usd'>(listSeed.unit);
  const [amountInput, setAmountInput] = useState(listSeed.amount.trim() || '1');
  const [incrementInput, setIncrementInput] = useState('0.1');
  const [buyNowInput, setBuyNowInput] = useState('');
  const [durationNs, setDurationNs] = useState<number>(24 * NS_PER_HOUR);
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const amountFieldRef = useRef<HTMLInputElement | null>(null);
  const incrementFieldRef = useRef<HTMLInputElement | null>(null);
  const buyNowFieldRef = useRef<HTMLInputElement | null>(null);
  const authorFromPost = sourcePostAuthor(item.sourcePostPath);
  const sellerId =
    sellerAccountId?.trim() ||
    item.ownerId?.trim() ||
    viewerAccountId?.trim() ||
    null;
  const sourcePostHref =
    item.postHref?.trim() ||
    postHrefFromSourcePath(item.sourcePostPath) ||
    null;
  const [hydratedPlayable, setHydratedPlayable] =
    useState<ScarcePlayableMedia | null>(null);
  const [hydratedPlayables, setHydratedPlayables] = useState<
    ScarcePlayableMedia[] | null
  >(null);

  const collectionId =
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId);
  const playbackSessionId = scarcePlaybackSessionId({
    collectionId,
    tokenId: item.tokenId,
  });

  const {
    artistId: hydratedArtistId,
    artistSettled: artistHydrateSettled,
    event: hydratedEvent,
  } = useScarceCollectionHydrate(collectionId, !authorFromPost);

  const parties = resolveScarcePartyIds({
    sellerId,
    knownArtistId: authorFromPost,
    hydratedArtistId,
    artistReady: Boolean(authorFromPost) || artistHydrateSettled,
  });
  const authorId = parties.artistId;
  const showDistinctSeller = parties.showDistinctSeller;

  useEffect(() => {
    if (item.playable && item.playables?.length) return;
    const tokenId = item.tokenId?.trim();
    if (!tokenId) return;
    let cancelled = false;
    void (async () => {
      const meta = await fetchScarceListingMeta({ tokenId });
      if (cancelled || !meta) return;
      if (!item.playable && meta.playable) {
        setHydratedPlayable(meta.playable);
      }
      if (!item.playables?.length && meta.playables?.length) {
        setHydratedPlayables(meta.playables);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item.playable, item.playables, item.tokenId]);

  const priceUnit = mode === 'auction' ? 'near' : quoteUnit;
  const amountDecimals =
    priceUnit === 'usd' ? USD_INPUT_DECIMALS : NEAR_INPUT_DECIMALS;
  const amountPresets = priceUnit === 'usd' ? USD_PRESETS : PRESETS;

  const clearMarksOnEdit = useCallback(() => {
    setAttempted(false);
    setFieldError(null);
  }, []);

  const applyAmountInput = useCallback(
    (raw: string) => {
      setAmountInput(normalizeAmountInput(raw, amountDecimals));
      clearMarksOnEdit();
    },
    [amountDecimals, clearMarksOnEdit]
  );

  const applyIncrementInput = useCallback(
    (raw: string) => {
      setIncrementInput(normalizeAmountInput(raw, NEAR_INPUT_DECIMALS));
      clearMarksOnEdit();
    },
    [clearMarksOnEdit]
  );

  const applyBuyNowInput = useCallback(
    (raw: string) => {
      setBuyNowInput(normalizeAmountInput(raw, NEAR_INPUT_DECIMALS));
      clearMarksOnEdit();
    },
    [clearMarksOnEdit]
  );

  const normalizedAmount = finalizeAmountInput(amountInput, amountDecimals);
  const normalizedIncrement = finalizeAmountInput(
    incrementInput,
    NEAR_INPUT_DECIMALS
  );
  const normalizedBuyNow = finalizeAmountInput(
    buyNowInput,
    NEAR_INPUT_DECIMALS
  );

  let amountError: string | null = null;
  if (normalizedAmount && priceUnit === 'usd') {
    const usd = Number(normalizedAmount);
    if (!Number.isFinite(usd) || usd <= 0) {
      amountError = 'Enter a dollar price.';
    }
  } else if (normalizedAmount && priceUnit === 'near') {
    try {
      const yocto = BigInt(nearToYocto(normalizedAmount));
      const minYocto = BigInt(nearToYocto(MIN_PRICE_NEAR));
      if (yocto < minYocto) {
        amountError = `Minimum ${MIN_PRICE_NEAR} NEAR.`;
      }
    } catch {
      amountError = 'Invalid amount.';
    }
  }

  let incrementError: string | null = null;
  if (mode === 'auction' && normalizedIncrement) {
    try {
      if (BigInt(nearToYocto(normalizedIncrement)) <= 0n) {
        incrementError = 'Increment must be greater than zero.';
      }
    } catch {
      incrementError = 'Invalid increment.';
    }
  }

  let buyNowError: string | null = null;
  if (mode === 'auction' && normalizedBuyNow && normalizedAmount) {
    try {
      if (
        BigInt(nearToYocto(normalizedBuyNow)) <=
        BigInt(nearToYocto(normalizedAmount))
      ) {
        buyNowError = 'Buy now must be above reserve.';
      }
    } catch {
      buyNowError = 'Invalid buy now price.';
    }
  }

  const canSubmit =
    isConnected &&
    !pending &&
    Boolean(normalizedAmount) &&
    !amountError &&
    (mode === 'fixed' ||
      (Boolean(normalizedIncrement) &&
        !incrementError &&
        !buyNowError &&
        durationNs > 0));

  const footerState = useMemo((): CommerceSheetFooterState => {
    return {
      visible: true,
      primaryLabel: mode === 'auction' ? 'Start auction' : 'List for sale',
      primaryPendingLabel: 'Listing…',
      canSubmit,
      pending,
      disabled: pending,
    };
  }, [canSubmit, mode, pending]);

  useSyncCommerceSheetFooter(footerState, onFooterStateChange);

  useEffect(() => {
    if (!attempted) return;
    if (!(amountError || incrementError || buyNowError || fieldError)) return;
    const alert = document
      .getElementById(formId)
      ?.querySelector('.app-error-text');
    alert?.scrollIntoView({
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [
    amountError,
    attempted,
    buyNowError,
    fieldError,
    formId,
    incrementError,
  ]);

  async function handleSubmit() {
    setAttempted(true);
    setFieldError(null);
    if (!isConnected) return;

    const priceNear = finalizeAmountInput(amountInput, amountDecimals);
    if (!priceNear) {
      setFieldError('Required');
      amountFieldRef.current?.focus();
      return;
    }
    if (amountError || incrementError || buyNowError) {
      if (amountError) amountFieldRef.current?.focus();
      else if (incrementError) incrementFieldRef.current?.focus();
      else buyNowFieldRef.current?.focus();
      return;
    }
    if (mode === 'auction' && !normalizedIncrement) {
      setFieldError('Required');
      incrementFieldRef.current?.focus();
      return;
    }
    const listingInDollars = mode === 'fixed' && priceUnit === 'usd';
    if (!listingInDollars) {
      try {
        const yocto = BigInt(nearToYocto(priceNear));
        if (yocto < BigInt(nearToYocto(MIN_PRICE_NEAR))) {
          setFieldError(`Minimum ${MIN_PRICE_NEAR} NEAR.`);
          return;
        }
      } catch {
        setFieldError('Invalid amount.');
        return;
      }
    }

    setPending(true);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);

      if (mode === 'auction') {
        const minBidIncrementNear = finalizeAmountInput(
          incrementInput,
          NEAR_INPUT_DECIMALS
        );
        if (!minBidIncrementNear) return;
        const buyNowPriceNear = finalizeAmountInput(
          buyNowInput,
          NEAR_INPUT_DECIMALS
        );
        const response = await client.scarces.auctions.start({
          tokenId: item.tokenId,
          reservePriceNear: priceNear,
          minBidIncrementNear,
          auctionDurationNs: durationNs,
          antiSnipeExtensionNs: 5 * 60 * 1_000_000_000, // 5 minutes
          ...(buyNowPriceNear ? { buyNowPriceNear } : {}),
        });
        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: txToastConfirming.sellingScarce,
          successMessage: txToastSuccess.scarceAuctionListed,
          failureMessage: txToastError.listScarceAuctionFailed,
        });
        if (!confirmed) return;
        onSuccess?.({ tokenId: item.tokenId, priceNear, mode: 'auction' });
        return;
      }

      const response = await client.scarces.market.sell(
        listingInDollars
          ? { tokenId: item.tokenId, priceUsd: priceNear }
          : { tokenId: item.tokenId, priceNear }
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.sellingScarce,
        successMessage: txToastSuccess.scarceSoldListed,
        failureMessage: txToastError.sellScarceFailed,
      });
      if (!confirmed) return;
      onSuccess?.({
        tokenId: item.tokenId,
        priceNear: listingInDollars ? '0' : priceNear,
        ...(listingInDollars ? { priceUsd: priceNear } : {}),
        mode: 'fixed',
      });
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : mode === 'auction'
              ? txToastError.listScarceAuctionFailed
              : txToastError.sellScarceFailed,
      });
    } finally {
      setPending(false);
    }
  }

  const title = item.title?.trim() || 'Scarce';
  const mediaUrl = item.mediaUrl?.trim() || null;
  const resolvedPlayable = item.playable ?? hydratedPlayable;
  const resolvedPlayables = item.playables ?? hydratedPlayables ?? undefined;

  return (
    <form
      id={formId}
      className="profile-support-form"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      {/* Same cover plane as Buy — persist keeps album playback continuous. */}
      {resolvedPlayable ? (
        <ScarceClipPlayer
          key={resolvedPlayable.url}
          clip={resolvedPlayable}
          {...(resolvedPlayables?.length ? { tracks: resolvedPlayables } : {})}
          poster={mediaUrl}
          commerce
          postcard={collectionCoverPostcard(item.mediumKind)}
          {...(playbackSessionId
            ? {
                persist: {
                  collectionId: playbackSessionId,
                  title,
                },
                creatorId: authorId,
              }
            : {})}
        />
      ) : mediaUrl ? (
        <ScarceBuyCover
          src={mediaUrl}
          label={title}
          postcard={collectionCoverPostcard(item.mediumKind)}
        />
      ) : null}

      <ScarceCommerceSummary
        title={title}
        mark={heldEditionDrawerLine(item.tokenId, item.mediumKind)}
        story={
          <ScarceProvenanceCopy
            title={title}
            description={item.description}
            postHref={sourcePostHref}
            sourcePostPath={item.sourcePostPath}
            event={
              hydratedEvent
                ? {
                    eventStartsAtMs: hydratedEvent.eventStartsAtMs,
                    eventEndsAtMs: hydratedEvent.eventEndsAtMs,
                    eventStartsAtPreviousMs:
                      hydratedEvent.eventStartsAtPreviousMs,
                    eventEndsAtPreviousMs: hydratedEvent.eventEndsAtPreviousMs,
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
          authorId ||
          (showDistinctSeller && sellerId) ? (
            <>
              {parties.artistPending ? (
                <ScarcePartyLine pending />
              ) : authorId ? (
                <ScarcePartyLine
                  label={scarceMakerPartyLabel(showDistinctSeller)}
                  accountId={authorId}
                />
              ) : null}
              {showDistinctSeller && sellerId ? (
                <ScarcePartyLine label="Seller" accountId={sellerId} />
              ) : null}
            </>
          ) : null
        }
      />

      <div
        className="app-storage-presets"
        role="group"
        aria-label="Listing type"
      >
        <button
          type="button"
          className={`os-surface-chip${mode === 'fixed' ? ' is-selected' : ''}`}
          disabled={pending}
          onClick={() => setMode('fixed')}
        >
          Fixed
        </button>
        <button
          type="button"
          className={`os-surface-chip${mode === 'auction' ? ' is-selected' : ''}`}
          disabled={pending}
          onClick={() => setMode('auction')}
        >
          Auction
        </button>
      </div>

      {mode === 'auction' ? (
        <p className="scarce-mood-picker-label">Reserve</p>
      ) : (
        <div
          className="app-storage-presets"
          role="group"
          aria-label="Price unit"
        >
          <button
            type="button"
            className={`os-surface-chip${priceUnit === 'near' ? ' is-selected' : ''}`}
            disabled={pending}
            onClick={() => setQuoteUnit('near')}
          >
            NEAR
          </button>
          <button
            type="button"
            className={`os-surface-chip${priceUnit === 'usd' ? ' is-selected' : ''}`}
            disabled={pending}
            onClick={() => setQuoteUnit('usd')}
          >
            USD
          </button>
        </div>
      )}
      <AmountField
        inputRef={amountFieldRef}
        value={amountInput}
        onValueChange={applyAmountInput}
        maxDecimals={amountDecimals}
        onFocus={onAmountFocus}
        aria-label={
          mode === 'auction'
            ? 'Reserve in NEAR'
            : priceUnit === 'usd'
              ? 'Price in dollars'
              : 'Price in NEAR'
        }
        invalid={attempted && (Boolean(amountError) || !normalizedAmount)}
        unit={priceUnit === 'usd' ? 'USD' : 'NEAR'}
        disabled={pending}
      />

      <AmountFieldMetaRow
        presets={amountPresets}
        selectedValue={normalizedAmount}
        onSelectPreset={applyAmountInput}
        presetsAriaLabel={
          mode === 'auction' ? 'Quick reserves' : 'Quick prices'
        }
        disabled={pending}
      />

      {mode === 'auction' ? (
        <>
          <p className="scarce-mood-picker-label">Min bid step</p>
          <AmountField
            inputRef={incrementFieldRef}
            value={incrementInput}
            onValueChange={applyIncrementInput}
            maxDecimals={NEAR_INPUT_DECIMALS}
            onFocus={onAmountFocus}
            aria-label="Minimum bid increment in NEAR"
            unit="NEAR"
            invalid={
              attempted && (Boolean(incrementError) || !normalizedIncrement)
            }
            disabled={pending}
          />
          <div
            className="app-storage-presets"
            role="group"
            aria-label="Quick increments"
          >
            {INCREMENT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`os-surface-chip${
                  normalizedIncrement === preset ? ' is-selected' : ''
                }`}
                disabled={pending}
                onClick={() => applyIncrementInput(preset)}
              >
                {preset}
              </button>
            ))}
          </div>

          <p className="scarce-mood-picker-label">Duration after first bid</p>
          <div
            className="app-storage-presets"
            role="group"
            aria-label="Auction duration"
          >
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className={`os-surface-chip${
                  durationNs === preset.ns ? ' is-selected' : ''
                }`}
                disabled={pending}
                onClick={() => setDurationNs(preset.ns)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <p className="scarce-mood-picker-label">Buy now (optional)</p>
          <AmountField
            inputRef={buyNowFieldRef}
            value={buyNowInput}
            onValueChange={applyBuyNowInput}
            maxDecimals={NEAR_INPUT_DECIMALS}
            onFocus={onAmountFocus}
            aria-label="Buy now price in NEAR"
            unit="NEAR"
            invalid={attempted && Boolean(buyNowError)}
            disabled={pending}
          />
        </>
      ) : null}

      {attempted &&
      (amountError || incrementError || buyNowError || fieldError) ? (
        <p className="app-error-text" role="alert">
          {fieldError ?? amountError ?? incrementError ?? buyNowError}
        </p>
      ) : null}
    </form>
  );
}
