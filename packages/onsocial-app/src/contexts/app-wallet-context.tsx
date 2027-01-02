'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { NearConnector } from '@hot-labs/near-connect';
import type {
  NearConnector_ConnectOptions,
  NearWalletBase,
} from '@hot-labs/near-connect';
import type { TransactionFeedback } from '@/components/ui/transaction-feedback-toast';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import {
  appSessionConnectOptions,
  bootstrapAppSocialSession,
  clearStoredPendingSessionKey,
  completeAppSessionAfterConnect,
  getAppSocialSessionLifecycle,
  loadOrCreatePendingSessionKey,
  renewAppSocialSession,
  resolveAppSessionPlan,
  restoreAppSocialSession,
} from '@/lib/app-social-session';
import { resolveAppConnectRoute } from '@/lib/app-session-sponsor';
import {
  sessionPendingFeedback,
  txToastSession,
} from '@/lib/transaction-toast-copy';
import {
  accountNeedsAppSessionSponsor,
  resolveAppSessionKeyAllowanceYocto,
} from '@/lib/welcome-near';
import { clearAppGatewayAuth } from '@/lib/app-gateway-auth';
import { invalidateAppSocialSessionCache } from '@/lib/app-social-session-cache';
import {
  bindViewerScopedDrafts,
  resetViewerScopedClientState,
} from '@/lib/viewer-scoped-client-state';
import {
  isWalletUserCancellation,
  walletMismatchInfoMessage,
  WalletPickerTimeoutError,
} from '@/lib/wallet-errors';
import { watchOpenWalletPickerFocus } from '@/lib/wallet-picker-focus';
import {
  beginWalletSwitch,
  type WalletSwitchAttempt,
} from '@/lib/wallet-switch-attempt';
/**
 * The picker just connected an account. Callers stop before signing so the
 * sheet can review that account. The next request uses the connected wallet.
 */
export class WalletConnectedReviewError extends Error {
  readonly accountId: string;

  constructor(accountId: string) {
    super('Review this account, then confirm.');
    this.name = 'WalletConnectedReviewError';
    this.accountId = accountId;
  }
}
import {
  createE2eMockWallet,
  readE2eAuthSessionEnabled,
  readE2eMockSignerEnabled,
} from '@/lib/e2e-mock-signer';
import {
  clearE2eWalletAccountId,
  readE2eWalletAccountId,
} from '@/lib/e2e-wallet-account';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { clearDropHoldHintCookie } from '@/lib/drop-hold-hint';
import {
  WALLET_ACCOUNT_EVENT,
  writeWalletAccountHintCookie,
} from '@/lib/wallet-account-hint';
import { sessionKeyTypeFromPublicKey } from '@onsocial/sdk/advanced';
import {
  accountPrefersWalletDirectSigning,
  isEd25519FunctionCallKeyRejected,
  isMlDsaKeyRejected,
  rememberMlDsaKeyRejected,
  rememberWalletDirectSigning,
} from '@/lib/wallet-direct-signing';

/** Signed-out Connect must appear even if wallet restore never returns. */
export const WALLET_RESTORE_TIMEOUT_MS = 3000;

interface SigningWallet {
  wallet: NearWalletBase;
  accountId: string;
}

interface AppWalletState {
  accountId: string | null;
  isConnected: boolean;
  isLoading: boolean;
  hasSocialSession: boolean;
  isBootstrappingSession: boolean;
  /** Quiet session restore after wallet sign-in. Never opens AddKey. */
  isRestoringSession: boolean;
  /** Wallet picker / connect in flight — Connect controls pulse. */
  isConnecting: boolean;
  /** Session setup card. One toast, shared with transaction feedback. */
  sessionFeedback: TransactionFeedback | null;
}

interface AppWalletActions {
  clearSessionFeedback: () => void;
  connect: () => Promise<void>;
  /**
   * Restore / renew / bootstrap the OnSocial session.
   * - `renewIfExpired` (default true): reuse the same key after the 90-day TTL
   * - `bootstrapIfMissing` (default true): AddKey when no session exists
   * Quiet drawer auto-restore should pass both false so Remove access cannot
   * immediately re-open the wallet.
   */
  resumeSocialSession: (options?: {
    renewIfExpired?: boolean;
    bootstrapIfMissing?: boolean;
  }) => Promise<boolean>;
  /** Drop local session flags after an on-chain revoke (or forced clear). */
  clearSocialSessionLocal: () => void;
  switchWallet: () => Promise<void>;
  disconnect: () => Promise<void>;
  getSigningWallet: (opts?: {
    reviewAfterPicker?: boolean;
    /** Stay on the current account. A different wallet throws review and does not switch. */
    keepPreferredAccount?: boolean;
  }) => Promise<SigningWallet>;
  /**
   * Re-open the connector with options (e.g. addFunctionCallKey) — same
   * guarded picker as connect. A different account throws
   * WalletConnectedReviewError before session polling.
   */
  connectWithOptions: (
    options: NearConnector_ConnectOptions
  ) => Promise<unknown>;
}

type AppWalletContextType = AppWalletState & AppWalletActions;

const defaultWalletState: AppWalletState = {
  accountId: null,
  isConnected: false,
  isLoading: true,
  hasSocialSession: false,
  isBootstrappingSession: false,
  isRestoringSession: false,
  isConnecting: false,
  sessionFeedback: null,
};

const defaultWalletActions: AppWalletActions = {
  clearSessionFeedback: () => {},
  connect: async () => {},
  resumeSocialSession: async () => false,
  clearSocialSessionLocal: () => {},
  switchWallet: async () => {},
  disconnect: async () => {},
  getSigningWallet: async () => {
    throw new Error('AppWalletProvider is not mounted');
  },
  connectWithOptions: async () => {
    throw new Error('AppWalletProvider is not mounted');
  },
};

