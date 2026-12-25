'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Divider,
  OsHugSheet,
  OsIconAction,
  OsSheetAction,
  OsSheetActions,
  OsActionDrawerConfirm,
  SheetCloseButton,
  ShopFillIcon,
  replaceSheet,
  TimeFillIcon,
  osIconActionGlyphClassName,
  useScrollLock,
} from '@onsocial/ui';
import { ActionDrawer } from '@/components/ui/action-drawer';
import { CollectiblesHoldingRowMenu } from '@/features/collectibles/collectibles-holding-row-menu';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { ScarceTransferSheet } from '@/features/scarces/scarce-transfer-sheet';
import { useScarceTransferCopies } from '@/features/scarces/use-scarce-transfer-copies';
import { ProfileSocialListSkeleton } from '@/components/panels/profile-social-list-row';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import { useAppWalletActions } from '@/contexts/app-wallet-context';
import {
  collectionIdFromTokenId,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import {
  executeListingAction,
  fetchListingActions,
  listingActionHasOffers,
  listingActionNeedsConfirm,
  listingActionOpensBidSheet,
  listingActionOpensBuySheet,
  listingActionPendingLabel,
  listingActionPrimaryLabel,
  listingActionRowMeta,
  listingActionSectionTitle,
  listingActionTimeLabel,
  type ListingActionItem,
  type ListingActionKind,
} from '@/features/scarces/listing-actions';
import {
  ScarceBidSheet,
  type ScarceBidListing,
} from '@/features/scarces/scarce-bid-sheet';
import {
  ScarceBuySheet,
  type ScarceBuyListing,
} from '@/features/scarces/scarce-buy-sheet';
import { ScarceOffersSheet } from '@/features/scarces/scarce-offers-sheet';
import { APP_MARKET_PATH } from '@/lib/app-routes';
import { supportSheetPanelStyle } from '@/lib/moods/resolve';
import { postHrefFromSourcePath } from '@/lib/scarce-creator-earnings';
import { fallbackLabel } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  refreshOwnedHoldings,
  sentTransferTokenIds,
} from '@/lib/owned-holdings-refresh';
import { txToastError } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

/** Skip refetch when face/cache seed is newer than this. */
const LISTINGS_SEED_FRESH_MS = 30_000;

interface PortfolioListingActionsSheetProps {
  open: boolean;
  accountId: string;
  onOpenChange: (open: boolean) => void;
  /** Face-mark fetch — paint immediately; skip refetch while fresh. */
  initialItems?: ListingActionItem[];
  initialFetchedAt?: number;
  /** Face-mark fetch failed, so the seed may be incomplete. */
  initialFailed?: boolean;
  /** Called after a successful action so the pill can refresh. */
  onActionsChanged?: () => void;
}

function bidListingFromAction(
  item: ListingActionItem
): ScarceBidListing | null {
  if (!item.tokenId || !listingActionOpensBidSheet(item.kind)) return null;
  const postHref = postHrefFromSourcePath(item.sourcePostPath);
  return {
    tokenId: item.tokenId,
    title: item.title,
    mediaUrl: item.mediaUrl,
    sellerId: item.sellerId,
    ...(item.priceNear ? { priceNear: item.priceNear } : {}),
    ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
    ...(postHref ? { postHref } : {}),
    ...(item.listedAtMs != null && item.listedAtMs > 0
      ? { listedAtMs: item.listedAtMs }
      : {}),
  };
}

