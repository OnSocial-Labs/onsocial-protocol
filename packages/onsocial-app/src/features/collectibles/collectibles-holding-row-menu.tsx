'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AmountField,
  DirectionUpRightIcon,
  stashHandoffRestoreTarget,
  DotsVerticalIcon,
  EditPenIcon,
  FireIcon,
  OsActionDrawerConfirm,
  replaceSheet,
  ShopIcon,
  TagIcon,
  TimeIcon,
  TrashIcon,
  osActionDrawerConfirmBodyClassName,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWalletActions } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  collectionIdFromTokenId,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { finalizeAmountInput, normalizeAmountInput } from '@/lib/amount-input';
import {
  fetchCollection,
  fetchCollectionPreferIndexer,
} from '@/features/scarces/collections-data';
import {
  scarcePriceChangeHint,
  scarcePriceChangeReady,
  scarcePriceChangeSeed,
  scarcePriceInputDecimals,
  type ScarcePriceUnit,
} from '@/features/scarces/scarce-price';
import { ScarceTokenHistorySheet } from '@/features/scarces/scarce-token-history-sheet';
import {
  ownedScarceCanBurn,
  ownedScarceCanTransfer,
} from '@/features/scarces/scarce-transfer';
import { scarcesContractIdForNetwork } from '@/features/scarces/drop-compose-draft';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { runListedCopyTransfer } from '@/features/collectibles/edition-sheet-stack';
import { useHeldEditionPicker } from '@/features/collectibles/collectibles-vault-library';
import { APP_MARKET_PATH } from '@/lib/app-routes';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  rememberCollectiblesManageFocus,
  restoreCollectiblesManageFocus,
} from '@/features/collectibles/collectibles-manage-focus';

/** Keep the Manage button as the sheet opener after the menu unmounts. */
function stashManageFocus(trigger: HTMLButtonElement | null) {
  if (!trigger) return;
  stashHandoffRestoreTarget(trigger);
  rememberCollectiblesManageFocus(trigger);
}

interface CollectiblesHoldingRowMenuProps {
  item: OwnedScarceItem;
  onList: () => void;
  onTransfer?: () => void;
  onDelisted?: () => void;
  /** Burn confirmed. The copy has left the vault. */
  onBurned?: () => void;
  /** Hide when this menu is already open on Market. */
  showOpenInMarket?: boolean;
  /** Primary edition listing with no token id. The menu offers Cancel listing. */
  lazyListing?: boolean;
  onCancelListing?: () => void;
  /** Grouped drop: Manage opens the edition list instead of one copy. */
  onOpenEditions?: () => void;
}

