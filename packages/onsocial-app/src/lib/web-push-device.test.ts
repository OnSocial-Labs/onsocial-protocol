/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  base64UrlToUint8Array,
  pushSubscriptionKeys,
  syncAppBadge,
  unbindWebPushDevice,
} from '@/lib/web-push-device';

function fakeSubscription(json: PushSubscriptionJSON, raw?: ArrayBuffer) {
  return {
    endpoint: json.endpoint,
    toJSON: () => json,
    getKey: () => raw ?? null,
    unsubscribe: vi.fn(async () => true),
  } as unknown as PushSubscription & { unsubscribe: ReturnType<typeof vi.fn> };
}

function installPush(subscription: PushSubscription | null) {
  Object.defineProperty(window, 'PushManager', {
    configurable: true,
    value: function PushManager() {},
  });
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { permission: 'granted' },
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: { getSubscription: async () => subscription },
      }),
    },
  });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  Reflect.deleteProperty(window, 'PushManager');
  Reflect.deleteProperty(window, 'Notification');
  Reflect.deleteProperty(navigator, 'setAppBadge');
  Reflect.deleteProperty(navigator, 'clearAppBadge');
});

describe('pushSubscriptionKeys', () => {
  it('reads keys from the subscription JSON', () => {
    expect(
      pushSubscriptionKeys(
        fakeSubscription({
          endpoint: 'https://fcm.googleapis.com/fcm/send/a',
          keys: { p256dh: 'pk', auth: 'ak' },
        })
      )
    ).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/a',
      p256dh: 'pk',
      auth: 'ak',
    });
  });

  it('falls back to raw keys as base64url, and refuses a subscription without them', () => {
    const raw = new Uint8Array([251, 255, 0]).buffer;
    expect(
      pushSubscriptionKeys(
        fakeSubscription({ endpoint: 'https://fcm.googleapis.com/x' }, raw)
      )
    ).toEqual({
      endpoint: 'https://fcm.googleapis.com/x',
      p256dh: '-_8A',
      auth: '-_8A',
    });
    expect(
      pushSubscriptionKeys(
        fakeSubscription({ endpoint: 'https://fcm.googleapis.com/x' })
      )
    ).toBeNull();
    expect(Array.from(base64UrlToUint8Array('-_8A'))).toEqual([251, 255, 0]);
  });
});

describe('unbindWebPushDevice', () => {
  it('drops the browser subscription and clears the icon badge', async () => {
    const subscription = fakeSubscription({
      endpoint: 'https://fcm.googleapis.com/x',
    });
    installPush(subscription);
    const clearAppBadge = vi.fn(async () => {});
    Object.assign(navigator, { clearAppBadge });

    await unbindWebPushDevice();

    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
  });

  it('does nothing where the browser has no push', async () => {
    await expect(unbindWebPushDevice()).resolves.toBeUndefined();
  });
});

describe('syncAppBadge', () => {
  it('sets a count and clears at zero', () => {
    const setAppBadge = vi.fn(async () => {});
    const clearAppBadge = vi.fn(async () => {});
    Object.assign(navigator, { setAppBadge, clearAppBadge });
    syncAppBadge(4);
    syncAppBadge(0);
    expect(setAppBadge).toHaveBeenCalledWith(4);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
  });
});