function buyListingFromAction(
  item: ListingActionItem
): ScarceBuyListing | null {
  if (!listingActionOpensBuySheet(item.kind)) return null;
  const postHref = postHrefFromSourcePath(item.sourcePostPath);
  const collectionId = item.tokenId
    ? collectionIdFromTokenId(item.tokenId)
    : null;

  if (item.kind === 'delist' && item.tokenId) {
    return {
      tokenId: item.tokenId,
      status: 'listed',
      title: item.title,
      mediaUrl: item.mediaUrl,
      creatorId: item.sellerId,
      ...(item.priceNear ? { priceNear: item.priceNear } : {}),
      ...(item.usdE6 ? { usdE6: item.usdE6 } : {}),
      ...(collectionId ? { collectionId } : {}),
      ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
      ...(postHref ? { postHref } : {}),
      ...(item.listedAtMs != null && item.listedAtMs > 0
        ? { listedAtMs: item.listedAtMs }
        : {}),
      alreadyOwnsEdition: true,
    };
  }

  if (item.kind === 'cancel_lazy' && item.listingId) {
    return {
      listingId: item.listingId,
      status: 'lazy_listing',
      title: item.title,
      mediaUrl: item.mediaUrl,
      creatorId: item.sellerId,
      ...(item.priceNear ? { priceNear: item.priceNear } : {}),
      ...(item.usdE6 ? { usdE6: item.usdE6 } : {}),
      ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
      ...(postHref ? { postHref } : {}),
      ...(item.listedAtMs != null && item.listedAtMs > 0
        ? { listedAtMs: item.listedAtMs }
        : {}),
    };
  }

  return null;
}

function ownedScarceFromManage(
  item: ListingActionItem
): OwnedScarceItem | null {
  const tokenId = item.tokenId?.trim();
  if (!tokenId || (item.kind !== 'delist' && item.kind !== 'cancel_auction')) {
    return null;
  }
  const collectionId = collectionIdFromTokenId(tokenId);
  const postHref = postHrefFromSourcePath(item.sourcePostPath);
  return {
    tokenId,
    title: item.title,
    ownerId: item.sellerId,
    listingKind: item.kind === 'cancel_auction' ? 'auction' : 'fixed',
    ...(item.mediaUrl ? { mediaUrl: item.mediaUrl } : {}),
    ...(collectionId ? { collectionId } : {}),
    ...(item.priceNear ? { listedPriceNear: item.priceNear } : {}),
    ...(item.usdE6 ? { listedUsdE6: item.usdE6 } : {}),
    ...(item.bidCount ? { bidCount: item.bidCount } : {}),
    ...(item.expiresAtNs != null ? { expiresAtNs: item.expiresAtNs } : {}),
    ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
    ...(postHref ? { postHref } : {}),
  };
}

function ownedScarceFromAction(
  item: ListingActionItem
): OwnedScarceItem | null {
  const tokenId = item.tokenId?.trim();
  if (!tokenId || !listingActionHasOffers(item)) return null;
  const collectionId = collectionIdFromTokenId(tokenId);
  const postHref = postHrefFromSourcePath(item.sourcePostPath);
  return {
    tokenId,
    title: item.title,
    ownerId: item.sellerId,
    listingKind: item.kind === 'cancel_auction' ? 'auction' : 'fixed',
    ...(item.mediaUrl ? { mediaUrl: item.mediaUrl } : {}),
    ...(collectionId ? { collectionId } : {}),
    ...(item.priceNear ? { listedPriceNear: item.priceNear } : {}),
    ...(item.bidCount ? { bidCount: item.bidCount } : {}),
    ...(item.expiresAtNs != null ? { expiresAtNs: item.expiresAtNs } : {}),
    ...(item.sourcePostPath ? { sourcePostPath: item.sourcePostPath } : {}),
    ...(postHref ? { postHref } : {}),
  };
}

