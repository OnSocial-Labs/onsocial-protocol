/** @vitest-environment jsdom */

import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { OfferRecord } from '@onsocial/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PortfolioIdentityGestures } from '@/components/portfolio/portfolio-identity-gestures';
import { PortfolioOffersSheet } from '@/components/portfolio/portfolio-offer-sheet';
import { PersonPeekGestures } from '@/components/profile/person-peek-gestures';
import { messagesPath } from '@/lib/app-routes';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';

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

const reach = vi.hoisted(() => ({
  value: 'ready' as 'unknown' | 'ready' | 'unreachable',
}));

const push = vi.hoisted(() => vi.fn());
const connect = vi.hoisted(() => vi.fn(async () => undefined));
const startMessage = vi.hoisted(() => vi.fn());
const setTxResult = vi.hoisted(() => vi.fn());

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
    hasSocialSession: true,
    isBootstrappingSession: false,
    connect,
  }),
}));

vi.mock('@/hooks/use-peer-messaging-reach', () => ({
  usePeerMessagingReach: () => reach.value,
}));

vi.mock('@/features/messages/dm-profile-message', () => ({
  useStartDmProfileMessage: () => startMessage,
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({ setTxResult }),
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

vi.mock('@/components/portfolio/portfolio-owner-payout-marks', () => ({
  PortfolioOwnerPayoutMarks: () => <div>Boost Messages</div>,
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
  startMessage.mockReset();
  setTxResult.mockReset();
  connect.mockReset();
  connect.mockImplementation(async () => undefined);
  wallet.accountId = null;
  wallet.isConnected = false;
  wallet.isLoading = false;
  blocks.eitherWay = false;
  blocks.viewerMuting = false;
  reach.value = 'ready';
  window.localStorage.removeItem(APP_WALLET_ACCOUNT_KEY);
});

describe('Message entry points keep the peer', () => {
  it('omits Message on a logged-out profile', () => {
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Message Bob' })).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('omits Message while the wallet connector is still starting and storage is empty', () => {
    wallet.isLoading = true;
    window.localStorage.removeItem(APP_WALLET_ACCOUNT_KEY);
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
  });

  it('omits Message in the first HTML while storage is unsettled', () => {
    wallet.isLoading = true;
    const html = renderToStaticMarkup(
      <PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />
    );
    expect(html).not.toContain('Message');
    expect(html).not.toContain('portfolio-identity-gesture-shimmer');
  });

  it('paints Message in the first HTML when the cookie names a visitor', () => {
    wallet.isLoading = true;
    const html = renderToStaticMarkup(
      <PortfolioIdentityGestures
        pageAccountId={BOB}
        profileName="Bob"
        walletHintAccountId="alice.testnet"
      />
    );
    expect(html).toContain('Message');
  });

  it('starts the profile Message dock for a connected visitor', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    expect(startMessage).toHaveBeenCalledWith({ peer: BOB, name: 'Bob' });
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Message on a thin connected page with no profile name', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    render(<PortfolioIdentityGestures pageAccountId={BOB} />);
    expect(screen.getByRole('button', { name: /Message / })).toBeTruthy();
  });

  it('keeps Message on the row until the peer device check answers', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    reach.value = 'unknown';
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    const message = screen.getByRole('button', { name: 'Message Bob' });
    expect(message).toBeTruthy();
    expect((message as HTMLButtonElement).disabled).toBe(false);
    expect(message.classList.contains('is-muted')).toBe(false);
    expect(screen.getByRole('button', { name: 'Support Bob' })).toBeTruthy();
  });

  it('omits Message on your own portfolio', () => {
    wallet.accountId = BOB;
    wallet.isConnected = true;
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    expect(screen.queryByRole('button', { name: 'Message Bob' })).toBeNull();
    expect(screen.queryByText('Message')).toBeNull();
  });

  it('mutes Message and toasts when the peer has no live device', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    reach.value = 'unreachable';
    render(<PortfolioIdentityGestures pageAccountId={BOB} profileName="Bob" />);
    const message = screen.getByRole('button', {
      name: "Message Bob. They haven't set up Messages yet.",
    });
    expect(message.classList.contains('is-muted')).toBe(true);
    expect((message as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(message);
    expect(startMessage).not.toHaveBeenCalled();
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'info',
      msg: "They haven't set up Messages yet.",
    });
    expect(screen.getByRole('button', { name: 'Support Bob' })).toBeTruthy();
  });

  it('omits Message on a logged-out peek', () => {
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('paints peek gestures from stored account while the connector loads', () => {
    wallet.isLoading = true;
    window.localStorage.setItem(APP_WALLET_ACCOUNT_KEY, 'alice.testnet');
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    expect(screen.getByRole('button', { name: 'Message Bob' })).toBeTruthy();
  });

  it('starts the profile Message dock for a connected peek Message', () => {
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
    expect(startMessage).toHaveBeenCalledWith({ peer: BOB, name: 'Bob' });
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps peek Message until the peer device check answers', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    reach.value = 'unknown';
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    expect(screen.getByRole('button', { name: 'Message Bob' })).toBeTruthy();
  });

  it('mutes peek Message and toasts when the peer has no live device', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    reach.value = 'unreachable';
    render(
      <PersonPeekGestures
        pageAccountId={BOB}
        profileName="Bob"
        relationship={relationship}
      />
    );
    const message = screen.getByRole('button', {
      name: "Message Bob. They haven't set up Messages yet.",
    });
    expect(message.classList.contains('is-muted')).toBe(true);
    fireEvent.click(message);
    expect(startMessage).not.toHaveBeenCalled();
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'info',
      msg: "They haven't set up Messages yet.",
    });
  });

  it('starts the profile Message dock from a connected offer Message', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    const onClose = vi.fn();
    render(
      <PortfolioOffersSheet
        open
        onClose={onClose}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(onClose).toHaveBeenCalled();
    expect(startMessage).toHaveBeenCalledWith({ peer: BOB, name: 'Bob' });
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(`Message ${BOB}`)).toBeNull();
  });

  it('mutes offer Message and toasts when the peer has no live device', () => {
    wallet.accountId = 'alice.testnet';
    wallet.isConnected = true;
    reach.value = 'unreachable';
    const onClose = vi.fn();
    render(
      <PortfolioOffersSheet
        open
        onClose={onClose}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    const message = screen.getByRole('button', {
      name: "Message. They haven't set up Messages yet.",
    });
    expect((message as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(message);
    expect(onClose).not.toHaveBeenCalled();
    expect(startMessage).not.toHaveBeenCalled();
    expect(setTxResult).toHaveBeenCalledWith({
      type: 'info',
      msg: "They haven't set up Messages yet.",
    });
    expect(screen.getByRole('dialog', { name: 'Design help' })).toBeTruthy();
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
    expect(push).not.toHaveBeenCalledWith(messagesPath({ peer: BOB }));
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
    expect(startMessage).not.toHaveBeenCalled();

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
    expect(startMessage).not.toHaveBeenCalled();
  });

  it('omits Message on a logged-out offer', () => {
    render(
      <PortfolioOffersSheet
        open
        onClose={vi.fn()}
        offers={[offer]}
        profileName="Bob"
        pageAccountId={BOB}
      />
    );
    expect(screen.queryByRole('button', { name: 'Message' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Design help' })).toBeTruthy();
    expect(connect).not.toHaveBeenCalled();
    expect(startMessage).not.toHaveBeenCalled();
  });
});
