'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box3dIcon,
  CancelIcon,
  InformationCircleIcon,
  OsHugSheet,
  PauseFillIcon,
  PlayFillIcon,
  SettingsIcon,
  TimeIcon,
  TrashIcon,
  UsersIcon,
  replaceSheet,
  UserPlusIcon,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { DropCancelConfirmPanel } from '@/components/wallet/drop-cancel-confirm-panel';
import { DropDeleteConfirmPanel } from '@/components/wallet/drop-delete-confirm-panel';
import { DropWithdrawRefundsConfirmPanel } from '@/components/wallet/drop-withdraw-refunds-confirm-panel';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { CollectionAllowlistManager } from '@/features/scarces/collection-allowlist-manager';
import type { CollectionStatus } from '@/features/scarces/collections-data';
import { CollectionDoorStaffManager } from '@/features/scarces/collection-door-staff-manager';
import {
  collectionOwnerAllowlistInManage,
  collectionOwnerManageTrigger,
} from '@/features/scarces/collection-owner-manage-gates';
import { DropExtendEntryPanel } from '@/features/scarces/drop-extend-entry-panel';
import { supplyUnitForMediumKind } from '@/features/scarces/drop-templates';
import type { PassStaffVoice } from '@/features/scarces/ticket-pass-payload';
import {
  canCancelDrop,
  canDeleteDrop,
  canExtendAccessEnd,
  canExtendTicketEntry,
  canPauseDrop,
  canResumeDrop,
  canWithdrawUnclaimedRefunds,
  cancelDropCollection,
  deleteDropCollection,
  extendTicketEntryAccess,
  pauseDropCollection,
  resumeDropCollection,
  withdrawUnclaimedDropRefunds,
} from '@/features/scarces/drop-owner-actions';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import { DROP_CANCEL_SHEET_COPY } from '@/lib/drop-cancel-confirm-copy';
import { dropDeleteConfirmCopy } from '@/lib/drop-delete-confirm-copy';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { viewNearContract } from '@/lib/app-near-rpc';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';

const SCARCES_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'scarces.onsocial.near'
    : 'scarces.onsocial.testnet';

type ManagePanel = 'menu' | 'delete' | 'withdraw';

/**
 * Drop page manage — owner gear → drawer; visitor info → Drop facts directly.
 * Owner setup (allowlist, door staff, lifecycle) shares the same drawer.
 */
