/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollectiblesHoldingRow } from '@/features/collectibles/collectibles-holding-row';
import { HeldEditionList } from '@/features/collectibles/held-editions-sheet';
import type { OwnedScarceItem } from '@/features/market/market-listings';
import type { PortfolioHoldingPeek } from '@/lib/portfolio-holdings';

const HOLDER = 'holder.near';

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({ accountId: HOLDER }),
}));

vi.mock('@/features/scarces/drop-place-open', () => ({
  DropPlaceLink: ({
    href,
    className,
    'aria-label': ariaLabel,
  }: {
    href: string;
    className?: string;
    'aria-label'?: string;
  }) => <a href={href} className={className} aria-label={ariaLabel} />,
  useDropPlaceOpen: () => () => {},
}));

vi.mock('@/features/home/post-thread-layer', () => ({
  usePostThreadLayer: () => ({ openRead: () => {} }),
}));

vi.mock('@/features/scarces/show-pass-ahead', () => ({
  prefetchShowPass: async () => {},
}));

vi.mock('@/components/discovery/discovery-party-stack', () => ({
  DiscoveryPartyStack: () => null,
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        tokenHistory: async () => [
          {
            operation: 'transfer',
            author: 'maya.near',
            blockHeight: 12,
            blockTimestamp: 1_720_000_000_000,
            id: 'receipt-1-SCARCE_UPDATE-transfer',
            memo: 'Wish you were here',
            extraData: JSON.stringify({
              old_owner_id: 'maya.near',
              sender_id: 'maya.near',
              memo: 'Wish you were here',
            }),
          },
        ],
      },
    },
  }),
}));

afterEach(() => {
  cleanup();
});

function postcardPeek(
  partial: Partial<PortfolioHoldingPeek> = {}
): PortfolioHoldingPeek {
  return {
    tokenId: 'postcard-note:1',
    title: 'Postcard Note',
    mediaUrl: 'https://cdn.example/postcard.png',
    collectionId: 'postcard-note',
    creatorId: 'alice.near',
    mediumKind: 'postcard',
    href: '/collection/postcard-note',
    actionLabel: 'Open',
    kindLabel: 'Postcard',
    ...partial,
  };
}

function postcardEdition(
  tokenId: string,
  partial: Partial<OwnedScarceItem> = {}
): OwnedScarceItem {
  return {
    tokenId,
    title: 'Harbor Card',
    ownerId: HOLDER,
    listingKind: null,
    mediumKind: 'postcard',
    collectionId: 'harbor-card',
    mediaUrl: 'https://cdn.example/harbor.png',
    ...partial,
  };
}

describe('held postcard flip on collectibles surfaces', () => {
  it('flips a lone held shelf postcard to the transfer note', async () => {
    render(<CollectiblesHoldingRow item={postcardPeek()} viewerHolds />);
    const flip = screen.getByRole('button', { name: 'Show postcard back' });
    fireEvent.click(flip);
    expect(flip.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => {
      expect(screen.getByText('Wish you were here')).toBeTruthy();
    });
    expect(
      screen.getByRole('link', { name: /maya/i }).getAttribute('href')
    ).toContain('maya.near');
    expect(screen.getByText(/2024/)).toBeTruthy();
  });

  it('does not mount the flip on a grouped shelf row or a visitor copy', () => {
    const { rerender } = render(
      <CollectiblesHoldingRow
        item={postcardPeek({ tokenId: 'harbor-card:1', title: 'Harbor Card' })}
        editionCount={2}
        viewerHolds
        onOpenEditions={() => {}}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();

    rerender(
      <CollectiblesHoldingRow item={postcardPeek()} viewerHolds={false} />
    );
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();
  });

  it('flips a held postcard copy in the editions list to the transfer note', async () => {
    render(
      <HeldEditionList
        editions={[
          postcardEdition('harbor-card:1'),
          postcardEdition('harbor-card:2'),
        ]}
        choose="open"
        onChoose={() => {}}
      />
    );
    const flips = screen.getAllByRole('button', { name: 'Show postcard back' });
    expect(flips).toHaveLength(2);
    fireEvent.click(flips[0]!);
    const flipped = document.querySelector('.postcard-flip[data-face="back"]');
    expect(flipped).toBeTruthy();
    await waitFor(() => {
      expect(flipped?.textContent).toContain('Wish you were here');
    });
    expect(flipped?.textContent).toMatch(/2024/);
    expect(
      flipped?.querySelector('.postcard-flip-sender')?.getAttribute('href')
    ).toContain('maya.near');
    expect(
      screen.getByRole('button', { name: 'Open drop for #1' })
    ).toBeTruthy();
  });

  it('leaves a non-postcard edition cover unflipped', () => {
    render(
      <HeldEditionList
        editions={[
          {
            tokenId: 'night-drive:1',
            title: 'Night Drive',
            ownerId: HOLDER,
            listingKind: null,
            mediumKind: 'audio',
            mediaUrl: 'https://cdn.example/night.png',
          },
          {
            tokenId: 'night-drive:3',
            title: 'Night Drive',
            ownerId: HOLDER,
            listingKind: null,
            mediumKind: 'audio',
            mediaUrl: 'https://cdn.example/night.png',
          },
        ]}
        choose="open"
        onChoose={() => {}}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();
  });
});
