/** @vitest-environment jsdom */

import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { OfferRecord } from '@onsocial/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortfolioIdentityGestures } from '@/components/portfolio/portfolio-identity-gestures';
import { PortfolioOffersSheet } from '@/components/portfolio/portfolio-offer-sheet';
import { PersonPeekGestures } from '@/components/profile/person-peek-gestures';
import { messagesPath } from '@/lib/app-routes';

const BOB = 'bob.testnet';

const wallet = vi.hoisted(() => ({
  accountId: null as string | null,
  isConnected: false,
  isLoading: false,
}));

const blocks = vi.hoisted(() => ({
  eitherWay: false,
  viewerMuting: false,
}));

const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push,
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: wallet.accountId,
    isConnected: wallet.isConnected,
    isLoading: wallet.isLoading,
    connect: vi.fn(),
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({ setTxResult: vi.fn() }),
}));

vi.mock('@/hooks/use-dao-page-capability', () => ({
  useDaoPageCapability: () => ({ isLoading: false, eligibility: null }),
}));

vi.mock('@/hooks/use-viewer-relationship', () => ({
  useViewerRelationship: () => ({
    viewerStanding: false,
    theyStandWithViewer: false,
    viewerEndorsed: false,
    isLoading: false,
  }),
}));

vi.mock('@/hooks/use-viewer-standing', () => ({
  useViewerStanding: () => ({
    updateStanding: vi.fn(),
    isStandingPendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-viewer-endorsement', () => ({
  useViewerEndorsement: () => ({
    isEndorsePendingForTarget: () => false,
  }),
}));

vi.mock('@/hooks/use-viewer-mute', () => ({
  useViewerMute: () => ({ isMuting: () => false }),
}));

vi.mock('@/lib/viewer-mute-block-filter', () => ({
  isBlockEitherWay: () => blocks.eitherWay,
  isViewerMuting: () => blocks.viewerMuting,
}));

vi.mock('@/components/panels/endorse-compose-sheet', () => ({
  EndorseComposeSheet: () => null,
}));

vi.mock('@/components/portfolio/profile-support-sheet', () => ({
  ProfileSupportSheet: () => null,
}));

vi.mock('@/features/messages/dm-compose-sheet', () => ({
  DmComposeSheet: ({
    open,
    pageAccountId,
  }: {
    open: boolean;
    pageAccountId: string;
  }) => (open ? <div role="dialog">Message {pageAccountId}</div> : null),
}));

vi.mock('@onsocial/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@onsocial/ui')>('@onsocial/ui');
  return {
    ...actual,
    OsHugSheet: ({
      open,
      children,
      footer,
      label,
    }: {
      open: boolean;
      children: ReactNode;
      footer?: ReactNode;
      label: string;
    }) =>
      open ? (
        <div role="dialog" aria-label={label}>
          {children}
          {footer}
        </div>
      ) : null,
  };
});

const offer = {
  offerId: 'offer-1',
  title: 'Design help',
  description: null,
  url: null,
  since: null,
} as OfferRecord;

const relationship = {
  viewerStanding: false,
  theyStandWithViewer: false,
  viewerEndorsed: false,
  isLoading: false,
};

afterEach(() => {
  cleanup();
  push.mockReset();
  wallet.accountId = null;
  wallet.isConnected = false;
  wallet.isLoading = false;
  blocks.eitherWay = false;
  blocks.viewerMuting = false;
});

describe('Message entry points keep the peer', () => {
  it('sends a logged-out profile Message to that peer', () => {
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(push).toHaveBeenCalledWith(messagesPath({ peer: BOB }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the compose sheet for a connected profile Message', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    expect(screen.getByRole('dialog').textContent).toContain(BOB);
    expect(push).not.toHaveBeenCalled();
  });

  it('sends a logged-out peek Message to that peer', () => {
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(push).toHaveBeenCalledWith(messagesPath({ peer: BOB }));
  });

  it('opens the compose sheet for a connected peek Message', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    expect(screen.getByRole('dialog').textContent).toContain(BOB);
    expect(push).not.toHaveBeenCalled();
  });

  it('opens the compose sheet from a connected offer Message', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    render(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(screen.getByText(`Message ${BOB}`)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('sends an owner offer preview to the inbox instead of a self composer', () => {
    wallet.accountId = 'Bob.Testnet';
    wallet.isConnected = true;
    render(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(push).toHaveBeenCalledWith(messagesPath());
    expect(screen.queryByText(`Message ${BOB}`)).toBeNull();
  });

  it('does not message a blocked or muted person from an offer', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    blocks.eitherWay = true;
    const { rerender } = render(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    const blocked = screen.getByRole('button', {
      name: 'Message',
    }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    fireEvent.click(blocked);
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(`Message ${BOB}`)).toBeNull();

    blocks.eitherWay = false;
    blocks.viewerMuting = true;
    rerender(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    const muted = screen.getByRole('button', {
      name: 'Message',
    }) as HTMLButtonElement;
    expect(muted.disabled).toBe(true);
    fireEvent.click(muted);
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(`Message ${BOB}`)).toBeNull();
  });

  it('sends a logged-out offer Message to that peer', () => {
    render(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(push).toHaveBeenCalledWith(messagesPath({ peer: BOB }));
    expect(screen.queryByText(`Message ${BOB}`)).toBeNull();
  });
});
