// @vitest-environment jsdom
import { createElement, type ReactElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfilePinMenuProvider } from '@/contexts/profile-pin-menu-context';

const walletState = {
  accountId: 'alice.near' as string | null,
  isConnected: true,
};

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: walletState.accountId,
    isConnected: walletState.isConnected,
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => undefined,
  }),
}));

vi.mock('@/hooks/use-viewer-relationship', () => ({
  useViewerRelationship: () => ({
    viewerStanding: false,
    viewerEndorsed: false,
    isLoading: false,
  }),
}));

vi.mock('@/hooks/use-viewer-standing', () => ({
  useViewerStanding: () => ({
    updateStanding: async () => undefined,
    isStandingPendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-viewer-endorsement', () => ({
  useViewerEndorsement: () => ({
    isEndorsePendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-viewer-mute', () => ({
  useViewerMute: () => ({
    updateMute: async () => undefined,
    isMuting: () => false,
    isMutePendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-viewer-block', () => ({
  useViewerBlock: () => ({
    updateBlock: async () => undefined,
    isBlocking: () => false,
    isBlockPendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-sheet-mounted', () => ({
  useSheetMounted: (open: boolean) => ({
    mounted: open,
    onClosed: () => undefined,
  }),
}));

vi.mock('@/hooks/use-step-back-arm', () => ({
  useStepBackArm: () => ({
    armedStepBack: false,
    armStepBack: () => undefined,
    clearStepBackArm: () => undefined,
  }),
}));

vi.mock('@/components/ui/action-drawer', () => ({
  ActionDrawer: ({ items }: { items: Array<{ id: string; label: string }> }) =>
    createElement(
      'ul',
      { 'data-testid': 'menu-items' },
      items.map((item) => createElement('li', { key: item.id }, item.label))
    ),
}));

vi.mock('@/components/wallet/block-confirm-panel', () => ({
  BlockConfirmPanel: () => null,
}));
vi.mock('@/components/wallet/mute-confirm-panel', () => ({
  MuteConfirmPanel: () => null,
}));
vi.mock('@/components/panels/endorse-compose-sheet', () => ({
  EndorseComposeSheet: () => null,
}));
vi.mock('@/components/portfolio/profile-support-sheet', () => ({
  ProfileSupportSheet: () => null,
}));

vi.mock('@onsocial/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@onsocial/ui')>('@onsocial/ui');
  return {
    ...actual,
    useScrollLock: () => undefined,
    replaceSheet: () => undefined,
  };
});

import { PostCardMenu } from '@/features/home/post-card-menu';

function pinValue(
  extra: Partial<{
    pinnedPostId: string | null;
    pendingPostId: string | null;
    pendingKind: 'pin' | 'unpin' | null;
  }> = {}
) {
  return {
    pageAccountId: 'alice.near',
    pinnedPostId: extra.pinnedPostId ?? null,
    pendingPostId: extra.pendingPostId ?? null,
    pendingKind: extra.pendingKind ?? null,
    pinPost: () => undefined,
    unpinPost: () => undefined,
  };
}

function renderMenu(
  props: {
    accountId?: string;
    pinPostId?: string;
    pinEligible?: boolean;
  } = {},
  wrap?: (node: ReactNode) => ReactElement
) {
  const menu = createElement(PostCardMenu, {
    accountId: props.accountId ?? 'alice.near',
    href: '/p/alice.near/post/root',
    pinPostId: props.pinPostId,
    pinEligible: props.pinEligible,
  });
  render(wrap ? wrap(menu) : menu);
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
}

afterEach(() => {
  cleanup();
  walletState.accountId = 'alice.near';
  walletState.isConnected = true;
});

describe('PostCardMenu profile pin gating', () => {
  it('hides pin actions when the menu is not opted in', () => {
    renderMenu({ pinPostId: 'root', pinEligible: true });
    expect(screen.queryByText('Pin to profile')).toBeNull();
    expect(screen.queryByText('Unpin from profile')).toBeNull();
  });

  it('shows Pin to profile for the owner on an eligible Posts-tab root', () => {
    renderMenu({ pinPostId: 'root', pinEligible: true }, (node) => (
      <ProfilePinMenuProvider value={pinValue()}>{node}</ProfilePinMenuProvider>
    ));
    expect(screen.getByText('Pin to profile')).toBeTruthy();
  });

  it('shows Unpin from profile when that root is already pinned', () => {
    renderMenu({ pinPostId: 'root', pinEligible: true }, (node) => (
      <ProfilePinMenuProvider value={pinValue({ pinnedPostId: 'root' })}>
        {node}
      </ProfilePinMenuProvider>
    ));
    expect(screen.getByText('Unpin from profile')).toBeTruthy();
  });

  it('shows Pinning… while a pin write is pending', () => {
    renderMenu({ pinPostId: 'root', pinEligible: true }, (node) => (
      <ProfilePinMenuProvider
        value={pinValue({
          pendingPostId: 'root',
          pendingKind: 'pin',
        })}
      >
        {node}
      </ProfilePinMenuProvider>
    ));
    expect(screen.getByText('Pinning…')).toBeTruthy();
  });

  it('hides pin actions for visitors, ineligible posts, and other accounts', () => {
    walletState.accountId = 'bob.near';
    renderMenu(
      { accountId: 'alice.near', pinPostId: 'root', pinEligible: true },
      (node) => (
        <ProfilePinMenuProvider value={pinValue()}>
          {node}
        </ProfilePinMenuProvider>
      )
    );
    expect(screen.queryByText('Pin to profile')).toBeNull();

    cleanup();
    walletState.accountId = 'alice.near';
    renderMenu({ pinPostId: 'reply', pinEligible: false }, (node) => (
      <ProfilePinMenuProvider value={pinValue()}>{node}</ProfilePinMenuProvider>
    ));
    expect(screen.queryByText('Pin to profile')).toBeNull();
  });
});