export function CollectionOwnerManageMenu({
  collectionId,
  title,
  status,
  minted,
  priceNear = null,
  usdE6 = null,
  kind = null,
  renewable = false,
  uncancellable = false,
  eventEndsAtMs = null,
  eventStartsAtMs = null,
  accessEndsAtMs = null,
  saleClosesAtMs = null,
  saleOpensAtMs = null,
  doorStaff = null,
  allowlist = null,
  owner = false,
  onOpenFacts,
  onManaged,
  zIndex,
}: {
  collectionId: string;
  title: string;
  status: CollectionStatus;
  minted: number;
  priceNear?: string | null;
  /** Dollar ask — cancel refund prefills NEAR from the buy quote. */
  usdE6?: string | null;
  kind?: string | null;
  renewable?: boolean;
  /** Created uncancellable — hide Cancel drop. Pause, resume, and delete stay. */
  uncancellable?: boolean;
  eventEndsAtMs?: number | null;
  eventStartsAtMs?: number | null;
  /** Coupons / memberships / custom: the end Extend access moves. */
  accessEndsAtMs?: number | null;
  /** Sale close in ms. Empty when the sale has no end. */
  saleClosesAtMs?: number | null;
  /** Sale open in ms. Kept when Postpone also moves the sale close. */
  saleOpensAtMs?: number | null;
  /** Pass drops: Door staff / Redeem staff opens from this drawer. */
  doorStaff?: { creatorId: string; voice: PassStaffVoice } | null;
  /** Upcoming owner: allowlist sheet opens from this drawer. */
  allowlist?: {
    creatorId: string;
    maxPerWallet?: number | null;
    hasList?: boolean;
  } | null;
  /** Owner tools + gear. Visitors get info → Drop facts when facts is set. */
  owner?: boolean;
  onOpenFacts?: () => void;
  zIndex?: number;
  onManaged: (
    change:
      | 'paused'
      | 'resumed'
      | 'deleted'
      | 'cancelled'
      | 'refunds_withdrawn'
      | 'entry_extended'
  ) => void;
}) {
  const { isConnected, getSigningWallet } = useAppWallet();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const [open, setOpen] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const [allowlistOpen, setAllowlistOpen] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [panel, setPanel] = useState<ManagePanel>('menu');
  const [ownerPending, setOwnerPending] = useState(false);
  const [refundDeadlineMs, setRefundDeadlineMs] = useState<number | null>(null);
  const [refundPoolYocto, setRefundPoolYocto] = useState<string | null>(null);

  const dropTitle = title.trim() || 'Drop';
  const showPause = canPauseDrop(status);
  const showResume = canResumeDrop(status);
  const showDelete = canDeleteDrop(minted, status);
  const showCancel = canCancelDrop(status, uncancellable);
  const extendAccess = canExtendAccessEnd({
    kind,
    renewable,
    status,
    accessEndsAtMs,
  });
  const showExtend =
    extendAccess ||
    canExtendTicketEntry({
      kind,
      renewable,
      status,
      eventEndsAtMs,
    });
  const extendLabel = extendAccess ? 'Extend access' : 'Postpone entry';
  const showWithdraw = canWithdrawUnclaimedRefunds({
    cancelled: status === 'cancelled',
    refundDeadlineMs,
    refundPoolYocto,
  });
  const showAllowlist =
    allowlist != null && collectionOwnerAllowlistInManage({ owner, status });
  const manageTrigger = collectionOwnerManageTrigger(owner);

  useEffect(() => {
    if (status !== 'cancelled') {
      setRefundDeadlineMs(null);
      setRefundPoolYocto(null);
      return;
    }
    let cancelledFetch = false;
    void viewNearContract<{
      refund_deadline?: number | null;
      refund_pool?: string | { '0'?: string } | null;
    } | null>(SCARCES_CONTRACT, 'get_collection', {
      collection_id: collectionId,
    })
      .then((record) => {
        if (cancelledFetch || !record) return;
        const deadlineNs = record.refund_deadline;
        setRefundDeadlineMs(
          deadlineNs != null && Number.isFinite(deadlineNs) && deadlineNs > 0
            ? Math.floor(deadlineNs / 1_000_000)
            : null
        );
        const pool = record.refund_pool;
        const poolStr =
          typeof pool === 'string'
            ? pool
            : pool && typeof pool === 'object' && typeof pool['0'] === 'string'
              ? pool['0']
              : null;
        setRefundPoolYocto(poolStr);
      })
      .catch(() => {
        if (!cancelledFetch) {
          setRefundDeadlineMs(null);
          setRefundPoolYocto(null);
        }
      });
    return () => {
      cancelledFetch = true;
    };
  }, [collectionId, status]);

  const close = useCallback(() => {
    setOpen(false);
    setPanel('menu');
  }, []);

  const runLifecycle = useCallback(
    async (kind: 'paused' | 'resumed' | 'deleted') => {
      if (!isConnected || ownerPending) return;
      if (kind !== 'deleted') close();
      setOwnerPending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const response =
          kind === 'paused'
            ? await pauseDropCollection(signerId, wallet, collectionId)
            : kind === 'resumed'
              ? await resumeDropCollection(signerId, wallet, collectionId)
              : await deleteDropCollection(signerId, wallet, collectionId);
        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage:
            kind === 'paused'
              ? txToastConfirming.pausingCollection
              : kind === 'resumed'
                ? txToastConfirming.resumingCollection
                : txToastConfirming.deletingCollection,
          successMessage:
            kind === 'paused'
              ? txToastSuccess.collectionPaused
              : kind === 'resumed'
                ? txToastSuccess.collectionResumed
                : txToastSuccess.collectionDeleted,
          failureMessage:
            kind === 'paused'
              ? txToastError.pauseCollectionFailed
              : kind === 'resumed'
                ? txToastError.resumeCollectionFailed
                : txToastError.deleteCollectionFailed,
        });
        if (confirmed) {
          close();
          onManaged(kind);
        }
      } catch (error) {
        if (isWalletUserCancellation(error)) return;
        setTxResult({
          type: 'error',
          msg:
            error instanceof Error
              ? error.message
              : kind === 'paused'
                ? txToastError.pauseCollectionFailed
                : kind === 'resumed'
                  ? txToastError.resumeCollectionFailed
                  : txToastError.deleteCollectionFailed,
        });
      } finally {
        setOwnerPending(false);
      }
    },
    [
      close,
      collectionId,
      getSigningWallet,
      isConnected,
      onManaged,
      ownerPending,
      setTxResult,
      trackTransaction,
    ]
  );

  const runCancel = useCallback(
    async (input: {
      refundPerTokenNear: string;
      claimDays: number;
      refundableCount: number;
    }) => {
      if (!isConnected || ownerPending) return;
      setOwnerPending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const response = await cancelDropCollection(signerId, wallet, {
          collectionId,
          refundPerTokenNear: input.refundPerTokenNear,
          refundableCount: input.refundableCount,
          claimDays: input.claimDays,
        });
        const confirmed = await trackTransaction({
          txHashes: collectRelayTxHashes(response),
          submittedMessage: txToastConfirming.cancelingCollection,
          successMessage: txToastSuccess.collectionCancelled,
          failureMessage: txToastError.cancelCollectionFailed,
        });
        if (confirmed) {
          setCancelOpen(false);
          onManaged('cancelled');
        }
      } catch (error) {
        if (isWalletUserCancellation(error)) return;
        setTxResult({
          type: 'error',
          msg:
            error instanceof Error
              ? error.message
              : txToastError.cancelCollectionFailed,
        });
      } finally {
        setOwnerPending(false);
      }
    },
    [
      collectionId,
      getSigningWallet,
      isConnected,
      onManaged,
      ownerPending,
      setTxResult,
      trackTransaction,
    ]
  );

  const runWithdraw = useCallback(async () => {
    if (!isConnected || ownerPending) return;
    setOwnerPending(true);
    try {
      const { accountId: signerId, wallet } = await getSigningWallet();
      const response = await withdrawUnclaimedDropRefunds(
        signerId,
        wallet,
        collectionId
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.withdrawingUnclaimedRefunds,
        successMessage: txToastSuccess.unclaimedRefundsWithdrawn,
        failureMessage: txToastError.withdrawUnclaimedRefundsFailed,
      });
      if (confirmed) {
        close();
        onManaged('refunds_withdrawn');
      }
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg:
          error instanceof Error
            ? error.message
            : txToastError.withdrawUnclaimedRefundsFailed,
      });
    } finally {
      setOwnerPending(false);
    }
  }, [
    close,
    collectionId,
    getSigningWallet,
    isConnected,
    onManaged,
    ownerPending,
    setTxResult,
    trackTransaction,
  ]);

  const runExtend = useCallback(
    async (input: {
      newExpiresAtMs: number;
      newStartsAtMs?: number;
      moveSaleClose?: boolean;
    }) => {
      if (!isConnected || ownerPending) return;
      setOwnerPending(true);
      try {
        const { accountId: signerId, wallet } = await getSigningWallet();
        const { responses } = await extendTicketEntryAccess(signerId, wallet, {
          collectionId,
          newExpiresAtMs: input.newExpiresAtMs,
          newStartsAtMs: extendAccess ? undefined : input.newStartsAtMs,
          currentStartsAtMs: extendAccess ? null : eventStartsAtMs,
          moveSaleClose: !extendAccess && input.moveSaleClose === true,
          saleOpensAtMs,
        });
        const confirmed = await trackTransaction({
          txHashes: responses.flatMap((r) => collectRelayTxHashes(r)),
          submittedMessage: extendAccess
            ? txToastConfirming.extendingAccess
            : txToastConfirming.extendingTicketEntry,
          successMessage: extendAccess
            ? txToastSuccess.accessExtended
            : txToastSuccess.ticketEntryExtended,
          failureMessage: extendAccess
            ? txToastError.extendAccessFailed
            : txToastError.extendTicketEntryFailed,
        });
        if (confirmed) {
          setExtendOpen(false);
          onManaged('entry_extended');
        }
      } catch (error) {
        if (isWalletUserCancellation(error)) return;
        setTxResult({
          type: 'error',
          msg:
            error instanceof Error
              ? error.message
              : extendAccess
                ? txToastError.extendAccessFailed
                : txToastError.extendTicketEntryFailed,
        });
      } finally {
        setOwnerPending(false);
      }
    },
    [
      collectionId,
      eventStartsAtMs,
      extendAccess,
      getSigningWallet,
      isConnected,
      onManaged,
      ownerPending,
      saleOpensAtMs,
      setTxResult,
      trackTransaction,
    ]
  );

  const items = useMemo<ActionDrawerItem[]>(() => {
    const list: ActionDrawerItem[] = [];
    if (onOpenFacts) {
      list.push({
        id: 'facts',
        section: 'Drop',
        label: 'Drop facts',
        description: 'Supply, price, and rules',
        leading: (
          <InformationCircleIcon
            className="os-action-drawer-icon"
            aria-hidden
          />
        ),
        onSelect: () => {
          replaceSheet();
          close();
          onOpenFacts();
        },
      });
    }
    if (owner && showExtend) {
      list.push({
        id: 'extend',
        section: extendAccess ? 'Access' : 'Event',
        label: extendLabel,
        description: extendAccess
          ? 'Move the access end later'
          : 'Extend when tickets can still be admitted',
        disabled: ownerPending,
        leading: <TimeIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          close();
          setExtendOpen(true);
        },
      });
    }
    if (showAllowlist) {
      list.push({
        id: 'allowlist',
        section: 'Sale',
        label: 'Allowlist',
        description: allowlist?.hasList
          ? 'Who can mint before the sale opens'
          : 'Add accounts before the sale opens',
        disabled: ownerPending,
        leading: <UsersIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          close();
          setAllowlistOpen(true);
        },
      });
    }
    if (owner && doorStaff) {
      const redeem = doorStaff.voice === 'redeem';
      list.push({
        id: 'door-staff',
        section: redeem ? 'Counter' : 'Door',
        label: redeem ? 'Redeem staff' : 'Door staff',
        description: redeem
          ? 'Who can redeem at the counter'
          : 'Who can admit at the door',
        disabled: ownerPending,
        leading: <UserPlusIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          close();
          setStaffOpen(true);
        },
      });
    }
    if (owner && showPause) {
      list.push({
        id: 'pause',
        section: 'Sale',
        label: ownerPending ? 'Pausing…' : 'Pause drop',
        description: 'Stop minting for now',
        disabled: ownerPending,
        leading: (
          <PauseFillIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          void runLifecycle('paused');
        },
      });
    }
    if (owner && showResume) {
      list.push({
        id: 'resume',
        section: 'Sale',
        label: ownerPending ? 'Resuming…' : 'Resume drop',
        description: 'Open minting again',
        disabled: ownerPending,
        leading: <PlayFillIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          void runLifecycle('resumed');
        },
      });
    }
    if (owner && showDelete) {
      list.push({
        id: 'delete',
        section: 'Sale',
        label: 'Delete drop',
        description: 'Only if nothing was minted — confirms first',
        destructive: true,
        disabled: ownerPending,
        leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          setPanel('delete');
        },
      });
    }
    if (owner && showCancel) {
      list.push({
        id: 'cancel',
        section: 'Refunds',
        label: 'Cancel drop',
        description: 'Stop minting. Optionally fund ticket refunds',
        destructive: true,
        disabled: ownerPending,
        leading: <CancelIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          close();
          setCancelOpen(true);
        },
      });
    }
    if (owner && showWithdraw) {
      list.push({
        id: 'withdraw',
        section: 'Refunds',
        label: 'Withdraw unclaimed',
        description: 'Reclaim leftover refund pool NEAR',
        disabled: ownerPending,
        leading: <Box3dIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          setPanel('withdraw');
        },
      });
    } else if (owner && status === 'cancelled') {
      list.push({
        id: 'refunds-open',
        section: 'Refunds',
        label: 'Refunds open',
        description: 'Holders can claim until the window ends',
        disabled: true,
        leading: (
          <InformationCircleIcon
            className="os-action-drawer-icon"
            aria-hidden
          />
        ),
        onSelect: () => {},
      });
    }
    return list;
  }, [
    allowlist?.hasList,
    close,
    doorStaff,
    extendAccess,
    extendLabel,
    onOpenFacts,
    owner,
    ownerPending,
    runLifecycle,
    showAllowlist,
    showCancel,
    showDelete,
    showExtend,
    showPause,
    showResume,
    showWithdraw,
    status,
  ]);

  const hasOwnerTools =
    owner &&
    (showPause ||
      showResume ||
      showDelete ||
      showCancel ||
      showWithdraw ||
      showExtend ||
      showAllowlist ||
      Boolean(doorStaff) ||
      status === 'cancelled');
  if (!hasOwnerTools && !onOpenFacts) return null;

  const deleteConfirm = dropDeleteConfirmCopy({ title: dropTitle });

  const drawerLabel =
    panel === 'delete'
      ? deleteConfirm.title
      : panel === 'withdraw'
        ? `Withdraw unclaimed from ${dropTitle}?`
        : dropTitle;

  // Title-trail seat is post-card-menu (--os-menu-hit-size), not OsIconAction
  // (nav 2.35rem) — header chrome here shifts the title row.
  if (manageTrigger === 'facts') {
    if (!onOpenFacts) return null;
    return (
      <div className="drops-discovery-row-menu collection-product-manage post-card-menu">
        <button
          type="button"
          className="post-card-menu-trigger"
          aria-label={`Drop facts for ${dropTitle}`}
          onClick={() => onOpenFacts()}
        >
          <InformationCircleIcon className="post-card-menu-icon" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`drops-discovery-row-menu collection-product-manage post-card-menu${
        open ? ' is-open' : ''
      }`}
    >
      <button
        type="button"
        className={`post-card-menu-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Manage ${dropTitle}`}
        onClick={() => setOpen(true)}
      >
        <SettingsIcon className="post-card-menu-icon" aria-hidden />
      </button>
      <ActionDrawer
        open={open}
        onClose={
          panel === 'menu'
            ? close
            : () => {
                setPanel('menu');
              }
        }
        label={drawerLabel}
        copy={
          panel === 'menu'
            ? hasOwnerTools
              ? 'Owner controls'
              : 'This drop'
            : undefined
        }
        listAriaLabel={panel === 'menu' ? `Manage ${dropTitle}` : drawerLabel}
        closeAriaLabel={panel === 'menu' ? 'Close' : 'Back to manage'}
        items={panel === 'menu' ? items : undefined}
        {...(zIndex != null ? { zIndex } : {})}
      >
        {panel === 'delete' ? (
          <DropDeleteConfirmPanel
            title={dropTitle}
            pending={ownerPending}
            onConfirm={() => {
              void runLifecycle('deleted');
            }}
            onCancel={() => setPanel('menu')}
          />
        ) : null}
        {panel === 'withdraw' ? (
          <DropWithdrawRefundsConfirmPanel
            title={dropTitle}
            pending={ownerPending}
            onConfirm={() => {
              void runWithdraw();
            }}
            onCancel={() => setPanel('menu')}
          />
        ) : null}
      </ActionDrawer>
      {showCancel ? (
        <OsHugSheet
          open={cancelOpen}
          onClose={() => setCancelOpen(false)}
          chrome="choice"
          stack="auto"
          label={`Cancel ${dropTitle}?`}
          copy={DROP_CANCEL_SHEET_COPY}
          closeAriaLabel="Close cancel drop"
          backdropLabel="Close cancel drop"
          zIndex={SHEET_Z.list}
          panelClassName="os-sheet-cap-standard"
        >
          {cancelOpen ? (
            <DropCancelConfirmPanel
              collectionId={collectionId}
              title={dropTitle}
              minted={minted}
              priceNear={priceNear}
              usdE6={usdE6}
              pending={ownerPending}
              onConfirm={(input) => {
                void runCancel(input);
              }}
              onCancel={() => setCancelOpen(false)}
            />
          ) : null}
        </OsHugSheet>
      ) : null}
      {showExtend ? (
        <OsHugSheet
          open={extendOpen}
          onClose={() => setExtendOpen(false)}
          chrome="choice"
          stack="auto"
          label={extendLabel}
          copy={dropTitle}
          closeAriaLabel={`Close ${extendLabel.toLowerCase()}`}
          backdropLabel={`Close ${extendLabel.toLowerCase()}`}
          zIndex={SHEET_Z.list}
          panelClassName="os-sheet-cap-standard"
        >
          <DropExtendEntryPanel
            currentEndsAtMs={extendAccess ? accessEndsAtMs : eventEndsAtMs}
            currentStartsAtMs={extendAccess ? null : eventStartsAtMs}
            saleClosesAtMs={saleClosesAtMs}
            voice={extendAccess ? 'access' : 'entry'}
            unit={supplyUnitForMediumKind(kind).unit}
            pending={ownerPending}
            onConfirm={(input) => {
              void runExtend(input);
            }}
          />
        </OsHugSheet>
      ) : null}
      {doorStaff ? (
        <CollectionDoorStaffManager
          collectionId={collectionId}
          creatorId={doorStaff.creatorId}
          voice={doorStaff.voice}
          hideRow
          open={staffOpen}
          onOpenChange={setStaffOpen}
        />
      ) : null}
      {showAllowlist && allowlist ? (
        <CollectionAllowlistManager
          collectionId={collectionId}
          creatorId={allowlist.creatorId}
          maxPerWallet={allowlist.maxPerWallet}
          earlyAccessActive
          open={allowlistOpen}
          onOpenChange={setAllowlistOpen}
        />
      ) : null}
    </div>
  );
}
