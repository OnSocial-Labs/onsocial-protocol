'use client';

/**
 * Web Push for Activity on this device. The gateway binds each browser
 * endpoint to one account, and sign-out drops it (`viewer-scoped-client-state`).
 * Requires the production service worker and VAPID on the gateway.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { navigateAppHref } from '@/lib/profile-place-open';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePwa } from '@/components/providers/pwa-provider';
import { requestNotificationsUnreadRefresh } from '@/components/providers/notifications-host';
import {
  ensureAppGatewayAuth,
  getCachedAppGatewayAuth,
} from '@/lib/app-gateway-auth';
import {
  base64UrlToUint8Array,
  currentPushSubscription,
  pushSubscriptionKeys,
  webPushRegistration,
  webPushSupported,
} from '@/lib/web-push-device';

type PushPermission = NotificationPermission | 'unsupported';

type WebPushContextValue = {
  /** The gateway sends push, and this viewer's status has loaded. */
  configured: boolean;
  supported: boolean;
  /** iPhone and iPad get Web Push only from the Home Screen app. */
  installRequired: boolean;
  permission: PushPermission;
  /** This device gets alerts for the signed-in account. */
  enabled: boolean;
  busy: boolean;
  /** The last turn on or off did not finish. */
  failed: boolean;
  enable: () => Promise<boolean>;
  disable: () => Promise<void>;
};

const WebPushContext = createContext<WebPushContextValue | null>(null);

/** Posted by `public/sw.js` when an alert is tapped while the app is open. */
const PUSH_OPEN_MESSAGE = 'onsocial:push-open';
/** Posted by `public/sw.js` when Mark read is tapped and a page is open. */
const PUSH_MARK_READ_MESSAGE = 'onsocial:push-mark-read';

function readPermission(): PushPermission {
  return webPushSupported() ? Notification.permission : 'unsupported';
}

export function WebPushProvider({ children }: { children: ReactNode }) {
  const { accountId, isConnected, hasSocialSession } = useAppWallet();
  const { getClient, getViewerClient } = useAppOnSocialClient();
  const { isIos, isInstalled } = usePwa();
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<PushPermission>('default');
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const accountRef = useRef(accountId);
  const busyRef = useRef(false);

  useEffect(() => {
    accountRef.current = accountId;
  }, [accountId]);

  useEffect(() => {
    queueMicrotask(() => {
      setSupported(webPushSupported());
      setPermission(readPermission());
    });
  }, []);

  const signedIn = Boolean(accountId && isConnected && hasSocialSession);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    try {
      const viewer = await getViewerClient();
      if (!viewer) return;
      const subscription = await currentPushSubscription();
      const status = await viewer.client.notifications.getPushStatus(
        subscription?.endpoint ?? null
      );
      if (accountRef.current !== accountId) return;
      setConfigured(status.configured);
      setEnabled(Boolean(subscription) && status.deviceEnabled === true);
      setPermission(readPermission());
    } catch {
      if (accountRef.current !== accountId) return;
      setEnabled(false);
    }
  }, [accountId, getViewerClient, signedIn]);

  useEffect(() => {
    queueMicrotask(() => void refresh());
    // Alerts can be allowed or blocked in settings while the app is away.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setPermission(readPermission());
      void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const router = useRouter();
  useEffect(() => {
    if (!webPushSupported()) return;
    const container = navigator.serviceWorker;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: unknown;
        url?: unknown;
        notificationId?: unknown;
      } | null;
      if (
        data?.type === PUSH_MARK_READ_MESSAGE &&
        typeof data.notificationId === 'string' &&
        data.notificationId.trim()
      ) {
        const notificationId = data.notificationId.trim();
        void (async () => {
          const viewer = await getViewerClient();
          const id = accountRef.current;
          if (!viewer || !id) return;
          await viewer.client.notifications.markRead(id, {
            ids: [notificationId],
          });
          requestNotificationsUnreadRefresh();
        })().catch(() => undefined);
        return;
      }
      if (data?.type !== PUSH_OPEN_MESSAGE || typeof data.url !== 'string') {
        return;
      }
      const target = new URL(data.url, window.location.origin);
      if (target.origin !== window.location.origin) return;
      navigateAppHref(
        router,
        `${target.pathname}${target.search}${target.hash}`
      );
    };
    container.addEventListener('message', onMessage);
    return () => container.removeEventListener('message', onMessage);
  }, [getViewerClient, router]);

  const authedClient = useCallback(async () => {
    const { client, session, wallet, accountId: id } = await getClient();
    if (!session) return null;
    const token =
      getCachedAppGatewayAuth(id) ??
      (await ensureAppGatewayAuth({
        accountId: id,
        wallet,
        session,
        allowWalletFallback: true,
      }));
    client.auth.setToken(token);
    return client;
  }, [getClient]);

  const enable = useCallback(async () => {
    if (!webPushSupported() || !accountId || busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    let ok = false;
    let declined = false;
    try {
      const client = await authedClient();
      if (!client) return false;
      const publicKey = await client.notifications.getVapidPublicKey();
      if (!publicKey) {
        setConfigured(false);
        return false;
      }

      const permissionResult = await Notification.requestPermission();
      setPermission(permissionResult);
      if (permissionResult !== 'granted') {
        declined = true;
        return false;
      }

      const registration = await webPushRegistration({ wait: true });
      if (!registration) return false;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(
            publicKey
          ) as BufferSource,
        }));
      const keys = pushSubscriptionKeys(subscription);
      if (!keys) return false;

      await client.notifications.subscribePush({
        ...keys,
        userAgent: navigator.userAgent,
      });
      if (accountRef.current === accountId) setEnabled(true);
      ok = true;
      return true;
    } catch {
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
      // Closing or refusing the browser prompt is a choice, not a failure.
      if (!ok && !declined) setFailed(true);
    }
  }, [accountId, authedClient]);

  const disable = useCallback(async () => {
    if (!accountId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const subscription = await currentPushSubscription();
      if (subscription) {
        const client = await authedClient();
        await client?.notifications
          .unsubscribePush(subscription.endpoint)
          .catch(() => undefined);
        await subscription.unsubscribe();
      }
      if (accountRef.current === accountId) setEnabled(false);
    } catch {
      setFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [accountId, authedClient]);

  // Signed out reads as off without a state write; the next refresh fills it.
  const value = useMemo<WebPushContextValue>(
    () => ({
      configured: signedIn && configured,
      supported,
      installRequired: isIos && !isInstalled && !supported,
      permission,
      enabled: signedIn && enabled,
      busy,
      failed: signedIn && failed,
      enable,
      disable,
    }),
    [
      busy,
      configured,
      disable,
      enable,
      enabled,
      failed,
      isInstalled,
      isIos,
      permission,
      signedIn,
      supported,
    ]
  );

  return (
    <WebPushContext.Provider value={value}>{children}</WebPushContext.Provider>
  );
}

export function useWebPush(): WebPushContextValue {
  const context = useContext(WebPushContext);
  if (!context) {
    throw new Error('useWebPush must be used within a WebPushProvider');
  }
  return context;
}
