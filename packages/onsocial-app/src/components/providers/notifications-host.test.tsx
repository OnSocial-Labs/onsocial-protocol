/** @vitest-environment jsdom */

import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getClient: vi.fn(),
  getViewerClient: vi.fn(),
  unreadCount: vi.fn(),
  wallet: {
    accountId: 'alice.testnet',
    isConnected: true,
    hasSocialSession: true,
  },
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => harness.wallet,
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: harness.getClient,
    getViewerClient: harness.getViewerClient,
  }),
}));

import { NotificationsHost } from '@/components/providers/notifications-host';

describe('NotificationsHost polling', () => {
  beforeEach(() => {
    harness.getClient.mockReset();
    harness.getViewerClient.mockReset();
    harness.unreadCount.mockReset();
    harness.unreadCount.mockResolvedValue(1);
    harness.getViewerClient.mockResolvedValue({
      client: { notifications: { unreadCount: harness.unreadCount } },
      accountId: 'alice.testnet',
      token: 'token',
    });
    harness.wallet.isConnected = true;
    harness.wallet.hasSocialSession = true;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('polls while visible and pauses while hidden', async () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });

    render(<NotificationsHost />);
    await vi.waitFor(() =>
      expect(harness.getViewerClient).toHaveBeenCalledTimes(1)
    );

    await vi.advanceTimersByTimeAsync(20_000);
    expect(harness.getViewerClient).toHaveBeenCalledTimes(2);

    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(harness.getViewerClient).toHaveBeenCalledTimes(2);

    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(harness.getViewerClient).toHaveBeenCalledTimes(3)
    );
  });

  it('writes every fresh count to the app icon, clearing it at zero', async () => {
    const setAppBadge = vi.fn(async () => {});
    const clearAppBadge = vi.fn(async () => {});
    Object.assign(navigator, { setAppBadge, clearAppBadge });
    harness.unreadCount.mockResolvedValueOnce(3).mockResolvedValueOnce(0);

    render(<NotificationsHost />);
    await vi.waitFor(() => expect(setAppBadge).toHaveBeenCalledWith(3));
    await vi.advanceTimersByTimeAsync(20_000);
    await vi.waitFor(() => expect(clearAppBadge).toHaveBeenCalledTimes(1));
  });

  it('never calls the wallet, and skips the read without a silent token', async () => {
    harness.getViewerClient.mockResolvedValue(null);

    render(<NotificationsHost />);
    await vi.waitFor(() =>
      expect(harness.getViewerClient).toHaveBeenCalledTimes(1)
    );
    await vi.advanceTimersByTimeAsync(20_000);

    expect(harness.getClient).not.toHaveBeenCalled();
    expect(harness.unreadCount).not.toHaveBeenCalled();
  });
});
