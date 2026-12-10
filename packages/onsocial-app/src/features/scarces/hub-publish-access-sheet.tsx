'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import {
  OsHugSheet,
  osFieldBorderedClassName,
  useScrollLock,
} from '@onsocial/ui';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  fetchPublishRequest,
  type PublishAccessRequest,
} from '@/features/scarces/hub-publish-access';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import { SHEET_Z } from '@/lib/sheet-z';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface HubPublishAccessSheetProps {
  open: boolean;
  appId: string;
  onClose: () => void;
  /** Refresh hero Request / Pending after submit or withdraw. */
  onChanged?: () => void;
}

/**
 * Requester publish-access drawer for approval hubs.
 */
export function HubPublishAccessSheet({
  open,
  appId,
  onClose,
  onChanged,
}: HubPublishAccessSheetProps) {
  const messageId = useId();
  const { accountId, getSigningWallet } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [mine, setMine] = useState<PublishAccessRequest | null>(null);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);

  useEffect(() => {
    if (!open) {
      setClosing(false);
      setLoaded(false);
    }
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (!open || !accountId) {
      setMine(null);
      return;
    }
    setLoaded(false);
    void fetchPublishRequest(appId, accountId)
      .then((row) => {
        if (cancelled) return;
        setMine(row);
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setMine(null);
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, appId, accountId, refreshKey]);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const submitRequest = useCallback(async () => {
    if (!accountId || pending) return;
    setPending(true);
    try {
      const { accountId: signer, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(signer, wallet);
      const response = await client.scarces.apps.requestPublish(
        appId,
        message.trim() || undefined
      );
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.requestingStoreAccess,
        successMessage: txToastSuccess.storeAccessRequested,
        failureMessage: txToastError.requestStoreAccessFailed,
      });
      if (!confirmed) return;
      setMessage('');
      setRefreshKey((k) => k + 1);
      onChanged?.();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.requestStoreAccessFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    accountId,
    pending,
    getSigningWallet,
    appId,
    message,
    trackTransaction,
    setTxResult,
    onChanged,
  ]);

  const withdrawRequest = useCallback(async () => {
    if (!accountId || pending) return;
    setPending(true);
    try {
      const { accountId: signer, wallet } = await getSigningWallet();
      const client = createAppScarcesWalletClient(signer, wallet);
      const response = await client.scarces.apps.cancelPublishRequest(appId);
      const confirmed = await trackTransaction({
        txHashes: collectRelayTxHashes(response),
        submittedMessage: txToastConfirming.withdrawingStoreAccess,
        successMessage: txToastSuccess.storeAccessWithdrawn,
        failureMessage: txToastError.withdrawStoreAccessFailed,
      });
      if (!confirmed) return;
      setRefreshKey((k) => k + 1);
      onChanged?.();
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setTxResult({
        type: 'error',
        msg:
          cause instanceof Error
            ? cause.message
            : txToastError.withdrawStoreAccessFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    accountId,
    pending,
    getSigningWallet,
    appId,
    trackTransaction,
    setTxResult,
    onChanged,
  ]);

  const blocked = mine?.status === 'blocked';
  const declined = mine?.status === 'declined';
  const waiting = mine?.status === 'pending';

  const subtitle = !loaded
    ? 'Loading…'
    : blocked
      ? 'You cannot request access to this hub'
      : declined
        ? 'Last request declined — send a new one'
        : waiting
          ? 'Waiting for hub staff'
          : 'Ask to publish drops in this hub';

  const noteField = (
    <label className="guild-field" htmlFor={messageId}>
      <span>Note (optional)</span>
      <textarea
        id={messageId}
        rows={3}
        value={message}
        maxLength={280}
        disabled={pending}
        placeholder="What would you publish here?"
        aria-describedby={`${messageId}-count`}
        onChange={(event) => setMessage(event.target.value)}
        onBlur={() => {
          const trimmed = message.trim();
          if (trimmed !== message) setMessage(trimmed);
        }}
        className={osFieldBorderedClassName}
      />
      <small id={`${messageId}-count`}>{message.length}/280</small>
    </label>
  );

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      label="Request to publish"
      copy={subtitle}
      closeAriaLabel="Close request to publish"
      backdropLabel="Close request to publish"
      zIndex={SHEET_Z.list}
      panelClassName="hub-manage-sheet-panel hub-manage-sheet-panel--hug hub-publish-access-sheet-panel os-sheet-cap-short"
      bodyClassName="hub-manage-sheet-body"
    >
      {!loaded ? (
        <p className="hub-manage-hint">Loading…</p>
      ) : blocked ? (
        <p className="hub-manage-hint">
          You cannot request access to this hub.
        </p>
      ) : waiting ? (
        <div className="hub-manage-form">
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="ghost"
              ready={!pending}
              disabled={pending}
              onClick={() => void withdrawRequest()}
            >
              {pending ? 'Withdrawing…' : 'Withdraw request'}
            </OsSheetAction>
          </OsSheetActions>
        </div>
      ) : (
        <div className="hub-manage-form">
          {noteField}
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready={!pending}
              disabled={pending}
              onClick={() => void submitRequest()}
            >
              {pending
                ? 'Requesting…'
                : declined
                  ? 'Request again'
                  : 'Request access'}
            </OsSheetAction>
          </OsSheetActions>
        </div>
      )}
    </OsHugSheet>
  );
}