function readStoredWalletAccountId(): string | null {
  try {
    return window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function subscribeStoredWalletAccount(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(WALLET_ACCOUNT_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(WALLET_ACCOUNT_EVENT, onChange);
  };
}

function writeStoredWalletAccountId(accountId: string | null): void {
  try {
    if (accountId) {
      window.localStorage.setItem(APP_WALLET_ACCOUNT_KEY, accountId);
    } else {
      window.localStorage.removeItem(APP_WALLET_ACCOUNT_KEY);
    }
  } catch {
    // ignore
  }
  writeWalletAccountHintCookie(accountId);
  if (!accountId) clearDropHoldHintCookie();
  window.dispatchEvent(new Event(WALLET_ACCOUNT_EVENT));
}

function pickRestoredAccountId(
  accounts: Array<{ accountId: string }>,
  preferredAccountId: string | null,
  options?: { freshSignIn?: boolean }
): string | null {
  if (accounts.length === 0) {
    return null;
  }

  if (options?.freshSignIn) {
    return accounts[0]?.accountId ?? null;
  }

  if (preferredAccountId) {
    const match = accounts.find(
      (account) => account.accountId === preferredAccountId
    );
    if (match) return match.accountId;
  }

  return accounts.length === 1 ? accounts[0].accountId : null;
}

/**
 * Long enough to approve a prompt on a phone, short enough that a hung
 * sign-in does not pin every later request until reload.
 */
const WALLET_PICKER_TIMEOUT_MS = 120_000;

function sameWalletAccount(left: string | null, right: string | null): boolean {
  if (!left || !right) return left === right;
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * App-started connect() calls still awaiting return. near-connect emits
 * wallet:signIn before connect() returns, and reuses one wallet object per
 * manifest, so the object cannot tell one attempt from another.
 */
let unsettledAppConnects = 0;

/**
 * One sign-in capture for every picker. A fresh sign-in uses the account
 * the wallet just returned, not a stored preference that may be a different
 * account on the same wallet.
 */
async function takeConnectedAccount(
  connector: NearConnector,
  networkName: typeof ACTIVE_NEAR_NETWORK,
  preferredAccountId: string | null,
  options: Parameters<NearConnector['connect']>[0] | undefined,
  isCancelled: () => boolean
): Promise<{ wallet: NearWalletBase; accountId: string } | null> {
  const signedInEvents: Array<{
    accounts: Array<{ accountId: string }>;
    wallet?: NearWalletBase;
  }> = [];
  const captureSignIn = (event: {
    accounts: Array<{ accountId: string }>;
    wallet?: NearWalletBase;
  }) => {
    if (isCancelled()) return;
    signedInEvents.push(event);
  };
  connector.on('wallet:signIn', captureSignIn);
  unsettledAppConnects += 1;
  try {
    const connectedWallet = await connector.connect(options ?? {});
    if (isCancelled()) return null;
    const matched = signedInEvents.filter(
      (event) => event.wallet === connectedWallet && event.accounts.length > 0
    );
    const freshAccounts = matched.at(-1)?.accounts;
    const accounts = freshAccounts?.length
      ? freshAccounts
      : await connectedWallet.getAccounts({ network: networkName });
    if (isCancelled()) return null;
    const accountId = pickRestoredAccountId(accounts, preferredAccountId, {
      freshSignIn: Boolean(freshAccounts?.length),
    });
    if (!accountId) {
      throw new Error('Select a wallet account and try again.');
    }
    return { wallet: connectedWallet, accountId };
  } finally {
    unsettledAppConnects -= 1;
    connector.off('wallet:signIn', captureSignIn);
  }
}

async function resolveBundledAppConnect(
  storedHint: string | null,
  forcePicker: boolean
) {
  if (forcePicker || !storedHint) return null;
  if (accountPrefersWalletDirectSigning(storedHint)) return null;

  const plan = await resolveAppSessionPlan(storedHint);
  const needsSponsor = plan.sessionReady
    ? false
    : await accountNeedsAppSessionSponsor(storedHint);
  const route = resolveAppConnectRoute({
    forcePicker,
    hasStoredHint: true,
    alreadyConnected: false,
    sessionReady: plan.sessionReady,
    needsSponsor,
    hasPendingKey: Boolean(plan.pendingSessionKey),
  });
  if (!route.bundleSessionKey || !plan.pendingSessionKey) return null;

  const allowanceYocto = await resolveAppSessionKeyAllowanceYocto(storedHint);
  const options = appSessionConnectOptions(
    plan.pendingSessionKey,
    allowanceYocto
  );
  if (!options) return null;
  return { pendingSessionKey: plan.pendingSessionKey, options };
}

const AppWalletStateContext = createContext<AppWalletState>(defaultWalletState);
const AppWalletActionsContext =
  createContext<AppWalletActions>(defaultWalletActions);

export function useAppWalletState() {
  return useContext(AppWalletStateContext);
}

/** Stable sign / connect actions. Does not re-render when wallet state changes. */
export function useAppWalletActions() {
  return useContext(AppWalletActionsContext);
}

export function useAppWallet(): AppWalletContextType {
  const state = useAppWalletState();
  const actions = useAppWalletActions();
  return useMemo(() => ({ ...state, ...actions }), [actions, state]);
}

export function AppWalletProvider({ children }: { children: ReactNode }) {
  const [, setWallet] = useState<NearWalletBase | null>(null);
  const storedAccountId = useSyncExternalStore(
    subscribeStoredWalletAccount,
    readStoredWalletAccountId,
    () => null
  );
  // Migrate localStorage-only sessions onto the SSR hint cookie.
  useEffect(() => {
    // Hydration renders null here; the stored id is the real one.
    writeWalletAccountHintCookie(readStoredWalletAccountId());
  }, [storedAccountId]);
  const [liveAccountId, setAccountId] = useState<string | null | undefined>(
    undefined
  );
  const resolvedAccountId =
    liveAccountId === undefined ? storedAccountId : liveAccountId;
  // Actions read this at call time so their identity does not follow the
  // account. A call snapshots the same value the old closure captured.
  const resolvedAccountIdRef = useRef(resolvedAccountId);
  resolvedAccountIdRef.current = resolvedAccountId;
  const [isLoading, setIsLoading] = useState(true);
  const [hasSocialSession, setHasSocialSession] = useState(false);
  const [socialSessionAccountId, setSocialSessionAccountId] = useState<
    string | null
  >(null);
  const hasSocialSessionRef = useRef(false);
  const socialSessionAccountIdRef = useRef<string | null>(null);

  const commitSocialSession = useCallback(
    (ready: boolean, forAccountId?: string | null): boolean => {
      if (!ready) {
        hasSocialSessionRef.current = false;
        socialSessionAccountIdRef.current = null;
        setHasSocialSession(false);
        setSocialSessionAccountId(null);
        return false;
      }
      const sessionAccountId = forAccountId ?? resolvedAccountIdRef.current;
      if (
        !sessionAccountId ||
        !sameWalletAccount(sessionAccountId, resolvedAccountIdRef.current)
      ) {
        return false;
      }
      hasSocialSessionRef.current = true;
      socialSessionAccountIdRef.current = sessionAccountId;
      setSocialSessionAccountId(sessionAccountId);
      setHasSocialSession(true);
      return true;
    },
    []
  );

  const dropSocialSessionOnAccountChange = useCallback(
    (previousAccountId: string | null, nextAccountId: string | null) => {
      if (
        !previousAccountId ||
        (nextAccountId && sameWalletAccount(previousAccountId, nextAccountId))
      ) {
        return;
      }
      commitSocialSession(false);
      invalidateAppSocialSessionCache();
    },
    [commitSocialSession]
  );

  const [isBootstrappingSession, setIsBootstrappingSession] = useState(false);
  const [isRestoringSession, setIsRestoringSession] = useState(false);
  const quietRestoreInflightRef = useRef(0);
  const [isConnecting, setIsConnecting] = useState(false);
  const [sessionFeedback, setSessionFeedback] =
    useState<TransactionFeedback | null>(null);
  const connectorRef = useRef<NearConnector | null>(null);
  const connectPromiseRef = useRef<Promise<void> | null>(null);
  /** One bootstrap at a time — AddKey must reuse the same pending key. */
  const bootstrapPromiseRef = useRef<Promise<boolean> | null>(null);
  const bootstrappingAccountRef = useRef<string | null>(null);
  /** First restore attempt finished, including a signed-out visit. */
  const walletInitDoneRef = useRef(false);
  /**
   * One in-flight picker for dock connect and signing. Keyed by the preferred
   * account so a later caller does not receive the previous account.
   */
  const pickerAttemptRef = useRef<{
    preferredAccountId: string | null;
    promise: Promise<{ wallet: NearWalletBase; accountId: string }>;
    generation: number;
  } | null>(null);
  const pickerGenerationRef = useRef(0);
  /** Timed-out Switch whose picker may still settle. */
  const abandonedSwitchRef = useRef<{
    generation: number;
    attempt: WalletSwitchAttempt;
  } | null>(null);
  /** Control focused before Connect disables itself and drops focus to the body. */
  const pickerOpenerRef = useRef<HTMLElement | null>(null);
  /** Wallet accepted by the latest attempt. Stale sign-ins belong to another. */
  const acceptedWalletRef = useRef<NearWalletBase | null>(null);
  /**
   * Latest guarded picker. Session bootstrap calls this so its identity
   * stays stable and the wallet listener is not torn down on each account.
   */
  const connectForAcceptedAccountRef = useRef<
    (
      options?: NearConnector_ConnectOptions,
      expectedAccountId?: string | null
    ) => Promise<NearWalletBase>
  >(async () => {
    throw new Error('Wallet is still loading. Try again in a moment.');
  });
  const network = ACTIVE_NEAR_NETWORK;

  const clearSessionFeedback = useCallback(() => {
    setSessionFeedback(null);
  }, []);

  /**
   * Latest Connect / resume — cancel and timeout toasts call this so the
   * action never closes over a stale callback.
   */
  const sessionRetryRef = useRef<() => void>(() => {});

  const sessionRecoverFeedback = useCallback(
    (type: 'info' | 'error', msg: string): TransactionFeedback => ({
      type,
      msg,
      actionLabel: txToastSession.tryAgain,
      onAction: () => sessionRetryRef.current(),
    }),
    []
  );

  const showSessionPending = useCallback(
    (phase: 'setup' | 'wallet' | 'confirming') => {
      setSessionFeedback(sessionPendingFeedback(phase));
    },
    []
  );

  const finishSessionFeedback = useCallback(
    (ready: boolean) => {
      commitSocialSession(ready);
      if (ready) {
        invalidateAppSocialSessionCache();
        setSessionFeedback({
          type: 'success',
          msg: txToastSession.ready,
        });
        return;
      }
      setSessionFeedback(null);
    },
    [commitSocialSession]
  );

  const ensureSocialSession = useCallback(
    async (nextAccountId: string): Promise<boolean> => {
      const connector = connectorRef.current;
      if (!connector) return false;

      if (
        bootstrapPromiseRef.current &&
        bootstrappingAccountRef.current === nextAccountId
      ) {
        return bootstrapPromiseRef.current;
      }

      const run = (async (): Promise<boolean> => {
        setIsBootstrappingSession(true);
        let prompted = false;
        try {
          const ready = await bootstrapAppSocialSession(
            nextAccountId,
            (options) =>
              connectForAcceptedAccountRef.current(options, nextAccountId),
            {
              onFunding: () => {
                prompted = true;
                showSessionPending('setup');
              },
              onWalletPrompt: () => {
                prompted = true;
                showSessionPending('wallet');
              },
              onConfirming: () => {
                prompted = true;
                showSessionPending('confirming');
              },
            }
          );
          if (prompted) {
            finishSessionFeedback(ready);
          } else {
            const applied = commitSocialSession(ready, nextAccountId);
            if (applied) invalidateAppSocialSessionCache();
            return applied;
          }
          return ready;
        } catch (error) {
          if (error instanceof WalletPickerTimeoutError) {
            setSessionFeedback(
              sessionRecoverFeedback('error', txToastSession.timedOut)
            );
            commitSocialSession(false);
            throw error;
          }
          if (error instanceof WalletConnectedReviewError) {
            clearSessionFeedback();
            commitSocialSession(false);
            throw error;
          }
          if (isWalletUserCancellation(error)) {
            // Dismissed the AddKey sheet — info + retry, not a red failure.
            if (prompted) {
              setSessionFeedback(
                sessionRecoverFeedback('info', txToastSession.canceled)
              );
            } else {
              clearSessionFeedback();
            }
          } else {
            console.warn('OnSocial session bootstrap failed', error);
            setSessionFeedback(
              sessionRecoverFeedback('error', txToastSession.failed)
            );
          }
          commitSocialSession(false);
          return false;
        } finally {
          setIsBootstrappingSession(false);
          bootstrapPromiseRef.current = null;
          bootstrappingAccountRef.current = null;
        }
      })();

      bootstrapPromiseRef.current = run;
      bootstrappingAccountRef.current = nextAccountId;
      return run;
    },
    [
      clearSessionFeedback,
      commitSocialSession,
      finishSessionFeedback,
      sessionRecoverFeedback,
      showSessionPending,
    ]
  );

  /** Page-load / reconnect — restore only, never open AddKey. */
  const restoreSocialSessionQuietly = useCallback(
    async (nextAccountId: string): Promise<boolean> => {
      quietRestoreInflightRef.current += 1;
      setIsRestoringSession(true);
      try {
        const session = await restoreAppSocialSession(nextAccountId);
        const ready = commitSocialSession(Boolean(session), nextAccountId);
        if (ready) {
          invalidateAppSocialSessionCache();
        }
        return ready;
      } catch (error) {
        if (!isWalletUserCancellation(error)) {
          console.warn('OnSocial session restore failed', error);
        }
        // A later key check can fail while the local session is still good.
        // Dropping it here puts Messages on Allow access mid-thread.
        if (
          hasSocialSessionRef.current &&
          sameWalletAccount(socialSessionAccountIdRef.current, nextAccountId)
        ) {
          return true;
        }
        commitSocialSession(false);
        return false;
      } finally {
        quietRestoreInflightRef.current -= 1;
        if (quietRestoreInflightRef.current === 0) {
          setIsRestoringSession(false);
        }
      }
    },
    [commitSocialSession]
  );

  const walletInitCancelledRef = useRef(false);
  const walletRestoreStartedRef = useRef(false);

  const finishWalletInit = useCallback(() => {
    if (walletInitCancelledRef.current) return;
    walletInitDoneRef.current = true;
    setIsLoading(false);
  }, []);

  const restoreConnectedWallet = useCallback(
    (connector: NearConnector) => {
      if (walletRestoreStartedRef.current || walletInitDoneRef.current) return;
      walletRestoreStartedRef.current = true;
      let restoreSettled = false;
      const timeoutId = globalThis.setTimeout(() => {
        if (!restoreSettled) finishWalletInit();
      }, WALLET_RESTORE_TIMEOUT_MS);

      void (async () => {
        try {
          const { wallet: connectedWallet, accounts } =
            await connector.getConnectedWallet();
          if (!walletInitCancelledRef.current) {
            const nextAccountId = pickRestoredAccountId(
              accounts,
              readStoredWalletAccountId()
            );
            acceptedWalletRef.current = nextAccountId ? connectedWallet : null;
            setWallet(nextAccountId ? connectedWallet : null);
            setAccountId(nextAccountId);
            resolvedAccountIdRef.current = nextAccountId;
            writeStoredWalletAccountId(nextAccountId);
            if (nextAccountId) {
              void restoreSocialSessionQuietly(nextAccountId);
            }
          }
        } catch {
          // not signed in
        } finally {
          restoreSettled = true;
          globalThis.clearTimeout(timeoutId);
          finishWalletInit();
        }
      })();
    },
    [finishWalletInit, restoreSocialSessionQuietly]
  );

  const ensureWalletConnector = useCallback(
    (options?: { restore?: boolean }): NearConnector => {
      if (connectorRef.current) {
        if (options?.restore !== false) {
          restoreConnectedWallet(connectorRef.current);
        }
        return connectorRef.current;
      }
      const connector = new NearConnector({
        network,
        footerBranding: {
          heading: 'OnSocial',
          link: 'https://onsocial.id',
          linkText: 'onsocial.id',
        },
      });
      connectorRef.current = connector;

      connector.on('wallet:signIn', (event) => {
        if (unsettledAppConnects > 0) return;
        if (pickerAttemptRef.current) return;
        const accepted = acceptedWalletRef.current;
        if (accepted && event.wallet && event.wallet !== accepted) return;
        const nextAccountId = event.accounts[0]?.accountId ?? null;
        const previousAccountId = resolvedAccountIdRef.current;
        acceptedWalletRef.current = event.wallet ?? null;
        setWallet(nextAccountId ? event.wallet : null);
        setAccountId(nextAccountId);
        resolvedAccountIdRef.current = nextAccountId;
        writeStoredWalletAccountId(nextAccountId);
        dropSocialSessionOnAccountChange(previousAccountId, nextAccountId);
        if (nextAccountId) {
          // Explicit connect/Allow owns AddKey. Sign-in from refresh must not.
          if (bootstrappingAccountRef.current === nextAccountId) return;
          void restoreSocialSessionQuietly(nextAccountId);
        } else {
          commitSocialSession(false);
        }
      });

      connector.on('wallet:signOut', () => {
        const previousAccountId = resolvedAccountIdRef.current;
        acceptedWalletRef.current = null;
        setWallet(null);
        setAccountId(null);
        resolvedAccountIdRef.current = null;
        commitSocialSession(false);
        writeStoredWalletAccountId(null);
        invalidateAppSocialSessionCache();
        if (previousAccountId) clearStoredPendingSessionKey(previousAccountId);
      });

      if (options?.restore === false) {
        walletInitDoneRef.current = true;
        setIsLoading(false);
        return connector;
      }

      restoreConnectedWallet(connector);
      return connector;
    },
    [
      commitSocialSession,
      dropSocialSessionOnAccountChange,
      network,
      restoreConnectedWallet,
      restoreSocialSessionQuietly,
    ]
  );

  useEffect(() => {
    walletInitCancelledRef.current = false;
    if (!walletInitDoneRef.current) {
      walletRestoreStartedRef.current = false;
    }
    const e2eAccount = readE2eWalletAccountId();
    if (e2eAccount) {
      walletInitDoneRef.current = true;
      setAccountId(e2eAccount);
      resolvedAccountIdRef.current = e2eAccount;
      setIsLoading(false);
      bindViewerScopedDrafts(e2eAccount);
      if (readE2eAuthSessionEnabled()) {
        void restoreSocialSessionQuietly(e2eAccount);
      }
      return () => {
        walletInitCancelledRef.current = true;
      };
    }

    ensureWalletConnector({ restore: true });

    return () => {
      walletInitCancelledRef.current = true;
    };
  }, [
    commitSocialSession,
    ensureWalletConnector,
    network,
    restoreSocialSessionQuietly,
  ]);

  const previousViewerRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // Hydration renders no account. Read the remembered one so a reload is
    // not treated as a switch that drops this tab's saved screens.
    const next =
      liveAccountId === undefined
        ? (readE2eWalletAccountId() ?? readStoredWalletAccountId())
        : liveAccountId;
    bindViewerScopedDrafts(next);
    const prev = previousViewerRef.current;
    if (prev === undefined) {
      previousViewerRef.current = next;
      return;
    }
    if (
      (prev ?? null) === (next ?? null) ||
      (prev && next && sameWalletAccount(prev, next))
    ) {
      previousViewerRef.current = next;
      return;
    }
    previousViewerRef.current = next;
    dropSocialSessionOnAccountChange(prev, next);
    if (prev) clearAppGatewayAuth(prev);
    try {
      void Promise.resolve(
        resetViewerScopedClientState({
          previousAccountId: prev,
          nextAccountId: next,
        })
      ).catch(() => {
        // Viewer change still finishes if the face store cannot be cleared.
      });
    } catch {
      // A sync throw, including an IndexedDB getter, must not break the effect.
    }
  }, [dropSocialSessionOnAccountChange, liveAccountId, resolvedAccountId]);

  const openPicker = useCallback(
    async (
      preferredAccountId: string | null,
      options?: Parameters<NearConnector['connect']>[0]
    ): Promise<{ wallet: NearWalletBase; accountId: string }> => {
      for (;;) {
        const current = pickerAttemptRef.current;
        if (
          current &&
          sameWalletAccount(current.preferredAccountId, preferredAccountId)
        ) {
          return current.promise;
        }
        if (current) {
          // Cancel / timeout of the open sheet settles waiters too — do not
          // quietly open a second, unchecked picker behind the same dismiss.
          try {
            await current.promise;
          } catch (error) {
            if (isWalletUserCancellation(error)) throw error;
          }
          continue;
        }

        const connector =
          connectorRef.current ??
          (readE2eWalletAccountId()
            ? null
            : ensureWalletConnector({ restore: true }));
        if (!connector) {
          throw new Error('Wallet is still loading. Try again in a moment.');
        }
        if (pickerAttemptRef.current) continue;

        const abandoned = abandonedSwitchRef.current;
        if (abandoned) {
          abandonedSwitchRef.current = null;
          abandoned.attempt.settleAbandoned(true);
        }
        const generation = ++pickerGenerationRef.current;
        const settleAbandonedSwitch = () => {
          const pending = abandonedSwitchRef.current;
          if (pending?.generation !== generation) return false;
          abandonedSwitchRef.current = null;
          pending.attempt.settleAbandoned(false);
          return true;
        };
        let timedOut = false;
        let resolvePromise: (value: {
          wallet: NearWalletBase;
          accountId: string;
        }) => void = () => {};
        let rejectPromise: (reason?: unknown) => void = () => {};
        const promise = new Promise<{
          wallet: NearWalletBase;
          accountId: string;
        }>((resolve, reject) => {
          resolvePromise = resolve;
          rejectPromise = reject;
        });
        const attempt = { preferredAccountId, promise, generation };
        pickerAttemptRef.current = attempt;

        const active =
          typeof document !== 'undefined' &&
          typeof HTMLElement !== 'undefined' &&
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const stopPickerFocus = watchOpenWalletPickerFocus(
          undefined,
          active && active !== document.body ? active : pickerOpenerRef.current
        );
        const timer = setTimeout(() => {
          timedOut = true;
          if (pickerAttemptRef.current === attempt) {
            pickerAttemptRef.current = null;
          }
          if (pickerGenerationRef.current === generation) {
            setSessionFeedback(
              sessionRecoverFeedback('error', txToastSession.timedOut)
            );
          }
          stopPickerFocus();
          rejectPromise(new WalletPickerTimeoutError(txToastSession.timedOut));
        }, WALLET_PICKER_TIMEOUT_MS);
        void takeConnectedAccount(
          connector,
          network,
          preferredAccountId,
          options,
          () => pickerGenerationRef.current !== generation
        )
          .then(
            (value) => {
              clearTimeout(timer);
              if (settleAbandonedSwitch()) return;
              if (pickerGenerationRef.current !== generation || !value) return;
              if (timedOut) {
                // Attempt is dead. Late match adopts quietly; anything else
                // announces "Now using @y" and drops the leftover pending key.
                const matchesPreferred = sameWalletAccount(
                  preferredAccountId,
                  value.accountId
                );
                if (preferredAccountId && !matchesPreferred) {
                  clearStoredPendingSessionKey(preferredAccountId);
                }
                acceptedWalletRef.current = value.wallet;
                setWallet(value.wallet);
                setAccountId(value.accountId);
                writeStoredWalletAccountId(value.accountId);
                if (preferredAccountId && matchesPreferred) {
                  setSessionFeedback((notice) =>
                    notice?.msg === txToastSession.timedOut ? null : notice
                  );
                  void restoreSocialSessionQuietly(value.accountId);
                  return;
                }
                setSessionFeedback({
                  type: 'info',
                  ...walletMismatchInfoMessage(
                    value.accountId,
                    preferredAccountId ? 'Connect' : 'Switch'
                  ),
                });
                return;
              }
              acceptedWalletRef.current = value.wallet;
              resolvePromise(value);
            },
            (error) => {
              clearTimeout(timer);
              if (settleAbandonedSwitch()) return;
              if (pickerGenerationRef.current !== generation || timedOut)
                return;
              rejectPromise(error);
            }
          )
          .finally(stopPickerFocus);

        void promise
          .finally(() => {
            if (pickerAttemptRef.current === attempt) {
              pickerAttemptRef.current = null;
            }
          })
          .catch(() => undefined);
        return promise;
      }
    },
    [
      ensureWalletConnector,
      network,
      restoreSocialSessionQuietly,
      sessionRecoverFeedback,
    ]
  );

  const connectForAcceptedAccount = useCallback(
    async (
      options?: NearConnector_ConnectOptions,
      expectedAccountId?: string | null
    ): Promise<NearWalletBase> => {
      const resolvedAccountId = resolvedAccountIdRef.current;
      const preferredAccountId =
        expectedAccountId ?? resolvedAccountId ?? readStoredWalletAccountId();
      const previousWallet = acceptedWalletRef.current;
      const { wallet, accountId: pickedAccountId } = await openPicker(
        preferredAccountId,
        options
      );
      if (
        preferredAccountId &&
        !sameWalletAccount(preferredAccountId, pickedAccountId)
      ) {
        acceptedWalletRef.current = previousWallet;
        throw new WalletConnectedReviewError(pickedAccountId);
      }
      acceptedWalletRef.current = wallet;
      setWallet(wallet);
      if (!preferredAccountId) {
        setAccountId(pickedAccountId);
        writeStoredWalletAccountId(pickedAccountId);
      }
      return wallet;
    },
    [openPicker]
  );
  connectForAcceptedAccountRef.current = connectForAcceptedAccount;

  /**
   * Create-wallet / hung picker: sign-in may land while connect() rejects as
   * cancel or timeout. Quiet restore alone would leave them connected with no
   * session key — continue AddKey for that account when the wallet is signed in.
   */
  const finishSessionAfterSignedInConnect =
    useCallback(async (): Promise<boolean> => {
      const connector = connectorRef.current;
      if (!connector) return false;
      try {
        const { wallet: connectedWallet, accounts } =
          await connector.getConnectedWallet();
        const nextAccountId = pickRestoredAccountId(
          accounts,
          readStoredWalletAccountId()
        );
        if (!connectedWallet || !nextAccountId) return false;
        acceptedWalletRef.current = connectedWallet;
        setWallet(connectedWallet);
        setAccountId(nextAccountId);
        writeStoredWalletAccountId(nextAccountId);
        if (await restoreAppSocialSession(nextAccountId)) {
          finishSessionFeedback(true);
          return true;
        }
        await ensureSocialSession(nextAccountId);
        return true;
      } catch {
        return false;
      }
    }, [ensureSocialSession, finishSessionFeedback]);

  const connect = useCallback(async () => {
    const resolvedAccountId = resolvedAccountIdRef.current;
    if (!connectorRef.current) {
      if (readE2eWalletAccountId()) return;
      ensureWalletConnector({ restore: true });
    }
    const connector = connectorRef.current;
    if (!connector) return;
    if (connectPromiseRef.current) {
      await connectPromiseRef.current;
      return;
    }

    pickerOpenerRef.current =
      typeof document !== 'undefined' &&
      typeof HTMLElement !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    setIsConnecting(true);
    try {
      // Already signed in — resume session instead of reopening the picker.
      try {
        const { wallet: connectedWallet, accounts } =
          await connector.getConnectedWallet();
        const nextAccountId = pickRestoredAccountId(
          accounts,
          resolvedAccountId ?? readStoredWalletAccountId()
        );
        if (connectedWallet && nextAccountId) {
          acceptedWalletRef.current = connectedWallet;
          setWallet(connectedWallet);
          setAccountId(nextAccountId);
          writeStoredWalletAccountId(nextAccountId);
          await ensureSocialSession(nextAccountId);
          return;
        }
      } catch {
        // fall through to fresh connect
      }

      const storedHint = readStoredWalletAccountId();
      const connectPromise = (async () => {
        const bundled = await resolveBundledAppConnect(storedHint, false);
        if (bundled) {
          setIsBootstrappingSession(true);
          showSessionPending('wallet');
        }

        try {
          // Always pass this attempt's options. Joiners share the in-flight
          // promise; openPicker ignores a second options bag on join.
          const { wallet: connectedWallet, accountId: nextAccountId } =
            await openPicker(storedHint, bundled?.options ?? {});

          acceptedWalletRef.current = connectedWallet;
          setWallet(connectedWallet);
          setAccountId(nextAccountId);
          writeStoredWalletAccountId(nextAccountId);

          if (bundled && nextAccountId === storedHint) {
            showSessionPending('confirming');
            await completeAppSessionAfterConnect(
              nextAccountId,
              bundled.pendingSessionKey
            );
            const session = await restoreAppSocialSession(nextAccountId);
            finishSessionFeedback(Boolean(session));
            return;
          }

          // Mid-setup account change — drop the gas key for the account we left.
          if (bundled && storedHint) {
            clearStoredPendingSessionKey(storedHint);
          }

          await ensureSocialSession(nextAccountId);
        } catch (error) {
          let caught = error;
          if (
            bundled &&
            storedHint &&
            sessionKeyTypeFromPublicKey(bundled.pendingSessionKey.publicKey) ===
              'ml-dsa-65' &&
            isMlDsaKeyRejected(caught)
          ) {
            rememberMlDsaKeyRejected(storedHint);
            try {
              const ed25519Key = await loadOrCreatePendingSessionKey(
                storedHint,
                'ed25519'
              );
              const allowanceYocto =
                await resolveAppSessionKeyAllowanceYocto(storedHint);
              const options = appSessionConnectOptions(
                ed25519Key,
                allowanceYocto
              );
              const { wallet: connectedWallet, accountId: nextAccountId } =
                await openPicker(storedHint, options ?? {});
              acceptedWalletRef.current = connectedWallet;
              setWallet(connectedWallet);
              setAccountId(nextAccountId);
              writeStoredWalletAccountId(nextAccountId);
              if (nextAccountId === storedHint) {
                showSessionPending('confirming');
                await completeAppSessionAfterConnect(nextAccountId, ed25519Key);
                const session = await restoreAppSocialSession(nextAccountId);
                finishSessionFeedback(Boolean(session));
              } else {
                clearStoredPendingSessionKey(storedHint);
                await ensureSocialSession(nextAccountId);
              }
              return;
            } catch (retryError) {
              caught = retryError;
            }
          }
          if (
            bundled &&
            storedHint &&
            isEd25519FunctionCallKeyRejected(caught)
          ) {
            rememberWalletDirectSigning(storedHint);
            try {
              const { wallet: connectedWallet, accountId: nextAccountId } =
                await openPicker(storedHint, {});
              acceptedWalletRef.current = connectedWallet;
              setWallet(connectedWallet);
              setAccountId(nextAccountId);
              writeStoredWalletAccountId(nextAccountId);
              commitSocialSession(false);
              clearSessionFeedback();
              return;
            } catch (retryError) {
              caught = retryError;
            }
          }
          if (caught instanceof WalletPickerTimeoutError) {
            const continued = await finishSessionAfterSignedInConnect();
            if (!continued) {
              setSessionFeedback(
                sessionRecoverFeedback('error', txToastSession.timedOut)
              );
            }
            return;
          }
          if (caught instanceof WalletConnectedReviewError) {
            clearSessionFeedback();
            return;
          }
          if (bundled) {
            if (isWalletUserCancellation(caught)) {
              setSessionFeedback(
                sessionRecoverFeedback('info', txToastSession.canceled)
              );
            } else if (
              !(
                caught instanceof Error &&
                caught.message.startsWith('Select a wallet account')
              )
            ) {
              console.warn('OnSocial session bootstrap failed', caught);
              setSessionFeedback(
                sessionRecoverFeedback('error', txToastSession.failed)
              );
            } else {
              clearSessionFeedback();
            }
          } else if (isWalletUserCancellation(caught)) {
            clearSessionFeedback();
          }
          if (isWalletUserCancellation(caught)) {
            // Create approve + dismiss: wallet signed in, connect rejected — open AddKey.
            await finishSessionAfterSignedInConnect();
            return;
          }
          throw caught;
        } finally {
          if (bundled) setIsBootstrappingSession(false);
        }
      })().finally(() => {
        connectPromiseRef.current = null;
      });

      connectPromiseRef.current = connectPromise;
      await connectPromise;
    } finally {
      setIsConnecting(false);
    }
  }, [
    clearSessionFeedback,
    commitSocialSession,
    ensureSocialSession,
    ensureWalletConnector,
    finishSessionAfterSignedInConnect,
    finishSessionFeedback,
    openPicker,
    sessionRecoverFeedback,
    showSessionPending,
  ]);

  const disconnect = useCallback(async () => {
    const resolvedAccountId = resolvedAccountIdRef.current;
    const previousAccountId = resolvedAccountId;
    clearE2eWalletAccountId();
    abandonedSwitchRef.current?.attempt.settleAbandoned(true);
    abandonedSwitchRef.current = null;
    const connector = connectorRef.current;
    try {
      if (connector) {
        await connector.disconnect();
      }
    } finally {
      // Local sign-out still has to run when the connector throws
      // (`No accounts found` after a cancelled Switch).
      acceptedWalletRef.current = null;
      setWallet(null);
      setAccountId(null);
      resolvedAccountIdRef.current = null;
      commitSocialSession(false);
      writeStoredWalletAccountId(null);
      invalidateAppSocialSessionCache();
      clearAppGatewayAuth(previousAccountId);
      if (previousAccountId) clearStoredPendingSessionKey(previousAccountId);
      try {
        await resetViewerScopedClientState({
          previousAccountId,
          nextAccountId: null,
        });
      } catch {
        // Sign-out still finishes if the face store cannot be cleared.
      }
      clearSessionFeedback();
    }
  }, [clearSessionFeedback, commitSocialSession]);

  const switchWallet = useCallback(async () => {
    const resolvedAccountId = resolvedAccountIdRef.current;
    if (!connectorRef.current) {
      if (!readE2eWalletAccountId()) return;
      ensureWalletConnector({ restore: false });
    }
    const connector = connectorRef.current;
    if (!connector) return;
    if (connectPromiseRef.current) {
      await connectPromiseRef.current;
      return;
    }

    const connectPromise = (async () => {
      clearSessionFeedback();
      abandonedSwitchRef.current?.attempt.settleAbandoned(true);
      abandonedSwitchRef.current = null;
      const previousWallet = acceptedWalletRef.current;
      const attempt = await beginWalletSwitch(connector, previousWallet);
      let picked: { wallet: NearWalletBase; accountId: string };
      try {
        picked = await openPicker(null, {});
      } catch (error) {
        acceptedWalletRef.current = previousWallet;
        if (error instanceof WalletPickerTimeoutError) {
          attempt.rollback({ abandoned: true });
          abandonedSwitchRef.current = {
            generation: pickerGenerationRef.current,
            attempt,
          };
          // Switch is not session setup — don't offer Connect/resume retry.
          setSessionFeedback({
            type: 'error',
            msg: txToastSession.timedOut,
          });
          return;
        }
        attempt.rollback();
        if (
          error instanceof WalletConnectedReviewError ||
          isWalletUserCancellation(error)
        ) {
          clearSessionFeedback();
          return;
        }
        throw error;
      }
      const { wallet: connectedWallet, accountId: nextAccountId } = picked;
      await attempt.commit(connectedWallet);

      const previousAccountId = resolvedAccountId;
      acceptedWalletRef.current = connectedWallet;
      setWallet(connectedWallet);
      setAccountId(nextAccountId);
      resolvedAccountIdRef.current = nextAccountId;
      writeStoredWalletAccountId(nextAccountId);
      clearE2eWalletAccountId();
      dropSocialSessionOnAccountChange(previousAccountId, nextAccountId);
      if (
        previousAccountId &&
        previousAccountId.toLowerCase() !== nextAccountId.toLowerCase()
      ) {
        clearAppGatewayAuth(previousAccountId);
        resetViewerScopedClientState({
          previousAccountId,
          nextAccountId,
        });
      }
      try {
        await ensureSocialSession(nextAccountId);
      } catch (error) {
        // The new account stays connected; session setup already reported.
        if (
          error instanceof WalletPickerTimeoutError ||
          error instanceof WalletConnectedReviewError
        ) {
          return;
        }
        throw error;
      }
    })().finally(() => {
      connectPromiseRef.current = null;
    });

    connectPromiseRef.current = connectPromise;
    await connectPromise;
  }, [
    clearSessionFeedback,
    dropSocialSessionOnAccountChange,
    ensureSocialSession,
    ensureWalletConnector,
    openPicker,
  ]);

  const clearSocialSessionLocal = useCallback(() => {
    const resolvedAccountId = resolvedAccountIdRef.current;
    commitSocialSession(false);
    invalidateAppSocialSessionCache();
    clearAppGatewayAuth(resolvedAccountId);
  }, [commitSocialSession]);

  const getSigningWallet = useCallback(
    async (opts?: {
      reviewAfterPicker?: boolean;
      keepPreferredAccount?: boolean;
    }): Promise<SigningWallet> => {
      const e2eAccount = readE2eWalletAccountId();
      if (e2eAccount) {
        if (readE2eMockSignerEnabled() || readE2eAuthSessionEnabled()) {
          return {
            wallet: createE2eMockWallet(e2eAccount),
            accountId: e2eAccount,
          };
        }
        throw new Error('Wallet is still loading. Try again in a moment.');
      }

      const connector =
        connectorRef.current ??
        (readE2eWalletAccountId()
          ? null
          : ensureWalletConnector({ restore: true }));
      if (!connector) {
        throw new Error('Wallet is still loading. Try again in a moment.');
      }

      // A call that started during restore still throws, even if restore
      // finishes while this attempt is waiting.
      const initDone = walletInitDoneRef.current;
      const resolvedAccountId = resolvedAccountIdRef.current;
      const preferredAccountId =
        resolvedAccountId ?? readStoredWalletAccountId();

      try {
        const { wallet: connectedWallet, accounts } =
          await connector.getConnectedWallet();
        const pickedAccountId = pickRestoredAccountId(
          accounts,
          preferredAccountId
        );
        if (connectedWallet && pickedAccountId) {
          const mismatched = Boolean(
            preferredAccountId &&
              !sameWalletAccount(preferredAccountId, pickedAccountId)
          );
          if (mismatched && opts?.keepPreferredAccount) {
            throw new WalletConnectedReviewError(pickedAccountId);
          }
          acceptedWalletRef.current = connectedWallet;
          setWallet(connectedWallet);
          setAccountId(pickedAccountId);
          resolvedAccountIdRef.current = pickedAccountId;
          writeStoredWalletAccountId(pickedAccountId);
          if (mismatched) {
            dropSocialSessionOnAccountChange(
              preferredAccountId,
              pickedAccountId
            );
            throw new WalletConnectedReviewError(pickedAccountId);
          }
          return { wallet: connectedWallet, accountId: pickedAccountId };
        }
      } catch (error) {
        if (error instanceof WalletConnectedReviewError) throw error;
        if (!initDone) {
          throw new Error('Wallet is still loading. Try again in a moment.');
        }
      }

      const { wallet: connectedWallet, accountId: pickedAccountId } =
        await openPicker(preferredAccountId);
      const mismatched = Boolean(
        preferredAccountId &&
          !sameWalletAccount(preferredAccountId, pickedAccountId)
      );
      if (mismatched && opts?.keepPreferredAccount) {
        throw new WalletConnectedReviewError(pickedAccountId);
      }
      acceptedWalletRef.current = connectedWallet;
      setWallet(connectedWallet);
      setAccountId(pickedAccountId);
      resolvedAccountIdRef.current = pickedAccountId;
      writeStoredWalletAccountId(pickedAccountId);
      if (opts?.reviewAfterPicker || mismatched) {
        if (mismatched) {
          dropSocialSessionOnAccountChange(preferredAccountId, pickedAccountId);
        }
        throw new WalletConnectedReviewError(pickedAccountId);
      }
      return { wallet: connectedWallet, accountId: pickedAccountId };
    },
    [dropSocialSessionOnAccountChange, ensureWalletConnector, openPicker]
  );

  const resumeSocialSession = useCallback(
    async (options?: {
      renewIfExpired?: boolean;
      bootstrapIfMissing?: boolean;
    }): Promise<boolean> => {
      const renewIfExpired = options?.renewIfExpired !== false;
      const bootstrapIfMissing = options?.bootstrapIfMissing !== false;
      const resolvedAccountId = resolvedAccountIdRef.current;
      const nextAccountId = resolvedAccountId ?? readStoredWalletAccountId();
      if (!nextAccountId) return false;
      try {
        // Fast path: local session still valid — avoid reopening the wallet.
        if (await restoreAppSocialSession(nextAccountId)) {
          const ready = commitSocialSession(true, nextAccountId);
          if (ready) invalidateAppSocialSessionCache();
          return ready;
        }
      } catch (error) {
        if (!isWalletUserCancellation(error)) {
          console.warn('OnSocial session restore failed', error);
        }
        // Fall through when restore cannot verify.
      }

      if (renewIfExpired) {
        try {
          if (
            (await getAppSocialSessionLifecycle(nextAccountId)) === 'expired'
          ) {
            setIsBootstrappingSession(true);
            try {
              if (!connectorRef.current) return false;
              const ready = await renewAppSocialSession({
                accountId: nextAccountId,
                connectWithOptions: (options) =>
                  connectForAcceptedAccount(options, nextAccountId),
              });
              commitSocialSession(ready, nextAccountId);
              if (ready) {
                invalidateAppSocialSessionCache();
              }
              return ready;
            } finally {
              setIsBootstrappingSession(false);
            }
          }
        } catch (error) {
          if (error instanceof WalletConnectedReviewError) {
            commitSocialSession(false);
            throw error;
          }
          if (isWalletUserCancellation(error)) {
            setSessionFeedback(
              sessionRecoverFeedback('info', txToastSession.canceled)
            );
          } else {
            console.warn('OnSocial session renew failed', error);
            setSessionFeedback(
              sessionRecoverFeedback('error', txToastSession.failed)
            );
          }
          commitSocialSession(false);
          return false;
        }
      }

      if (!bootstrapIfMissing) {
        commitSocialSession(false);
        return false;
      }

      return ensureSocialSession(nextAccountId);
    },
    [
      commitSocialSession,
      connectForAcceptedAccount,
      ensureSocialSession,
      sessionRecoverFeedback,
    ]
  );

  const connectWithOptions = useCallback(
    (options: NearConnector_ConnectOptions) =>
      connectForAcceptedAccount(options),
    [connectForAcceptedAccount]
  );

  sessionRetryRef.current = () => {
    clearSessionFeedback();
    if (resolvedAccountId ?? readStoredWalletAccountId()) {
      void resumeSocialSession();
      return;
    }
    void connect();
  };

  const state = useMemo<AppWalletState>(
    () => ({
      accountId: resolvedAccountId,
      isConnected: Boolean(resolvedAccountId),
      isLoading,
      hasSocialSession:
        hasSocialSession &&
        sameWalletAccount(socialSessionAccountId, resolvedAccountId),
      isBootstrappingSession,
      isRestoringSession,
      isConnecting,
      sessionFeedback,
    }),
    [
      hasSocialSession,
      isBootstrappingSession,
      isConnecting,
      isLoading,
      isRestoringSession,
      resolvedAccountId,
      sessionFeedback,
      socialSessionAccountId,
    ]
  );

  const actions = useMemo<AppWalletActions>(
    () => ({
      clearSessionFeedback,
      connect,
      resumeSocialSession,
      clearSocialSessionLocal,
      switchWallet,
      disconnect,
      getSigningWallet,
      connectWithOptions,
    }),
    [
      clearSessionFeedback,
      clearSocialSessionLocal,
      connect,
      connectWithOptions,
      disconnect,
      getSigningWallet,
      resumeSocialSession,
      switchWallet,
    ]
  );

  return (
    <AppWalletStateContext.Provider value={state}>
      <AppWalletActionsContext.Provider value={actions}>
        {children}
      </AppWalletActionsContext.Provider>
    </AppWalletStateContext.Provider>
  );
}
