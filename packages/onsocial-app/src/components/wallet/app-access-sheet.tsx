'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  standingIdentityAccountCopy,
  useScrollLock,
} from '@onsocial/ui';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  useAppWallet,
  WalletConnectedReviewError,
} from '@/contexts/app-wallet-context';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import {
  clearAppSocialSession,
  getAppSocialSessionLifecycle,
  getAppSocialSessionPublicKey,
  grantAppSocialSession,
  renewAppSocialSession,
  revokeAppSocialSession,
  type AppSocialSessionLifecycle,
} from '@/lib/app-social-session';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { SHEET_Z } from '@/lib/sheet-z';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { accountPrefersWalletDirectSigning } from '@/lib/wallet-direct-signing';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface AppAccessSheetProps {
  open: boolean;
  accountId: string;
  onClose: () => void;
  pageMoodId?: string | null;
  panelStyle?: CSSProperties;
  /** Account-menu check already in hand when the drawer opens. */
  seedLifecycle?: AppSocialSessionLifecycle | null;
  /** Keeps account menu attention in sync with on-chain session metadata. */
  onAccessStatusChange?: (lifecycle: AppSocialSessionLifecycle) => void;
}

function shortenSessionKey(publicKey: string): string {
  if (publicKey.length <= 22) return publicKey;
  return `${publicKey.slice(0, 14)}…${publicKey.slice(-8)}`;
}

function allowOrRenewFailMessage(accountId: string, renewing: boolean): string {
  if (accountPrefersWalletDirectSigning(accountId)) {
    return txToastError.allowAppAccessWalletRejected;
  }
  return renewing
    ? txToastError.renewAppAccessFailed
    : txToastError.allowAppAccessFailed;
}

function removeFailMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/ml-dsa-65/i.test(message)) {
    return txToastError.removeAppAccessKeyUnsupported;
  }
  return txToastError.removeAppAccessFailed;
}

/**
 * Nested account sheet — session key allow / renew / remove.
 * Allow/renew use connect `addFunctionCallKey` (same calm sheet as connect).
 * Button owns wait; toast is success/error only.
 */
