/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeldEditionList } from '@/features/collectibles/held-editions-sheet';
import {
  ownedScarceFromPeek,
  toPortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';

const HOLDER = 'holder.near';
let walletAccount: string | null = HOLDER;

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({ accountId: walletAccount }),
}));

afterEach(() => {
  cleanup();
  walletAccount = HOLDER;
});

function notedEditions() {
  return ['harbor-note:1', 'harbor-note:2'].map((tokenId) =>
    ownedScarceFromPeek(
      toPortfolioHoldingPeek({
        tokenId,
        title: 'Harbor Note',
        ownerId: HOLDER,
        listingKind: null,
        mediumKind: 'audio',
        collectionId: 'harbor-note',
        mediaUrl: 'https://cdn.example/harbor.png',
        noteMemo: 'Wish you were here',
        noteSenderId: 'maya.near',
      })
    )
  );
}

describe('editions note envelope from series and hub peeks', () => {
  it('shows the envelope for the owner when peeks carry the holder', () => {
    render(
      <HeldEditionList
        editions={notedEditions()}
        choose="open"
        onChoose={() => {}}
        onOpenNote={() => {}}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Note for Edition #1' })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Note for Edition #2' })
    ).toBeTruthy();
  });

  it('hides the envelope from a visitor', () => {
    walletAccount = 'visitor.near';
    render(
      <HeldEditionList
        editions={notedEditions()}
        choose="open"
        onChoose={() => {}}
        onOpenNote={() => {}}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Note for Edition #1' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Note for Edition #2' })
    ).toBeNull();
  });

  it('hides the envelope when the peek dropped the holder', () => {
    const editions = notedEditions().map((item) => ({ ...item, ownerId: '' }));
    render(
      <HeldEditionList
        editions={editions}
        choose="open"
        onChoose={() => {}}
        onOpenNote={() => {}}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Note for Edition #1' })
    ).toBeNull();
  });
});
