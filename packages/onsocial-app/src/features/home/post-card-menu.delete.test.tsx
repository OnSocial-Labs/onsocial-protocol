// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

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
    trackTransaction: async () => true,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      client: { social: { set: async () => ({ txHash: 'tx' }) } },
    }),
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
  ActionDrawer: ({
    items,
    children,
    label,
  }: {
    items?: Array<{ id: string; label: string; onSelect?: () => void }>;
    children?: ReactNode;
    label?: string;
  }) =>
    createElement(
      'div',
      { 'data-testid': label ?? 'menu' },
      items
        ? createElement(
            'ul',
            { 'data-testid': 'menu-items' },
            items.map((item) =>
              createElement(
                'li',
                { key: item.id },
                createElement(
                  'button',
                  { type: 'button', onClick: item.onSelect },
                  item.label
                )
              )
            )
          )
        : children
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
    OsActionDrawerConfirm: ({
      body,
      confirmLabel,
      onConfirm,
    }: {
      body?: string;
      confirmLabel: string;
      onConfirm: () => void;
    }) =>
      createElement(
        'div',
        null,
        createElement('p', null, body),
        createElement(
          'button',
          { type: 'button', onClick: onConfirm },
          confirmLabel
        )
      ),
  };
});

import { PostCardMenu } from '@/features/home/post-card-menu';
import { DELETE_POST_CONFIRM_BODY } from '@/features/home/personal-post-delete';

const post: PostRow = {
  accountId: 'alice.near',
  postId: 'root',
  value: '{"v":1,"text":"hello"}',
  blockHeight: 1,
  blockTimestamp: 1,
};

afterEach(() => {
  cleanup();
  walletState.accountId = 'alice.near';
  walletState.isConnected = true;
});

describe('PostCardMenu delete gating', () => {
  it('shows standalone Delete for the author when eligible', () => {
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/p/alice.near/post/root',
        deleteEligible: true,
        deletePost: post,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Delete')).toBeTruthy();
  });

  it('hides Delete for visitors and when the scarce check is not eligible', () => {
    walletState.accountId = 'bob.near';
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/p/alice.near/post/root',
        deleteEligible: true,
        deletePost: post,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByText('Delete')).toBeNull();

    cleanup();
    walletState.accountId = 'alice.near';
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/p/alice.near/post/root',
        deleteEligible: false,
        deletePost: post,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByText('Delete')).toBeNull();
  });

  it('opens the confirm drawer with storage copy and no wallet refund promise', () => {
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/p/alice.near/post/root',
        deleteEligible: true,
        deletePost: post,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByText('Delete'));
    expect(screen.getByText(DELETE_POST_CONFIRM_BODY)).toBeTruthy();
    expect(screen.queryByText(/refund/i)).toBeNull();
  });

  it('keeps post confirm copy unless article delete is opted in', () => {
    const article: PostRow = {
      ...post,
      postId: 'print',
      value: JSON.stringify({
        v: 1,
        text: 'essay',
        x: { onsocial: { article: { title: 'Quiet print' } } },
      }),
    };
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/@alice.near/writing/print',
        deleteEligible: true,
        deletePost: article,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByText('Delete')).toBeNull();

    cleanup();
    render(
      createElement(PostCardMenu, {
        accountId: 'alice.near',
        href: '/@alice.near/writing/print',
        deleteEligible: true,
        deletePost: article,
        allowArticleDelete: true,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByText('Delete'));
    expect(screen.getByTestId('Delete this article?')).toBeTruthy();
    expect(
      screen.getByText(
        'This removes the article from your writing shelf, feeds and profile.'
      )
    ).toBeTruthy();
  });
});