export function AppAccessSheet({
  open,
  accountId,
  onClose,
  pageMoodId = null,
  panelStyle,
  seedLifecycle = null,
  onAccessStatusChange,
}: AppAccessSheetProps) {
  const {
    isBootstrappingSession,
    resumeSocialSession,
    clearSocialSessionLocal,
    getSigningWallet,
    connectWithOptions,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [lifecycle, setLifecycle] = useState<AppSocialSessionLifecycle | null>(
    null
  );
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFailed, setStatusFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const refreshSeqRef = useRef(0);
  const actionSeqRef = useRef(0);
  const accountIdRef = useRef(accountId);
  const sheetOpenRef = useRef(false);
  const lifecycleRef = useRef(lifecycle);

  const sheetOpen = open && !closing;
  const shownLifecycle = lifecycle ?? (sheetOpen ? seedLifecycle : null);
  sheetOpenRef.current = sheetOpen;
  accountIdRef.current = accountId;
  lifecycleRef.current = shownLifecycle;

  useScrollLock(open || closing);

  const applyLifecycle = useCallback(
    (
      nextLifecycle: AppSocialSessionLifecycle,
      nextPublicKey: string | null
    ) => {
      setLifecycle(nextLifecycle);
      setPublicKey(nextPublicKey);
      setStatusFailed(false);
      onAccessStatusChange?.(nextLifecycle);
    },
    [onAccessStatusChange]
  );

  const refreshStatus = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    const forAccount = accountId;
    const shouldPaint = () =>
      seq === refreshSeqRef.current && forAccount === accountIdRef.current;

    setRefreshing(true);
    try {
      const nextLifecycle = await getAppSocialSessionLifecycle(forAccount);
      if (!shouldPaint()) return nextLifecycle;

      let nextPublicKey: string | null = null;
      if (nextLifecycle === 'active' || nextLifecycle === 'expired') {
        nextPublicKey = await getAppSocialSessionPublicKey(forAccount);
        if (!shouldPaint()) return nextLifecycle;
      }

      applyLifecycle(nextLifecycle, nextPublicKey);
      return nextLifecycle;
    } catch {
      if (!shouldPaint()) return null;
      if (lifecycleRef.current) {
        if (sheetOpenRef.current) {
          setTxResult({
            type: 'error',
            msg: txToastError.appAccessStatusCheckFailed,
          });
        }
      } else {
        setStatusFailed(true);
      }
      return null;
    } finally {
      if (shouldPaint()) {
        setRefreshing(false);
      }
    }
  }, [accountId, applyLifecycle, setTxResult]);

  useEffect(() => {
    setLifecycle(null);
    setPublicKey(null);
    setStatusFailed(false);
  }, [accountId]);

  useEffect(() => {
    if (!sheetOpen) {
      setConfirmRemove(false);
      return;
    }
    if (seedLifecycle && lifecycleRef.current == null) {
      setLifecycle(seedLifecycle);
    }
    void refreshStatus();
  }, [refreshStatus, seedLifecycle, sheetOpen]);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    setClosing(false);
    setConfirmRemove(false);
    onClose();
  }, [onClose]);

  const handleAllowOrRenew = useCallback(async () => {
    if (pending || isBootstrappingSession || !shownLifecycle) return;
    const renewing = shownLifecycle === 'expired';
    const actionSeq = ++actionSeqRef.current;
    const sheetStillOwnsResult = () =>
      actionSeq === actionSeqRef.current && sheetOpenRef.current;
    try {
      setPending(true);
      const ready = renewing
        ? await renewAppSocialSession({
            accountId,
            connectWithOptions,
          })
        : await grantAppSocialSession({
            accountId,
            connectWithOptions,
          });

      if (!ready) {
        if (sheetStillOwnsResult()) {
          setTxResult({
            type: 'error',
            msg: allowOrRenewFailMessage(accountId, renewing),
          });
        }
        return;
      }

      const resumed = await resumeSocialSession({
        renewIfExpired: false,
        bootstrapIfMissing: false,
      });
      if (!resumed) {
        if (sheetStillOwnsResult()) {
          setTxResult({
            type: 'error',
            msg: allowOrRenewFailMessage(accountId, renewing),
          });
        }
        await refreshStatus();
        return;
      }

      if (sheetStillOwnsResult()) {
        setTxResult({
          type: 'success',
          msg: renewing
            ? txToastSuccess.appAccessRenewed
            : txToastSuccess.appAccessAllowed,
        });
      }
      await refreshStatus();
    } catch (error) {
      if (!sheetStillOwnsResult()) return;
      if (error instanceof WalletConnectedReviewError) {
        setTxResult({
          type: 'info',
          msg: renewing
            ? APP_ACCESS_COPY.walletSwitchedRenew
            : APP_ACCESS_COPY.walletSwitchedAllow,
        });
        return;
      }
      if (isWalletUserCancellation(error)) {
        setTxResult(null);
        return;
      }
      setTxResult({
        type: 'error',
        msg: allowOrRenewFailMessage(accountId, renewing),
      });
    } finally {
      if (actionSeq === actionSeqRef.current) {
        setPending(false);
      }
    }
  }, [
    accountId,
    connectWithOptions,
    isBootstrappingSession,
    shownLifecycle,
    pending,
    refreshStatus,
    resumeSocialSession,
    setTxResult,
  ]);

  const handleRemove = useCallback(async () => {
    if (pending) return;
    const actionSeq = ++actionSeqRef.current;
    const sheetStillOwnsResult = () =>
      actionSeq === actionSeqRef.current && sheetOpenRef.current;
    setPending(true);
    try {
      const { wallet, accountId: signerId } = await getSigningWallet({
        keepPreferredAccount: true,
      });
      const txHashes = await revokeAppSocialSession({
        accountId: signerId,
        wallet,
      });

      const confirmed = await trackTransaction({
        txHashes,
        successMessage: txToastSuccess.appAccessRemoved,
        failureMessage: txToastError.removeAppAccessFailed,
      });
      if (!confirmed) return;

      await clearAppSocialSession(signerId);
      clearSocialSessionLocal();
      applyLifecycle('missing', null);
      if (sheetStillOwnsResult()) {
        setConfirmRemove(false);
      }
    } catch (error) {
      if (!sheetStillOwnsResult()) return;
      if (error instanceof WalletConnectedReviewError) {
        setTxResult({
          type: 'info',
          msg: APP_ACCESS_COPY.walletSwitchedRemove,
        });
        return;
      }
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: removeFailMessage(error),
      });
    } finally {
      if (actionSeq === actionSeqRef.current) {
        setPending(false);
      }
    }
  }, [
    applyLifecycle,
    clearSocialSessionLocal,
    getSigningWallet,
    pending,
    setTxResult,
    trackTransaction,
  ]);

  const statusKnown = shownLifecycle != null;
  const accessActive = shownLifecycle === 'active';
  const accessExpired = shownLifecycle === 'expired';
  const statusLabel = !statusKnown
    ? ''
    : accessActive
      ? 'Active'
      : accessExpired
        ? 'Expired'
        : 'Not allowed';
  const statusHint = statusFailed
    ? APP_ACCESS_COPY.statusCheckFailed
    : !statusKnown
      ? '\u00a0'
      : accessActive
        ? APP_ACCESS_COPY.active
        : accessExpired
          ? APP_ACCESS_COPY.expired
          : APP_ACCESS_COPY.missing;
  const pillClass = accessActive
    ? ' is-active'
    : accessExpired
      ? ' is-expired'
      : !statusKnown
        ? ' is-pending'
        : '';
  const showKeySeat = !statusKnown || accessActive || accessExpired;
  const actionsReady = statusKnown && !statusFailed;

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      label="App access"
      copy={standingIdentityAccountCopy(accountId)}
      closeAriaLabel="Close app access"
      backdropLabel="Close app access"
      zIndex={SHEET_Z.nested}
      titleId="app-access-sheet-title"
      panelClassName={`account-storage-panel os-sheet-cap-standard${pageMoodId ? ' account-storage-panel--page-mood' : ''}`}
      moodId={pageMoodId ?? undefined}
      {...(panelStyle ? { panelStyle } : {})}
    >
      <div className="app-storage-sheet">
        <section
          className={`app-storage-readout os-surface-panel${refreshing ? ' is-refreshing' : ''}`}
          aria-busy={refreshing || !statusKnown || undefined}
        >
          <div className="app-storage-readout-head">
            <span className="account-wallet-metric-label">Session key</span>
            <span className={`app-access-status-pill${pillClass}`}>
              {statusLabel || '\u00a0'}
            </span>
          </div>
          <p className="app-storage-meta">{statusHint}</p>
          {showKeySeat ? (
            <p className="app-access-status-key" title={publicKey ?? undefined}>
              {publicKey ? shortenSessionKey(publicKey) : '\u00a0'}
            </p>
          ) : null}
        </section>

        {statusFailed && !statusKnown ? (
          <OsEmptyAction onClick={() => void refreshStatus()}>
            Try again
          </OsEmptyAction>
        ) : null}

        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          {actionsReady && (accessActive || accessExpired) ? (
            confirmRemove ? (
              <>
                <OsSheetAction
                  type="button"
                  variant="danger"
                  ready={!pending}
                  pending={pending}
                  pendingLabel="Removing…"
                  onClick={() => void handleRemove()}
                >
                  Remove access
                </OsSheetAction>
                <OsSheetAction
                  type="button"
                  variant="ghost"
                  ready={!pending}
                  disabled={pending}
                  onClick={() => setConfirmRemove(false)}
                >
                  Cancel
                </OsSheetAction>
              </>
            ) : (
              <>
                {accessExpired ? (
                  <OsSheetAction
                    type="button"
                    variant="primary"
                    ready={!pending && !isBootstrappingSession}
                    pending={pending || isBootstrappingSession}
                    pendingLabel="Renewing…"
                    disabled={pending || isBootstrappingSession}
                    onClick={() => void handleAllowOrRenew()}
                  >
                    Renew access
                  </OsSheetAction>
                ) : null}
                <OsSheetAction
                  type="button"
                  variant="danger"
                  ready={!pending}
                  onClick={() => setConfirmRemove(true)}
                >
                  Remove access
                </OsSheetAction>
              </>
            )
          ) : actionsReady ? (
            <OsSheetAction
              type="button"
              variant="primary"
              ready={!pending && !isBootstrappingSession}
              pending={pending || isBootstrappingSession}
              pendingLabel="Allowing…"
              disabled={pending || isBootstrappingSession}
              onClick={() => void handleAllowOrRenew()}
            >
              {APP_ACCESS_COPY.allowAccessLabel}
            </OsSheetAction>
          ) : (
            <div className="app-access-actions-seat" aria-hidden />
          )}
        </OsSheetActions>
      </div>
    </OsHugSheet>
  );
}