function ActionRow({
  item,
  pending,
  onAction,
  onOpenDetail,
  onOpenOffers,
  onOpenConfirm,
  onTransfer,
  onManaged,
}: {
  item: ListingActionItem;
  pending: boolean;
  onAction: (item: ListingActionItem) => void;
  onOpenDetail: (item: ListingActionItem) => void;
  onOpenOffers: (item: ListingActionItem) => void;
  onOpenConfirm: (item: ListingActionItem) => void;
  onTransfer: (item: OwnedScarceItem) => void;
  onManaged: () => void;
}) {
  const manageItem = ownedScarceFromManage(item);
  const meta = listingActionRowMeta(item);
  const time = listingActionTimeLabel(item);
  const showOffers = listingActionHasOffers(item);
  const opensConfirm = listingActionNeedsConfirm(item.kind);
  const offersLabel = (item.offerCount ?? 0) > 1 ? 'Offers' : 'Offer';
  const offersAriaLabel = item.highestOfferNear?.trim()
    ? (item.offerCount ?? 0) > 1
      ? `Offers, top ${item.highestOfferNear} NEAR`
      : `Offer ${item.highestOfferNear} NEAR`
    : offersLabel;
  const seller =
    item.kind === 'collect_win' ? `@${fallbackLabel(item.sellerId)}` : null;
  const opensDetail =
    (listingActionOpensBidSheet(item.kind) && Boolean(item.tokenId)) ||
    (listingActionOpensBuySheet(item.kind) &&
      Boolean(item.tokenId || item.listingId));
  const body = (
    <>
      <div
        className={`market-listing-thumb portfolio-listing-action-thumb${
          item.mediaUrl ? ' has-media' : ''
        }`}
        aria-hidden
      >
        {item.mediaUrl ? (
          <CatalogThumbImage src={item.mediaUrl} />
        ) : (
          <span className="market-listing-thumb-fallback" />
        )}
      </div>
      <div className="standing-row-copy portfolio-listing-action-copy">
        <span className="standing-row-name">{item.title}</span>
        {meta ? (
          <span className="portfolio-support-collect-info-row-kind">
            {meta}
          </span>
        ) : null}
        {seller ? (
          <span className="standing-row-handle portfolio-listing-action-seller">
            {seller}
          </span>
        ) : null}
      </div>
    </>
  );

  return (
    <div className="standing-row portfolio-support-collect-info-row portfolio-listing-action-row">
      {opensDetail ? (
        <button
          type="button"
          className="portfolio-listing-action-hit"
          disabled={pending}
          onClick={() => onOpenDetail(item)}
          aria-label={`Open listing ${item.title}`}
        >
          {body}
        </button>
      ) : (
        <div className="portfolio-listing-action-hit">{body}</div>
      )}
      <div className="standing-row-aside portfolio-listing-action-aside">
        {time ? (
          <span className="standing-row-time" aria-label={time}>
            {time}
          </span>
        ) : null}
        {showOffers ? (
          <OsSheetActions
            layout="row-compact"
            tone="frosted-primary"
            size="sm"
            borderless
            className="market-listing-action portfolio-listing-action-cta"
          >
            <OsSheetAction
              type="button"
              variant="primary"
              ready={!pending}
              disabled={pending}
              aria-label={offersAriaLabel}
              onClick={() => onOpenOffers(item)}
            >
              {offersLabel}
            </OsSheetAction>
          </OsSheetActions>
        ) : null}
        {manageItem ? (
          <CollectiblesHoldingRowMenu
            item={manageItem}
            showOpenInMarket={false}
            onList={() => undefined}
            onTransfer={() => onTransfer(manageItem)}
            onDelisted={onManaged}
          />
        ) : item.kind === 'cancel_lazy' ? (
          <CollectiblesHoldingRowMenu
            item={{
              tokenId: '',
              title: item.title,
              ownerId: item.sellerId,
              listingKind: 'fixed',
              ...(item.mediaUrl ? { mediaUrl: item.mediaUrl } : {}),
            }}
            lazyListing
            showOpenInMarket={false}
            onList={() => undefined}
            onCancelListing={() => onOpenConfirm(item)}
          />
        ) : (
          <OsSheetActions
            layout="row-compact"
            tone="frosted-primary"
            size="sm"
            borderless
            className="market-listing-action portfolio-listing-action-cta"
          >
            <OsSheetAction
              type="button"
              variant={showOffers ? 'ghost' : 'primary'}
              ready={!pending}
              pending={pending}
              pendingLabel={listingActionPendingLabel(item.kind)}
              disabled={pending}
              aria-label={
                pending
                  ? listingActionPendingLabel(item.kind)
                  : listingActionPrimaryLabel(item.kind)
              }
              onClick={() =>
                opensConfirm ? onOpenConfirm(item) : onAction(item)
              }
            >
              {listingActionPrimaryLabel(item.kind)}
            </OsSheetAction>
          </OsSheetActions>
        )}
      </div>
    </div>
  );
}

