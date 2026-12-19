/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppAccessSheet } from '@/components/wallet/app-access-sheet';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';

const session = vi.hoisted(() => ({
  lifecycle: Promise.resolve('missing' as const) as Promise<
    'active' | 'expired' | 'missing'
  >,
  publicKey: Promise.resolve(null as string | null),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    isBootstrappingSession: false,
    resumeSocialSession: async () => true,
    clearSocialSessionLocal: () => {},
    getSigningWallet: async () => ({
      wallet: {},
      accountId: 'alice.testnet',
    }),
    connectWithOptions: async () => ({}),
  }),
  WalletConnectedReviewError: class WalletConnectedReviewError extends Error {
    accountId: string;
    constructor(accountId: string) {
      super('review');
      this.accountId = accountId;
    }
  },
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => {},
    trackTransaction: async () => true,
  }),
}));

vi.mock('@/lib/app-social-session', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/app-social-session')
  >('@/lib/app-social-session');
  return {
    ...actual,
    getAppSocialSessionLifecycle: () => session.lifecycle,
    getAppSocialSessionPublicKey: () => session.publicKey,
  };
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  session.lifecycle = Promise.resolve('missing');
  session.publicKey = Promise.resolve(null);
});

describe('AppAccessSheet', () => {
  it('holds Allow access until the status check lands', async () => {
    let resolveLifecycle: (value: 'missing') => void = () => {};
    session.lifecycle = new Promise((resolve) => {
      resolveLifecycle = resolve;
    });

    render(
      <AppAccessSheet open accountId="alice.testnet" onClose={() => {}} />
    );

    expect(screen.getByText('Session key')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow access' })).toBeNull();
    expect(screen.queryByText('Not allowed')).toBeNull();

    resolveLifecycle('missing');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Allow access' })).toBeTruthy();
    });
    expect(screen.getByText('Not allowed')).toBeTruthy();
    expect(screen.getByText(APP_ACCESS_COPY.missing)).toBeTruthy();
  });

  it('paints the Account seed before the drawer check returns', async () => {
    session.lifecycle = new Promise(() => {});

    render(
      <AppAccessSheet
        open
        accountId="alice.testnet"
        seedLifecycle="active"
        onClose={() => {}}
      />
    );

    expect(screen.getByText('Session key')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText(APP_ACCESS_COPY.active)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove access' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow access' })).toBeNull();
  });

  it('shows a fail line and Try again when the first check fails', async () => {
    session.lifecycle = Promise.reject(new Error('rpc'));

    render(
      <AppAccessSheet open accountId="alice.testnet" onClose={() => {}} />
    );

    await waitFor(() => {
      expect(screen.getByText(APP_ACCESS_COPY.statusCheckFailed)).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow access' })).toBeNull();
  });
});
