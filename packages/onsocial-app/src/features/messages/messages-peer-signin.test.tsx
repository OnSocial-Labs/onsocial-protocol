/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { MessagesPanel } from './messages-panel';
import { resetMessagesPanelViewerForTests } from './messages-panel-viewer';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    scroll: _scroll,
    ...rest
  }: {
    children?: React.ReactNode;
    href: string;
    scroll?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

const wallet = vi.hoisted(() => ({
  accountId: null as string | null,
  isLoading: false,
  hasSocialSession: false,
  isRestoringSession: false,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: wallet.accountId,
    isLoading: wallet.isLoading,
    isConnected: Boolean(wallet.accountId),
    hasSocialSession: wallet.hasSocialSession,
    isBootstrappingSession: false,
    isRestoringSession: wallet.isRestoringSession,
    connect: vi.fn(),
  }),
}));

vi.mock('@/components/providers/os-face-leave-provider', () => ({
  useOsInAppPop: () => () => false,
  useOsDockBack: () => () => undefined,
  useOsPreviousInAppHref: () => () => null,
}));

vi.mock('@/components/app/os-app-screen', () => ({
  OsAppScreen: ({
    children,
    heading,
  }: {
    children: React.ReactNode;
    heading?: React.ReactNode;
  }) => (
    <section>
      {heading}
      {children}
    </section>
  ),
}));

vi.mock('@/hooks/use-page-owner-mood', () => ({
  usePageOwnerMood: () => null,
}));

vi.mock('@/features/messages/dm-gateway-auth', () => ({
  useDmGatewayClient: () => async () => {
    throw new Error('signed out');
  },
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => null,
}));

vi.mock('@/features/messages/dm-history-store', () => ({
  readRestoredHistory: async () => [],
  takeRestoreNotice: () => null,
}));

vi.mock('@/features/messages/use-dm-device', () => ({
  useDmDevice: () => ({
    registerThisDevice: vi.fn(),
    revokeDevice: vi.fn(),
  }),
}));

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  wallet.accountId = null;
  wallet.isLoading = false;
  wallet.hasSocialSession = false;
  wallet.isRestoringSession = false;
  window.localStorage.removeItem(APP_WALLET_ACCOUNT_KEY);
  resetMessagesPanelViewerForTests();
});

describe('Messages Connect names the peer', () => {
  it('keeps the generic Connect line with no peer query', () => {
    render(<MessagesPanel />);
    expect(screen.getByText('Connect to read your messages.')).toBeTruthy();
  });

  it('skeletons the inbox on the first frame while the wallet loads', () => {
    wallet.isLoading = true;
    render(<MessagesPanel />);
    expect(screen.getByLabelText('Loading messages')).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'Search messages and people' })
    ).toBeTruthy();
    expect(screen.queryByText('Connect to read your messages.')).toBeNull();
  });

  it('paints Connect after the wallet settles signed out', () => {
    render(<MessagesPanel />);
    expect(screen.getByText('Connect to read your messages.')).toBeTruthy();
    expect(screen.queryByLabelText('Loading messages')).toBeNull();
  });

  it('skeletons a stored account on the first frame while the wallet loads', () => {
    wallet.isLoading = true;
    window.localStorage.setItem(APP_WALLET_ACCOUNT_KEY, 'alice.testnet');
    render(<MessagesPanel />);
    expect(screen.getByLabelText('Loading messages')).toBeTruthy();
    expect(screen.queryByText('Connect to read your messages.')).toBeNull();
  });

  it('keeps the inbox skeleton while the session restore is in flight', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isRestoringSession = true;
    render(<MessagesPanel />);
    expect(screen.getByLabelText('Loading messages')).toBeTruthy();
    expect(
      screen.queryByText('Allow access so this device can sign for you.')
    ).toBeNull();
  });

  it('holds the thread shell while a peer load waits on the wallet', () => {
    wallet.isLoading = true;
    render(<MessagesPanel initialPeerId="wrap.testnet" />);
    expect(screen.getByLabelText('Loading messages')).toBeTruthy();
    expect(screen.queryByText('Connect to message Wrap.')).toBeNull();
    expect(screen.queryByText('Connect to read your messages.')).toBeNull();
    expect(
      screen.queryByRole('textbox', { name: 'Search messages and people' })
    ).toBeNull();
  });

  it('names the person and id when a peer query is present', () => {
    render(<MessagesPanel initialPeerId="wrap.testnet" />);
    expect(screen.getByText('Connect to message Wrap.')).toBeTruthy();
    expect(screen.getByText('@wrap.testnet')).toBeTruthy();
    expect(screen.queryByText('Connect to read your messages.')).toBeNull();
  });
});
