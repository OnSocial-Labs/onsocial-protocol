/** @vitest-environment jsdom */

import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getClient: vi.fn(),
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
  useAppOnSocialClient: () => ({ getClient: harness.getClient }),
}));

vi.mock('@/lib/app-gateway-auth', () => ({
  getCachedAppGatewayAuth: () => 'token',
  ensureAppGatewayAuth: vi.fn(),
}));

import { NotificationsHost } from '@/components/providers/notifications-host';

describe('NotificationsHost polling', () => {
  beforeEach(() => {
    harness.getClient.mockReset();
    harness.getClient.mockResolvedValue({
      client: {
        auth: { setToken: () => {} },
        notifications: { unreadCount: async () => 1 },
      },
      session: { accountId: 'alice.testnet' },
      wallet: {},
      accountId: 'alice.testnet',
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
    await vi.waitFor(() => expect(harness.getClient).toHaveBeenCalledTimes(1));

    await vi.advanceTimersByTimeAsync(20_000);
    expect(harness.getClient).toHaveBeenCalledTimes(2);

    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(harness.getClient).toHaveBeenCalledTimes(2);

    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(harness.getClient).toHaveBeenCalledTimes(3));
  });
});
