/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: null,
    isLoading: false,
    isConnected: false,
    connect: vi.fn(),
  }),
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
  resetMessagesPanelViewerForTests();
});

describe('Messages Sign in names the peer', () => {
  it('keeps the generic Sign in line with no peer query', () => {
    render(<MessagesPanel />);
    expect(screen.getByText('Sign in to read your messages.')).toBeTruthy();
  });

  it('names the person and id when a peer query is present', () => {
    render(<MessagesPanel initialPeerId="wrap.testnet" />);
    expect(screen.getByText('Sign in to message Wrap.')).toBeTruthy();
    expect(screen.getByText('@wrap.testnet')).toBeTruthy();
    expect(screen.queryByText('Sign in to read your messages.')).toBeNull();
  });
});
