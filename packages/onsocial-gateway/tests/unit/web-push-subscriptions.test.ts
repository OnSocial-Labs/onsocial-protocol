import { beforeAll, describe, expect, it, vi } from 'vitest';

type WebPush = typeof import('../../src/services/notifications/web-push.js');

const FCM = 'https://fcm.googleapis.com/fcm/send/';
const keys = { p256dh: 'p256dh-key-value', auth: 'auth-key-value' };

let push: WebPush;

beforeAll(async () => {
  vi.stubEnv('VAPID_PUBLIC_KEY', 'test-public-key');
  vi.stubEnv('VAPID_PRIVATE_KEY', 'test-private-key');
  vi.resetModules();
  push = await import('../../src/services/notifications/web-push.js');
  // Config import can take several seconds while development secrets resolve.
}, 30_000);

describe('isPushServiceEndpoint', () => {
  it('accepts browser push services', () => {
    expect(push.isPushServiceEndpoint(`${FCM}abc`)).toBe(true);
    expect(
      push.isPushServiceEndpoint(
        'https://updates.push.services.mozilla.com/wpush/v2/abc'
      )
    ).toBe(true);
    expect(push.isPushServiceEndpoint('https://web.push.apple.com/abc')).toBe(
      true
    );
    expect(
      push.isPushServiceEndpoint('https://api.push.apple.com/3/device/abc')
    ).toBe(true);
    expect(
      push.isPushServiceEndpoint(
        'https://wns2-par02p.notify.windows.com/w/?t=1'
      )
    ).toBe(true);
  });

  it('refuses any other host, plain http, ports, and credentials', () => {
    expect(push.isPushServiceEndpoint('https://push.example/x')).toBe(false);
    expect(push.isPushServiceEndpoint('http://fcm.googleapis.com/x')).toBe(
      false
    );
    expect(
      push.isPushServiceEndpoint('https://fcm.googleapis.com:8443/x')
    ).toBe(false);
    expect(
      push.isPushServiceEndpoint('https://user@fcm.googleapis.com/x')
    ).toBe(false);
    expect(
      push.isPushServiceEndpoint('https://fcm.googleapis.com.evil.test/x')
    ).toBe(false);
    expect(push.isPushServiceEndpoint('not a url')).toBe(false);
  });
});

describe('push subscriptions', () => {
  it('rejects an endpoint outside the push services', async () => {
    const result = await push.upsertPushSubscription('alice.near', {
      endpoint: 'https://internal.example/hook',
      ...keys,
    });
    expect(result).toMatchObject({ code: 'INVALID_SUBSCRIPTION' });
  });

  it('reports this device apart from the account', async () => {
    await push.upsertPushSubscription('dana.near', {
      endpoint: `${FCM}dana-phone`,
      ...keys,
    });
    expect(await push.getPushStatus('dana.near', `${FCM}dana-laptop`)).toEqual({
      configured: true,
      enabled: true,
      subscriptionCount: 1,
      deviceEnabled: false,
    });
    expect(
      (await push.getPushStatus('dana.near', `${FCM}dana-phone`)).deviceEnabled
    ).toBe(true);
  });

  it('moves a shared device to the account that subscribed last', async () => {
    const endpoint = `${FCM}shared-tablet`;
    await push.upsertPushSubscription('erin.near', { endpoint, ...keys });
    await push.upsertPushSubscription('fred.near', { endpoint, ...keys });

    expect((await push.getPushStatus('erin.near', endpoint)).enabled).toBe(
      false
    );
    expect(
      (await push.getPushStatus('fred.near', endpoint)).deviceEnabled
    ).toBe(true);
    expect(await push.removePushSubscription('erin.near', endpoint)).toEqual({
      code: 'NOT_FOUND',
      message: 'Subscription not found',
    });
  });

  it('rotates a known endpoint to the browser replacement', async () => {
    const oldEndpoint = `${FCM}gina-old`;
    const endpoint = `${FCM}gina-new`;
    await push.upsertPushSubscription('gina.near', {
      endpoint: oldEndpoint,
      ...keys,
    });

    expect(
      await push.rotatePushSubscription(oldEndpoint, { endpoint, ...keys })
    ).toBe(true);
    expect(await push.getPushStatus('gina.near', endpoint)).toMatchObject({
      subscriptionCount: 1,
      deviceEnabled: true,
    });
    expect(
      await push.rotatePushSubscription(oldEndpoint, { endpoint, ...keys })
    ).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('will not rotate onto a host outside the push services', async () => {
    const oldEndpoint = `${FCM}hana-old`;
    await push.upsertPushSubscription('hana.near', {
      endpoint: oldEndpoint,
      ...keys,
    });
    expect(
      await push.rotatePushSubscription(oldEndpoint, {
        endpoint: 'https://internal.example/hook',
        ...keys,
      })
    ).toMatchObject({ code: 'INVALID_SUBSCRIPTION' });
    expect(
      (await push.getPushStatus('hana.near', oldEndpoint)).deviceEnabled
    ).toBe(true);
  });
});

describe('push delivery rules', () => {
  it('skips your own money taps and keeps everything else', () => {
    expect(push.shouldPushNotificationType('reward_claimed')).toBe(false);
    expect(push.shouldPushNotificationType('boost_locked')).toBe(false);
    expect(push.shouldPushNotificationType('reward_credited')).toBe(true);
    expect(push.shouldPushNotificationType('dm')).toBe(true);
    expect(push.shouldPushNotificationType('reply')).toBe(true);
  });

  it('sends DMs at high urgency', () => {
    expect(push.pushUrgency('dm')).toBe('high');
    expect(push.pushUrgency('reply')).toBe('normal');
  });
});