/** Owner-only overflow — list, delist, open Market Yours. */
export function CollectiblesHoldingRowMenu({
  item,
  onList,
  onTransfer,
  onDelisted,
  onBurned,
  showOpenInMarket = true,
  lazyListing = false,
  onCancelListing,
  onOpenEditions,
}: CollectiblesHoldingRowMenuProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const { getSigningWallet } = useAppWalletActions();
  const openHeldEditions = useHeldEditionPicker();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<'burn' | 'delist' | 'price' | null>(
    null
  );
  const [priceInput, setPriceInput] = useState('');
  const [priceUnit, setPriceUnit] = useState<ScarcePriceUnit>('near');
  const [priceAttempted, setPriceAttempted] = useState(false);
  const priceFieldRef = useRef<HTMLInputElement | null>(null);
  const [fetchedBurnable, setFetchedBurnable] = useState<boolean | null>(null);
  const burnableCollectionId =
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || '';
  const burnable =
    typeof item.burnable === 'boolean'
      ? item.burnable
      : open && (!burnableCollectionId || lazyListing)
        ? false
        : fetchedBurnable;

  const title = item.title.trim() || 'Scarce';
  const listed = item.listingKind != null;
  const auction = item.listingKind === 'auction';
  const auctionHasBids = auction && (item.bidCount ?? 0) > 0;
  const fixedListing = item.listingKind === 'fixed';
  const priceDecimals = scarcePriceInputDecimals(priceUnit, priceInput);
  const priceReady = scarcePriceChangeReady({
    listingKind: item.listingKind,
    currentPriceNear: item.listedPriceNear,
    nextPriceNear: priceInput,
    unit: priceUnit,
    currentUsdE6: priceUnit === 'usd' ? item.listedUsdE6 : null,
  });
  const priceHint = !priceAttempted
    ? null
    : !priceInput.trim()
      ? 'Required'
      : scarcePriceChangeHint({
          currentPriceNear: item.listedPriceNear,
          nextPriceNear: priceInput,
          revealUnchanged: true,
          unit: priceUnit,
          currentUsdE6: priceUnit === 'usd' ? item.listedUsdE6 : null,
        });

  const close = useCallback(() => {
    setConfirm(null);
    setOpen(false);
  }, []);

  useEffect(() => {
    if (typeof item.burnable === 'boolean') return;
    if (!open) return;
    if (!burnableCollectionId || lazyListing) return;
    let cancelled = false;
    void (async () => {
      const view = await fetchCollectionPreferIndexer(burnableCollectionId);
      if (cancelled) return;
      if (typeof view?.burnable === 'boolean') {
        setFetchedBurnable(view.burnable);
        return;
      }
      // Catalog without the flag is unknown, not "cannot burn".
      const chain = await fetchCollection(burnableCollectionId);
      if (!cancelled) setFetchedBurnable(chain?.burnable === true);
    })();
    return () => {
      cancelled = true;
    };
  }, [burnableCollectionId, item.burnable, lazyListing, open]);

  const handleDelist = useCallback(async () => {
    if (pending || !listed || auctionHasBids) return;
    setPending(true);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const response =
        item.listingKind === 'auction'
          ? await client.scarces.auctions.cancel(item.tokenId)
          : await client.scarces.market.delist(item.tokenId);
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.cancelingScarceListing,
        successMessage:
          item.listingKind === 'auction'
            ? txToastSuccess.scarceListingCanceled
            : txToastSuccess.scarceListingDelisted,
        failureMessage:
          item.listingKind === 'auction'
            ? txToastError.cancelScarceListingFailed
            : txToastError.delistScarceListingFailed,
      });
      if (!confirmed) return;
      close();
      onDelisted?.();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : item.listingKind === 'auction'
              ? txToastError.cancelScarceListingFailed
              : txToastError.delistScarceListingFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    auctionHasBids,
    close,
    getSigningWallet,
    item.listingKind,
    item.tokenId,
    listed,
    onDelisted,
    pending,
    setTxResult,
    trackTransaction,
  ]);

  const openConfirm = useCallback((next: 'burn' | 'delist' | 'price') => {
    setConfirm(next);
  }, []);

  const openPriceConfirm = useCallback(() => {
    const seed = scarcePriceChangeSeed({
      listedPriceNear: item.listedPriceNear,
      listedUsdE6: item.listedUsdE6,
    });
    setPriceUnit(seed.unit);
    setPriceInput(seed.amount);
    setPriceAttempted(false);
    openConfirm('price');
  }, [item.listedPriceNear, item.listedUsdE6, openConfirm]);

  const handleChangePrice = useCallback(async () => {
    if (pending) return;
    if (!priceReady) {
      setPriceAttempted(true);
      priceFieldRef.current?.focus();
      return;
    }
    const nextPrice = finalizeAmountInput(priceInput, priceDecimals);
    if (!nextPrice) return;
    setPending(true);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const response = await client.scarces.market.updateSalePrice(
        scarcesContractIdForNetwork(),
        item.tokenId,
        nextPrice,
        priceUnit === 'usd' ? { priceUsd: nextPrice } : undefined
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.changingScarcePrice,
        successMessage: txToastSuccess.scarcePriceChanged,
        failureMessage: txToastError.changeScarcePriceFailed,
      });
      if (!confirmed) return;
      close();
      onDelisted?.();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.changeScarcePriceFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    close,
    getSigningWallet,
    item.tokenId,
    onDelisted,
    pending,
    priceDecimals,
    priceInput,
    priceReady,
    priceUnit,
    setTxResult,
    trackTransaction,
  ]);

  const handleBurn = useCallback(async () => {
    if (
      pending ||
      !ownedScarceCanBurn({ ...item, burnable: burnable === true })
    ) {
      return;
    }
    setPending(true);
    try {
      const { accountId, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(accountId, wallet);
      const collectionId =
        item.collectionId?.trim() ||
        collectionIdFromTokenId(item.tokenId) ||
        undefined;
      const response = await client.scarces.tokens.burn(
        item.tokenId,
        collectionId
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.burningScarce,
        successMessage: txToastSuccess.scarceBurned,
        failureMessage: txToastError.burnScarceFailed,
      });
      if (!confirmed) return;
      close();
      if (onBurned) onBurned();
      else onDelisted?.();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.burnScarceFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    burnable,
    close,
    getSigningWallet,
    item,
    onBurned,
    onDelisted,
    pending,
    setTxResult,
    trackTransaction,
  ]);

  const canBurn = ownedScarceCanBurn({
    ...item,
    burnable: burnable === true,
  });

  const items = useMemo<ActionDrawerItem[]>(() => {
    const list: ActionDrawerItem[] = [
      {
        id: 'history',
        label: 'History',
        leading: <TimeIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          stashManageFocus(triggerRef.current);
          setOpen(false);
          setHistoryOpen(true);
        },
      },
    ];

    if (onTransfer && ownedScarceCanTransfer(item)) {
      list.push({
        id: 'transfer',
        section: 'Manage',
        label: 'Transfer',
        leading: (
          <DirectionUpRightIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          replaceSheet();
          stashManageFocus(triggerRef.current);
          close();
          runListedCopyTransfer({
            openPicker: openHeldEditions,
            onTransfer,
          });
        },
      });
    }

    if (fixedListing) {
      list.push({
        id: 'price',
        section: 'Manage',
        label: 'Change price',
        leading: <EditPenIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: openPriceConfirm,
      });
    }

    if (!listed) {
      list.push({
        id: 'list',
        section: 'Manage',
        label: 'List for sale',
        leading: <TagIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          stashManageFocus(triggerRef.current);
          close();
          onList();
        },
      });
    } else if (!auctionHasBids) {
      list.push({
        id: 'delist',
        section: 'Manage',
        label: auction ? 'Cancel auction' : 'Delist',
        destructive: true,
        disabled: pending,
        leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => openConfirm('delist'),
      });
    }

    if (canBurn) {
      list.push({
        id: 'burn',
        section: 'Manage',
        label: 'Burn',
        destructive: true,
        disabled: pending,
        leading: <FireIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => openConfirm('burn'),
      });
    }

    if (showOpenInMarket) {
      list.push({
        id: 'market',
        section: 'Manage',
        label: 'Open in Market',
        leading: <ShopIcon className="os-action-drawer-icon" aria-hidden />,
        href: APP_MARKET_PATH,
        onSelect: close,
      });
    }

    if (lazyListing) {
      return [
        {
          id: 'cancel-lazy',
          section: 'Manage',
          label: 'Cancel listing',
          destructive: true,
          disabled: pending,
          leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
          onSelect: () => {
            close();
            onCancelListing?.();
          },
        },
      ];
    }

    return list;
  }, [
    auction,
    auctionHasBids,
    fixedListing,
    openConfirm,
    openPriceConfirm,
    canBurn,
    close,
    item,
    lazyListing,
    listed,
    onCancelListing,
    onList,
    onTransfer,
    openHeldEditions,
    pending,
    showOpenInMarket,
  ]);

  return (
    <div
      className={`drops-discovery-row-menu post-card-menu collectibles-holding-row-menu${
        open ? ' is-open' : ''
      }`}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`post-card-menu-trigger${open ? ' is-open' : ''}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (onOpenEditions) {
            stashManageFocus(triggerRef.current);
            onOpenEditions();
            return;
          }
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={onOpenEditions ? undefined : open}
        aria-label={`Manage ${title}`}
      >
        <DotsVerticalIcon className="post-card-menu-icon" aria-hidden />
      </button>

      <ActionDrawer
        open={open}
        onClose={() => setOpen(false)}
        label={title}
        copy={lazyListing || listed ? 'Your listing' : 'Your holding'}
        listAriaLabel={`Manage ${title}`}
        closeAriaLabel="Close manage"
        items={items}
      />
      <ActionDrawer
        open={confirm != null}
        stack="auto"
        onClose={() => {
          if (!pending) setConfirm(null);
        }}
        label={
          confirm === 'burn'
            ? 'Burn'
            : confirm === 'delist'
              ? auction
                ? 'Cancel auction'
                : 'Delist'
              : 'Change price'
        }
        copy={title}
        closeAriaLabel={
          confirm === 'burn'
            ? 'Close burn'
            : confirm === 'delist'
              ? auction
                ? 'Close cancel auction'
                : 'Close delist'
              : 'Close change price'
        }
      >
        {confirm === 'burn' ? (
          <OsActionDrawerConfirm
            variant="danger"
            body={
              listed
                ? 'This comes off sale. This cannot be undone.'
                : 'This cannot be undone.'
            }
            confirmLabel="Burn"
            pending={pending}
            pendingLabel="Burning…"
            onConfirm={() => void handleBurn()}
            onCancel={() => setConfirm(null)}
          />
        ) : confirm === 'delist' ? (
          <OsActionDrawerConfirm
            variant="danger"
            body={
              auction
                ? 'This auction comes off Market.'
                : 'This listing comes off Market.'
            }
            confirmLabel={auction ? 'Cancel auction' : 'Delist'}
            pending={pending}
            pendingLabel={auction ? 'Canceling…' : 'Delisting…'}
            onConfirm={() => void handleDelist()}
            onCancel={() => setConfirm(null)}
          />
        ) : confirm === 'price' ? (
          <OsActionDrawerConfirm
            confirmLabel="Change price"
            confirmDisabled={!priceReady}
            pending={pending}
            pendingLabel="Changing…"
            onConfirm={() => void handleChangePrice()}
            onCancel={() => setConfirm(null)}
          >
            <div
              className="app-storage-presets"
              role="group"
              aria-label="Price unit"
            >
              <button
                type="button"
                className={`os-surface-chip${priceUnit === 'near' ? ' is-selected' : ''}`}
                disabled={pending}
                onClick={() => setPriceUnit('near')}
              >
                NEAR
              </button>
              <button
                type="button"
                className={`os-surface-chip${priceUnit === 'usd' ? ' is-selected' : ''}`}
                disabled={pending}
                onClick={() => setPriceUnit('usd')}
              >
                USD
              </button>
            </div>
            <AmountField
              inputRef={(node) => {
                priceFieldRef.current = node;
                markSheetInitialField(node);
              }}
              value={priceInput}
              onValueChange={(raw) => {
                setPriceInput(normalizeAmountInput(raw, priceDecimals));
                setPriceAttempted(false);
              }}
              maxDecimals={priceDecimals}
              aria-label={
                priceUnit === 'usd' ? 'Price in dollars' : 'Price in NEAR'
              }
              unit={priceUnit === 'usd' ? 'USD' : 'NEAR'}
              disabled={pending}
              invalid={Boolean(priceHint)}
            />
            {priceHint ? (
              <p className={osActionDrawerConfirmBodyClassName} role="alert">
                {priceHint}
              </p>
            ) : null}
          </OsActionDrawerConfirm>
        ) : undefined}
      </ActionDrawer>
      {lazyListing ? null : (
        <ScarceTokenHistorySheet
          open={historyOpen}
          onClose={() => {
            setHistoryOpen(false);
            restoreCollectiblesManageFocus();
          }}
          tokenId={item.tokenId}
          title={title}
        />
      )}
    </div>
  );
}
