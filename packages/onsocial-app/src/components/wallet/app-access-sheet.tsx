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
import { SHEET_Z } from '@/lib/sheet-z';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
} from '@/lib/wallet-errors';

interface AppAccessSheetProps {
  open: boolean;
  accountId: string;
  onClose: () => void;
  pageMoodId?: string | null;
  panelStyle?: CSSProperties;
  /** Keeps account menu attention in sync with on-chain session metadata. */
  onAccessStatusChange?: (lifecycle: AppSocialSessionLifecycle) => void;
}

function shortenSessionKey(publicKey: string): string {
  if (publicKey.length <= 22) return publicKey;
  return `${publicKey.slice(0, 14)}…${publicKey.slice(-8)}`;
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
  onAccessStatusChange,
}: AppAccessSheetProps) {
  const {
    isBootstrappingSession,
    hasSocialSession,
    resumeSocialSession,
    clearSocialSessionLocal,
    getSigningWallet,
    connectWithOptions,
  } = useAppWallet();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const [closing, setClosing] = useState(false);
  const [lifecycle, setLifecycle] = useState<AppSocialSessionLifecycle>(() =>
    hasSocialSession ? 'active' : 'missing'
  );
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const refreshSeqRef = useRef(0);
  const accountIdRef = useRef(accountId);
  const sheetOpenRef = useRef(false);

  const sheetOpen = open && !closing;
  sheetOpenRef.current = sheetOpen;
  accountIdRef.current = accountId;

  useScrollLock(open || closing);

  const applyLifecycle = useCallback(
    (nextLifecycle: AppSocialSessionLifecycle, nextPublicKey: string | null) => {
      setLifecycle(nextLifecycle);
      setPublicKey(nextPublicKey);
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
      if (sheetOpenRef.current) {
        setTxResult({
          type: 'error',
          msg: txToastError.appAccessStatusCheckFailed,
        });
      }
      return null;
    } finally {
      if (shouldPaint()) {
        setRefreshing(false);
      }
    }
  }, [accountId, applyLifecycle, setTxResult]);

  useEffect(() => {
    if (!sheetOpen) {
      setConfirmRemove(false);
      setPending(false);
      return;
    }
    void refreshStatus();
  }, [refreshStatus, sheetOpen]);

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    setClosing(false);
    setConfirmRemove(false);
    onClose();
  }, [onClose]);

  const handleAllowOrRenew = useCallback(async () => {
    if (pending || isBootstrappingSession) return;
    const renewing = lifecycle === 'expired';
    const actionLabel = renewing ? 'Renew access' : 'Allow access';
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
        setTxResult({
          type: 'error',
          msg: txToastError.allowAppAccessFailed,
        });
        return;
      }

      const resumed = await resumeSocialSession({
        renewIfExpired: false,
        bootstrapIfMissing: false,
      });
      if (!resumed) {
        setTxResult({
          type: 'error',
          msg: txToastError.allowAppAccessFailed,
        });
        await refreshStatus();
        return;
      }

      setTxResult({
        type: 'success',
        msg: renewing
          ? txToastSuccess.appAccessRenewed
          : txToastSuccess.appAccessAllowed,
      });
      await refreshStatus();
    } catch (error) {
      if (error instanceof WalletConnectedReviewError) {
        setTxResult({
          type: 'info',
          ...walletMismatchInfoMessage(error.accountId, actionLabel),
        });
        return;
      }
      if (isWalletUserCancellation(error)) {
        setTxResult(null);
        return;
      }
      setTxResult({
        type: 'error',
        msg: txToastError.allowAppAccessFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    accountId,
    connectWithOptions,
    isBootstrappingSession,
    lifecycle,
    pending,
    refreshStatus,
    resumeSocialSession,
    setTxResult,
  ]);

  const handleRemove = useCallback(async () => {
    if (pending) return;
    setPending(true);
    try {
      const { wallet, accountId: signerId } = await getSigningWallet();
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
      setConfirmRemove(false);
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: txToastError.removeAppAccessFailed,
      });
    } finally {
      setPending(false);
    }
  }, [
    applyLifecycle,
    clearSocialSessionLocal,
    getSigningWallet,
    pending,
    setTxResult,
    trackTransaction,
  ]);

  const accessActive = lifecycle === 'active';
  const accessExpired = lifecycle === 'expired';
  const statusLabel = accessActive
    ? 'Active'
    : accessExpired
      ? 'Expired'
      : 'Not allowed';
  const statusHint = accessActive
    ? APP_ACCESS_COPY.active
    : accessExpired
      ? APP_ACCESS_COPY.expired
      : APP_ACCESS_COPY.missing;
  const pillClass = accessActive
    ? ' is-active'
    : accessExpired
      ? ' is-expired'
      : '';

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
      headerClassName="account-storage-header"
      panelClassName={`account-storage-panel os-sheet-cap-standard${pageMoodId ? ' account-storage-panel--page-mood' : ''}`}
      {...(panelStyle ? { panelStyle } : {})}
    >
      <div className="app-storage-sheet">
        <section
          className={`app-storage-readout os-surface-panel${refreshing ? ' is-refreshing' : ''}`}
          aria-busy={refreshing || undefined}
        >
          <div className="app-storage-readout-head">
            <span className="account-wallet-metric-label">Session key</span>
            <span className={`app-access-status-pill${pillClass}`}>
              {statusLabel}
            </span>
          </div>
          <p className="app-storage-meta">{statusHint}</p>
          <p className="app-storage-meta app-storage-meta--secondary">
            {APP_ACCESS_COPY.walletCaveat}
          </p>
          {publicKey ? (
            <p className="app-access-status-key" title={publicKey}>
              {shortenSessionKey(publicKey)}
            </p>
          ) : null}
        </section>

        {(accessActive || accessExpired) && confirmRemove ? (
          <p className="app-storage-hint app-storage-hint--compact">
            {APP_ACCESS_COPY.removeWalletHint}
          </p>
        ) : null}

        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          {accessActive || accessExpired ? (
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
          ) : (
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
          )}
        </OsSheetActions>
      </div>
    </OsHugSheet>
  );
}