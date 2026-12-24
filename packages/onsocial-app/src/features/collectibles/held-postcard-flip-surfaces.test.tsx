/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollectiblesHoldingRow } from '@/features/collectibles/collectibles-holding-row';
import { HeldEditionList } from '@/features/collectibles/held-editions-sheet';
import type { OwnedScarceItem } from '@/features/market/market-listings';
import type { PortfolioHoldingPeek } from '@/lib/portfolio-holdings';

const HOLDER = 'holder.near';

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({ accountId: HOLDER }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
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

vi.mock('@/features/scarces/postcard-back-ahead', () => ({
  peekPostcardBack: () => null,
  prefetchPostcardBack: async () => ({ kind: 'note' }),
  clearPostcardBackAhead: () => {},
}));

interface FaceCall {
  tokenId: string;
  title: string;
  resumeFace?: 'front' | 'back';
  onPrev?: () => void;
  onNext?: () => void;
  warmTokenIds?: readonly string[];
}
const faceCalls: FaceCall[] = [];

vi.mock('@/features/scarces/held-postcard-face', () => ({
  HeldPostcardFace: (props: FaceCall & { open: boolean }) => {
    if (props.open && !faceCalls.some((c) => c.tokenId === props.tokenId)) {
      faceCalls.push(props);
    }
    return props.open ? (
      <div
        data-testid="postcard-face"
        data-token={props.tokenId}
        data-title={props.title}
        data-resume={props.resumeFace ?? 'front'}
      />
    ) : null;
  },
}));

vi.mock('@/features/scarces/scarce-note-sheet', () => ({
  ScarceNoteSheet: ({ open }: { open: boolean }) =>
    open ? <div data-testid="note-sheet" /> : null,
}));

vi.mock('@/features/scarces/scarce-token-history-sheet', () => ({
  ScarceTokenHistorySheet: () => null,
}));

vi.mock('@/components/discovery/discovery-party-stack', () => ({
  DiscoveryPartyStack: () => null,
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        tokenHistory: async () => [],
      },
    },
  }),
}));

afterEach(() => {
  cleanup();
  faceCalls.length = 0;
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

describe('held postcard face on collectibles surfaces', () => {
  it('opens the face from a lone held shelf postcard — no inline flip', () => {
    render(<CollectiblesHoldingRow item={postcardPeek()} viewerHolds />);
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Postcard Note' }));
    const face = screen.getByTestId('postcard-face');
    expect(face.getAttribute('data-token')).toBe('postcard-note:1');
    expect(face.getAttribute('data-title')).toBe('Postcard Note');
  });

  it('keeps a grouped shelf row and a visitor copy on the drop — no face', () => {
    const { rerender } = render(
      <CollectiblesHoldingRow
        item={postcardPeek({ tokenId: 'harbor-card:1', title: 'Harbor Card' })}
        editionCount={2}
        viewerHolds
        onOpenEditions={() => {}}
      />
    );
    expect(screen.queryByTestId('postcard-face')).toBeNull();

    rerender(
      <CollectiblesHoldingRow item={postcardPeek()} viewerHolds={false} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Postcard Note' }));
    expect(screen.queryByTestId('postcard-face')).toBeNull();
  });

  it('shows a use pill per held postcard copy in the editions list', () => {
    const onUse = vi.fn();
    render(
      <HeldEditionList
        editions={[
          postcardEdition('harbor-card:1'),
          postcardEdition('harbor-card:2'),
        ]}
        choose="open"
        onChoose={() => {}}
        onUse={onUse}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();
    expect(document.querySelectorAll('img.held-edition-cover')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Open #1' }));
    expect(onUse).toHaveBeenCalledWith(
      expect.objectContaining({ tokenId: 'harbor-card:1' })
    );
    expect(screen.getByRole('button', { name: 'Open #2' })).toBeTruthy();
  });

  it('opens a held postcard envelope on the flipped back', () => {
    render(
      <CollectiblesHoldingRow
        item={postcardPeek({ noteMemo: 'Wish you were here' })}
        isSelf
        viewerHolds
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Note for Postcard Note' })
    );
    const face = screen.getByTestId('postcard-face');
    expect(face.getAttribute('data-token')).toBe('postcard-note:1');
    expect(face.getAttribute('data-resume')).toBe('back');
    expect(screen.queryByTestId('note-sheet')).toBeNull();
  });

  it('opens the note sheet from a postcard envelope when the viewer does not hold it', () => {
    render(
      <CollectiblesHoldingRow
        item={postcardPeek({ noteMemo: 'Wish you were here' })}
        isSelf
        viewerHolds={false}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Note for Postcard Note' })
    );
    expect(screen.queryByTestId('postcard-face')).toBeNull();
    expect(screen.getByTestId('note-sheet')).toBeTruthy();
  });

  it('leaves a non-postcard edition without a use pill or face', () => {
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
        onUse={() => {}}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Show postcard back' })
    ).toBeNull();
    expect(screen.queryByTestId('postcard-face')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Play/ })).toHaveLength(2);
  });
});
