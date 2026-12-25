/**
 * This browser's Web Push seat: its subscription, sign-out unbind, and the
 * app icon badge. The gateway binds each endpoint to one account.
 */

const REGISTRATION_WAIT_MS = 5_000;

export type PushSubscriptionKeys = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export function webPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * The app worker registers after `load` in production only, so `ready` can
 * wait forever. Give a fresh page a few seconds, then stop.
 */
export async function webPushRegistration(options?: {
  wait?: boolean;
}): Promise<ServiceWorkerRegistration | null> {
  if (!webPushSupported()) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing || !options?.wait) return existing ?? null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), REGISTRATION_WAIT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  try {
    const registration = await webPushRegistration();
    return (await registration?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return globalThis
    .btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function base64UrlToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = globalThis.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function pushSubscriptionKeys(
  subscription: PushSubscription
): PushSubscriptionKeys | null {
  const json = subscription.toJSON();
  const key = (name: 'p256dh' | 'auth') => {
    const fromJson = json.keys?.[name];
    if (fromJson) return fromJson;
    const raw = subscription.getKey(name);
    return raw ? bufferToBase64Url(raw) : null;
  };
  const p256dh = key('p256dh');
  const auth = key('auth');
  if (!json.endpoint || !p256dh || !auth) return null;
  return { endpoint: json.endpoint, p256dh, auth };
}

/**
 * Sign-out and account switch drop this browser's subscription. The gateway
 * deletes the dead endpoint on its next send, so the old account stops
 * alerting here without needing its session.
 */
export async function unbindWebPushDevice(): Promise<void> {
  const subscription = await currentPushSubscription();
  await subscription?.unsubscribe().catch(() => false);
  syncAppBadge(0);
}

/** The installed app icon mirrors the Activity pip. */
export function syncAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const badge = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  const write =
    count > 0 ? badge.setAppBadge?.(count) : badge.clearAppBadge?.();
  void write?.catch(() => undefined);
}