function groupItems(items: ListingActionItem[]): {
  title: string;
  kind: ListingActionKind;
  items: ListingActionItem[];
}[] {
  const collect = items.filter((item) => item.kind === 'collect_win');
  const complete = items.filter((item) => item.kind === 'complete_sale');
  const manage = items.filter(
    (item) =>
      item.kind === 'cancel_auction' ||
      item.kind === 'delist' ||
      item.kind === 'cancel_lazy'
  );
  return [
    ...(collect.length > 0
      ? [
          {
            title: listingActionSectionTitle('collect_win'),
            kind: 'collect_win' as const,
            items: collect,
          },
        ]
      : []),
    ...(complete.length > 0
      ? [
          {
            title: listingActionSectionTitle('complete_sale'),
            kind: 'complete_sale' as const,
            items: complete,
          },
        ]
      : []),
    ...(manage.length > 0
      ? [
          {
            title: listingActionSectionTitle('delist'),
            kind: 'delist' as const,
            items: manage,
          },
        ]
      : []),
  ];
}

/**
 * Owner drawer — quiet header, standing-style time above CTA. Buy, bid, and
 * offers replace this sheet. Delist / Cancel stay here as a confirm.
 */
export function PortfolioListingActionsSheet({
  open,
  accountId,
  onOpenChange,
  initialItems,
  initialFetchedAt = 0,
  initialFailed = false,
  onActionsChanged,
}: PortfolioListingActionsSheetProps) {
  const { getSigningWallet } = useAppWalletActions();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const handedOffRef = useRef(false);
  const [items, setItems] = useState<ListingActionItem[] | null>(null);
  const cacheRef = useRef<{
    accountId: string;
    items: ListingActionItem[];
    fetchedAt: number;
  } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<ListingActionItem | null>(
    null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const itemsRef = useRef<ListingActionItem[] | null>(null);
  const completedHandoffRef = useRef(false);
  const [bidListing, setBidListing] = useState<ScarceBidListing | null>(null);
  const [buyListing, setBuyListing] = useState<ScarceBuyListing | null>(null);
  const [offersItem, setOffersItem] = useState<OwnedScarceItem | null>(null);
  const [transferItem, setTransferItem] = useState<OwnedScarceItem | null>(
    null
  );
  const [transferActionId, setTransferActionId] = useState<string | null>(null);
  const [focusActionId, setFocusActionId] = useState<string | null>(null);
  const listingTransferItems = useMemo(
    () =>
      open || transferItem
        ? (items ?? []).flatMap((item) => {
            const owned = ownedScarceFromManage(item);
            return owned ? [owned] : [];
          })
        : [],
    [items, open, transferItem]
  );
  const listingTransferCopies = useScarceTransferCopies({
    items: listingTransferItems,
    ownerAccountId: accountId,
  });
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const moodPreview = usePortfolioMoodPreviewOptional();
  const mood = moodPreview?.effectiveMood ?? null;
  const panelStyle = mood
    ? (supportSheetPanelStyle(mood.cssVars) as CSSProperties)
    : undefined;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Face fetch (even empty) seeds when fetchedAt is set.
    const seed =
      initialFetchedAt > 0 && initialItems != null ? initialItems : null;
    const cached =
      cacheRef.current?.accountId === accountId ? cacheRef.current : null;
    const warm = seed ?? cached?.items ?? null;
    const warmAt = seed ? initialFetchedAt : (cached?.fetchedAt ?? 0);
    itemsRef.current = warm;
    if (warm) {
      setItems(warm);
      if (seed) {
        cacheRef.current = {
          accountId,
          items: seed,
          fetchedAt: initialFetchedAt,
        };
      }
    } else {
      setItems(null);
    }
    setLoadError(initialFailed && seed ? 'Couldn’t load listings.' : null);
    completedHandoffRef.current = false;
    setBidListing(null);
    setBuyListing(null);
    setOffersItem(null);
    setFocusActionId(null);
    setConfirmItem(null);

    const fresh =
      warm != null &&
      warmAt > 0 &&
      !(seed && initialFailed) &&
      reloadKey === 0 &&
      Date.now() - warmAt < LISTINGS_SEED_FRESH_MS;
    if (fresh) {
      return;
    }

    void fetchListingActions(accountId).then(
      (page) => {
        if (cancelled) return;
        if (page.failed) {
          setLoadError('Couldn’t load listings.');
          if (page.items.length > 0 || !itemsRef.current?.length) {
            setItems(page.items);
            itemsRef.current = page.items;
          }
          return;
        }
        setLoadError(null);
        setItems(page.items);
        itemsRef.current = page.items;
        cacheRef.current = {
          accountId,
          items: page.items,
          fetchedAt: Date.now(),
        };
      },
      () => {
        if (cancelled) return;
        setLoadError('Couldn’t load listings.');
        if (!itemsRef.current) {
          setItems([]);
          itemsRef.current = [];
        }
      }
    );
    return () => {
      cancelled = true;
    };
    // initialItems only seeds paint — omit from deps so parent refresh doesn’t remount mid-open.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open/accountId gate
  }, [open, accountId, reloadKey]);

  useEffect(() => {
    if (open) return;
    handedOffRef.current = false;
    setHandedOff(false);
    setReloadKey(0);
  }, [open]);

  const retryLoad = useCallback(() => {
    setLoadError(null);
    setReloadKey((key) => key + 1);
  }, []);

  const requestClose = useCallback(() => {
    setConfirmItem(null);
    setClosing(true);
  }, []);

  const beginHandoff = useCallback(() => {
    handedOffRef.current = true;
    setHandedOff(true);
    replaceSheet();
    setClosing(false);
    setConfirmItem(null);
  }, []);

  const finishHandoff = useCallback(() => {
    const completed = completedHandoffRef.current;
    completedHandoffRef.current = false;
    setBuyListing(null);
    setBidListing(null);
    setOffersItem(null);
    setFocusActionId(null);
    if (completed && (itemsRef.current?.length ?? 0) === 0) {
      handedOffRef.current = false;
      setHandedOff(false);
      onOpenChange(false);
      return;
    }
    // Return to the Listings list that opened this detail.
    replaceSheet();
    handedOffRef.current = false;
    setHandedOff(false);
  }, [onOpenChange]);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    setConfirmItem(null);
    onOpenChange(false);
  }, [onOpenChange]);

  const removeAction = useCallback(
    (actionId: string) => {
      const remaining = (itemsRef.current ?? []).filter(
        (row) => row.id !== actionId
      );
      itemsRef.current = remaining;
      setItems(remaining);
      cacheRef.current = {
        accountId,
        items: remaining,
        fetchedAt: Date.now(),
      };
      onActionsChanged?.();
      if (remaining.length === 0 && !handedOffRef.current) requestClose();
    },
    [accountId, onActionsChanged, requestClose]
  );

  const handleOpenDetail = useCallback(
    (item: ListingActionItem) => {
      if (listingActionOpensBuySheet(item.kind)) {
        const listing = buyListingFromAction(item);
        if (!listing) return;
        setFocusActionId(item.id);
        setBuyListing(listing);
        beginHandoff();
        return;
      }
      const listing = bidListingFromAction(item);
      if (!listing) return;
      setFocusActionId(item.id);
      setBidListing(listing);
      beginHandoff();
    },
    [beginHandoff]
  );

  const handleBidSettled = useCallback(() => {
    completedHandoffRef.current = true;
    const actionId = focusActionId;
    setBidListing(null);
    setFocusActionId(null);
    if (actionId) removeAction(actionId);
  }, [focusActionId, removeAction]);

  const handleBuyManaged = useCallback(() => {
    completedHandoffRef.current = true;
    const actionId = focusActionId;
    setBuyListing(null);
    setFocusActionId(null);
    if (actionId) removeAction(actionId);
  }, [focusActionId, removeAction]);

  const handleOpenOffers = useCallback(
    (item: ListingActionItem) => {
      const owned = ownedScarceFromAction(item);
      if (!owned) return;
      setFocusActionId(item.id);
      setOffersItem(owned);
      beginHandoff();
    },
    [beginHandoff]
  );

  const handleOfferAccepted = useCallback(() => {
    completedHandoffRef.current = true;
    const actionId = focusActionId;
    setOffersItem(null);
    setFocusActionId(null);
    if (actionId) removeAction(actionId);
  }, [focusActionId, removeAction]);

  const refreshListings = useCallback(() => {
    void fetchListingActions(accountId).then(
      (page) => {
        if (page.failed) {
          setLoadError('Couldn’t load listings.');
          if (page.items.length > 0) {
            setItems(page.items);
            itemsRef.current = page.items;
          }
          onActionsChanged?.();
          return;
        }
        setLoadError(null);
        setItems(page.items);
        itemsRef.current = page.items;
        cacheRef.current = {
          accountId,
          items: page.items,
          fetchedAt: Date.now(),
        };
        onActionsChanged?.();
        if (page.items.length === 0 && !handedOffRef.current) requestClose();
      },
      () => {
        setLoadError('Couldn’t load listings.');
        onActionsChanged?.();
      }
    );
  }, [accountId, onActionsChanged, requestClose]);

  const handleOpenTransfer = useCallback(
    (owned: OwnedScarceItem) => {
      const row = (itemsRef.current ?? []).find(
        (item) => item.tokenId === owned.tokenId
      );
      setTransferActionId(row?.id ?? null);
      setTransferItem(owned);
      beginHandoff();
    },
    [beginHandoff]
  );

  const handleOpenConfirm = useCallback((item: ListingActionItem) => {
    setBuyListing(null);
    setBidListing(null);
    setOffersItem(null);
    setFocusActionId(null);
    setConfirmItem(item);
  }, []);

  const closeConfirm = useCallback(() => {
    if (pendingId) return;
    setConfirmItem(null);
  }, [pendingId]);

  const handleAction = useCallback(
    async (item: ListingActionItem) => {
      if (pendingId) return;
      setPendingId(item.id);
      try {
        const { accountId: signer, wallet } = await getSigningWallet();
        const confirmed = await executeListingAction({
          item,
          accountId: signer,
          wallet,
          trackTransaction,
        });
        if (!confirmed) return;
        setConfirmItem(null);
        removeAction(item.id);
      } catch (cause) {
        if (isWalletUserCancellation(cause)) return;
        setTxResult({
          type: 'error',
          msg:
            cause instanceof Error
              ? cause.message
              : item.kind === 'delist'
                ? txToastError.delistScarceListingFailed
                : txToastError.cancelScarceListingFailed,
        });
      } finally {
        setPendingId(null);
      }
    },
    [getSigningWallet, pendingId, removeAction, setTxResult, trackTransaction]
  );

  const sections = items ? groupItems(items) : [];
  return (
    <>
      {handedOff ? null : (
        <OsHugSheet
          open={sheetOpen}
          onClose={requestClose}
          onClosed={handleSheetClosed}
          label="Listings"
          closeAriaLabel="Close listing actions"
          backdropLabel="Close listing actions"
          zIndex={SHEET_Z.gesture}
          {...(mood?.id ? { moodId: mood.id } : {})}
          bodyClassName="portfolio-support-collect-info-body"
          panelClassName="portfolio-support-collect-info-panel os-sheet-cap-standard"
          {...(panelStyle ? { panelStyle } : {})}
          headerActions={
            <div className="standing-sheet-actions standing-sheet-actions--payout">
              <OsIconAction asChild ariaLabel="Open Market">
                <Link
                  href={APP_MARKET_PATH}
                  scroll={false}
                  onClick={requestClose}
                >
                  <ShopFillIcon
                    className={`${osIconActionGlyphClassName} glass-sheet-close-icon`}
                    aria-hidden
                  />
                </Link>
              </OsIconAction>
              <SheetCloseButton
                onClick={requestClose}
                ariaLabel="Close listing actions"
              />
            </div>
          }
        >
          <section className="portfolio-support-collect-info-block">
            {loadError ? (
              <div className="portfolio-listing-action-error">
                <p className="portfolio-support-collect-info-empty">
                  {loadError}
                </p>
                <OsEmptyAction onClick={retryLoad}>Retry</OsEmptyAction>
              </div>
            ) : null}
            {loadError && sections.length === 0 ? null : items == null ? (
              <ProfileSocialListSkeleton count={2} />
            ) : sections.length === 0 ? (
              <p className="portfolio-support-collect-info-empty">
                Nothing needs your attention right now.
              </p>
            ) : (
              sections.map((section) => (
                <div
                  key={section.title}
                  className="portfolio-listing-action-section"
                >
                  {section.title ? (
                    <p className="portfolio-support-collect-info-section-note">
                      {section.title}
                    </p>
                  ) : null}
                  <div className="standing-list portfolio-support-collect-info-list">
                    {section.items.map((item, index) => (
                      <div key={item.id}>
                        {index > 0 ? <Divider variant="item" /> : null}
                        <ActionRow
                          item={item}
                          pending={pendingId === item.id}
                          onAction={(row) => {
                            void handleAction(row);
                          }}
                          onOpenDetail={handleOpenDetail}
                          onOpenOffers={handleOpenOffers}
                          onOpenConfirm={handleOpenConfirm}
                          onTransfer={handleOpenTransfer}
                          onManaged={refreshListings}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </section>
        </OsHugSheet>
      )}

      <>
        <ScarceBidSheet
          open={bidListing != null}
          listing={bidListing}
          zIndex={SHEET_Z.list}
          onOpenChange={(next) => {
            if (!next) finishHandoff();
          }}
          onBid={handleBidSettled}
        />

        <ScarceBuySheet
          open={buyListing != null}
          listing={buyListing}
          alreadyOwnsEdition
          zIndex={SHEET_Z.list}
          onOpenChange={(next) => {
            if (!next) finishHandoff();
          }}
          onPurchased={handleBuyManaged}
          onListingGone={handleBuyManaged}
        />

        <ScarceOffersSheet
          open={offersItem != null}
          item={offersItem}
          zIndex={SHEET_Z.list}
          onOpenChange={(next) => {
            if (!next) finishHandoff();
          }}
          onAccepted={handleOfferAccepted}
        />

        <ScarceTransferSheet
          open={transferItem != null}
          item={transferItem}
          copies={listingTransferCopies(transferItem)}
          ownerAccountId={accountId}
          zIndex={SHEET_Z.list}
          onOpenChange={(next) => {
            if (!next) {
              setTransferItem(null);
              setTransferActionId(null);
              finishHandoff();
            }
          }}
          onConfirmed={(detail) => {
            completedHandoffRef.current = true;
            const actionId = transferActionId;
            if (actionId) removeAction(actionId);
            refreshOwnedHoldings(accountId, {
              goneTokenIds: sentTransferTokenIds(detail),
            });
          }}
          onTransferred={() => {
            refreshOwnedHoldings(accountId);
          }}
        />
      </>

      <ActionDrawer
        open={confirmItem?.kind === 'cancel_lazy'}
        stack="auto"
        onClose={closeConfirm}
        label="Cancel listing"
        copy={confirmItem?.title.trim() || 'Scarce'}
        closeAriaLabel="Close"
        zIndex={SHEET_Z.nestedConfirm}
      >
        <OsActionDrawerConfirm
          variant="danger"
          body="This listing comes off Market."
          confirmLabel="Cancel listing"
          pending={confirmItem != null && pendingId === confirmItem.id}
          pendingLabel="Canceling…"
          onConfirm={() => {
            if (confirmItem) void handleAction(confirmItem);
          }}
          onCancel={closeConfirm}
        />
      </ActionDrawer>
    </>
  );
}

/** Identity-row mark — Time icon + count when listing actions exist. */
export function PortfolioListingActionsMark({
  count,
  failed = false,
  onOpen,
}: {
  count: number;
  failed?: boolean;
  onOpen: () => void;
}) {
  if (count <= 0 && !failed) return null;
  return (
    <button
      type="button"
      className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
      onClick={onOpen}
      aria-label={
        count <= 0 && failed
          ? 'Couldn’t load listings — open'
          : count === 1
            ? '1 listing needs attention — open'
            : `${count} listings need attention — open`
      }
    >
      <span className="signal-group signal-group-endorse" aria-hidden>
        <span className="portfolio-payout-mark-icon portfolio-payout-mark-icon--actions portfolio-payout-mark-icon--nudge">
          <TimeFillIcon className="portfolio-payout-mark-svg" />
        </span>
      </span>
      {count > 0 ? (
        <span className="portfolio-payout-mark-amount">{count}</span>
      ) : null}
    </button>
  );
}
