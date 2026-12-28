/** @vitest-environment jsdom */

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  push: vi.fn(),
  getPushStatus: vi.fn(),
  markRead: vi.fn(),
  refreshUnread: vi.fn(),
  permission: 'default' as NotificationPermission,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: harness.push }),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: 'alice.testnet',
    isConnected: true,
    hasSocialSession: true,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: vi.fn(),
    getViewerClient: async () => ({
      client: {
        notifications: {
          getPushStatus: harness.getPushStatus,
          markRead: harness.markRead,
        },
      },
      accountId: 'alice.testnet',
    }),
  }),
}));

vi.mock('@/components/providers/pwa-provider', () => ({
  usePwa: () => ({ isIos: false, isInstalled: true }),
}));

vi.mock('@/components/providers/notifications-host', () => ({
  requestNotificationsUnreadRefresh: () => harness.refreshUnread(),
}));

vi.mock('@/lib/web-push-device', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/web-push-device')>()),
  webPushSupported: () => true,
  currentPushSubscription: async () => null,
}));

import {
  WebPushProvider,
  useWebPush,
} from '@/components/providers/web-push-provider';

type PushState = ReturnType<typeof useWebPush>;

const serviceWorker = new EventTarget();

function Probe({ onState }: { onState: (state: PushState) => void }) {
  onState(useWebPush());
  return null;
}

function mount() {
  const latest: { state: PushState | null } = { state: null };
  render(
    <WebPushProvider>
      <Probe onState={(state) => (latest.state = state)} />
    </WebPushProvider>
  );
  return latest;
}

function postFromWorker(data: unknown) {
  serviceWorker.dispatchEvent(new MessageEvent('message', { data }));
}

describe('WebPushProvider', () => {
  beforeEach(() => {
    harness.push.mockReset();
    harness.markRead.mockReset();
    harness.refreshUnread.mockReset();
    harness.markRead.mockResolvedValue(1);
    harness.getPushStatus.mockReset();
    harness.getPushStatus.mockResolvedValue({
      configured: true,
      enabled: false,
      subscriptionCount: 0,
      deviceEnabled: false,
    });
    harness.permission = 'default';
    vi.stubGlobal('Notification', {
      get permission() {
        return harness.permission;
      },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: serviceWorker,
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('routes a tapped alert inside the open app', async () => {
    const latest = mount();
    await vi.waitFor(() => expect(latest.state?.configured).toBe(true));

    act(() => {
      postFromWorker({
        type: 'onsocial:push-open',
        url: `${window.location.origin}/messages/bob.testnet?from=push#last`,
      });
    });
    expect(harness.push).toHaveBeenCalledWith(
      '/messages/bob.testnet?from=push#last'
    );
  });

  it('ignores other messages and other sites', async () => {
    const latest = mount();
    await vi.waitFor(() => expect(latest.state?.configured).toBe(true));

    act(() => {
      postFromWorker({ type: 'other', url: '/notifications' });
      postFromWorker({
        type: 'onsocial:push-open',
        url: 'https://evil.example/notifications',
      });
    });
    expect(harness.push).not.toHaveBeenCalled();
  });

  it('marks a tapped alert read when the page is open', async () => {
    const latest = mount();
    await vi.waitFor(() => expect(latest.state?.configured).toBe(true));

    act(() => {
      postFromWorker({
        type: 'onsocial:push-mark-read',
        notificationId: 'note-1',
      });
    });
    await vi.waitFor(() => {
      expect(harness.markRead).toHaveBeenCalledWith('alice.testnet', {
        ids: ['note-1'],
      });
    });
    expect(harness.refreshUnread).toHaveBeenCalled();
    expect(harness.push).not.toHaveBeenCalled();
  });

  it('re-reads the browser permission when the app comes back', async () => {
    const latest = mount();
    await vi.waitFor(() => expect(latest.state?.configured).toBe(true));
    const reads = harness.getPushStatus.mock.calls.length;
    expect(latest.state?.permission).toBe('default');

    harness.permission = 'denied';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await vi.waitFor(() => {
      expect(latest.state?.permission).toBe('denied');
      expect(harness.getPushStatus.mock.calls.length).toBeGreaterThan(reads);
    });
  });
});
