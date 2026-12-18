'use client';

/**
 * Soft-polls first-party notification unread (excludes mailbox DMs and the
 * viewer's own boost/collect taps — toast + wallet / boost sheet confirm those).
 * Mount once under wallet providers.
 *
 * In-app awareness is the Activity dock unread pip only — do not toast on unread
 * rises. Action toasts (Collect, Boost, txs) own the global toast slot; a "New
 * activity" toast would clobber them. Background alerts stay on Web Push.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  ensureAppGatewayAuth,
  getCachedAppGatewayAuth,
} from '@/lib/app-gateway-auth';
import { ACTIVITY_EXCLUDE_TYPE } from '@/lib/notification-display';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';

const POLL_MS = 20_000;
/** Mailbox badge owns DMs — keep activity count free of double-count. */
const EXCLUDE_TYPE = ACTIVITY_EXCLUDE_TYPE;

let globalUnread = 0;
const listeners = new Set<() => void>();
let refreshBridge: (() => Promise<void>) | null = null;

function publishUnread(count: number) {
  if (globalUnread === count) return;
  globalUnread = count;
  for (const listener of listeners) listener();
}

function subscribeUnread(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getUnreadSnapshot(): number {
  return globalUnread;
}

interface NotificationsContextValue {
  unread: number;
  refresh: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null
);

export function useNotificationsUnreadCount(): number {
  const fromContext = useContext(NotificationsContext)?.unread;
  const fromStore = useSyncExternalStore(
    subscribeUnread,
    getUnreadSnapshot,
    () => 0
  );
  return fromContext ?? fromStore;
}

/** Trigger an immediate unread refresh (e.g. after markRead). */
export function requestNotificationsUnreadRefresh(): void {
  void refreshBridge?.();
}

export function NotificationsHost({ children }: { children?: ReactNode }) {
  const { accountId, isConnected, hasSocialSession } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const unread = useSyncExternalStore(
    subscribeUnread,
    getUnreadSnapshot,
    () => 0
  );
  const previousAccountRef = useRef<string | null>(null);
  const refreshGenRef = useRef(0);
  const refreshFlightRef = useRef<Promise<void> | null>(null);
  const refreshAgainRef = useRef(false);

  useEffect(() => {
    const nextAccount = accountId?.trim().toLowerCase() || null;
    if (previousAccountRef.current !== nextAccount) {
      previousAccountRef.current = nextAccount;
      publishUnread(0);
      refreshGenRef.current += 1;
    }
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (refreshFlightRef.current) {
      refreshAgainRef.current = true;
      return refreshFlightRef.current;
    }
    const run = (async () => {
      const gen = refreshGenRef.current;
      if (!accountId || !isConnected || !hasSocialSession) {
        if (gen === refreshGenRef.current) publishUnread(0);
        return;
      }
      try {
        const { client, session, wallet, accountId: id } = await getClient();
        if (!session) return;
        let token = getCachedAppGatewayAuth(id);
        if (!token) {
          token = await ensureAppGatewayAuth({
            accountId: id,
            wallet,
            session,
            allowWalletFallback: true,
          });
        }
        client.auth.setToken(token);
        const next = await client.notifications.unreadCount(id, {
          excludeType: EXCLUDE_TYPE,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        });
        if (gen !== refreshGenRef.current) return;
        if (id.trim().toLowerCase() !== accountId.trim().toLowerCase()) return;
        publishUnread(Number.isFinite(next) ? next : 0);
      } catch {
        // Soft poll — ignore transient auth/network errors.
      }
    })();
    refreshFlightRef.current = run;
    try {
      await run;
    } finally {
      if (refreshFlightRef.current === run) refreshFlightRef.current = null;
      if (refreshAgainRef.current) {
        refreshAgainRef.current = false;
        void refresh();
      }
    }
  }, [accountId, getClient, hasSocialSession, isConnected]);

  useEffect(() => {
    refreshBridge = refresh;
    return () => {
      if (refreshBridge === refresh) refreshBridge = null;
    };
  }, [refresh]);

  useEffect(() => {
    const hidden = !shouldRefreshWhileVisible(document.hidden);
    if (!hidden || !isConnected || !hasSocialSession) void refresh();
    if (!isConnected || !hasSocialSession) return;
    const id = window.setInterval(() => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void refresh();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hasSocialSession, isConnected, refresh]);

  const value = useMemo(
    () => ({
      unread,
      refresh,
    }),
    [refresh, unread]
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children ?? null}
    </NotificationsContext.Provider>
  );
}
