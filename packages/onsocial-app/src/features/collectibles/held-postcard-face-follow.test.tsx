/** @vitest-environment jsdom */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeldEditionFollow } from '@/features/collectibles/held-edition-follow';
import type { OwnedScarceItem } from '@/features/market/market-listings';

const HOLDER = 'holder.near';
const prefetchPostcardBack = vi.hoisted(() =>
  vi.fn(async () => ({ kind: 'note' as const }))
);

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({ accountId: HOLDER }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));

vi.mock('@/features/scarces/drop-place-open', () => ({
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
  prefetchPostcardBack,
  clearPostcardBackAhead: () => {},
}));

vi.mock('@/features/collectibles/held-editions-sheet', () => ({
  HeldEditionsSheet: (props: {
    editions: OwnedScarceItem[];
    onUse?: (item: OwnedScarceItem) => void;
  }) => (
    <div>
      {props.editions.map((item) => (
        <button
          key={item.tokenId}
          type="button"
          onClick={() => props.onUse?.(item)}
        >
          {`Use ${item.tokenId}`}
        </button>
      ))}
    </div>
  ),
}));

interface FaceCall {
  tokenId: string;
  title: string;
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
      />
    ) : null;
  },
}));

afterEach(() => {
  cleanup();
  faceCalls.length = 0;
  prefetchPostcardBack.mockClear();
});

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

describe('held postcard face from the editions follow', () => {
  it('warms held postcard notes while the edition list is open', () => {
    render(
      <HeldEditionFollow
        open
        title="Harbor Card"
        editions={[
          postcardEdition('harbor-card:1'),
          postcardEdition('harbor-card:2'),
        ]}
        choose="open"
        onClose={() => {}}
      />
    );
    expect(prefetchPostcardBack).toHaveBeenCalledWith('harbor-card:1');
    expect(prefetchPostcardBack).toHaveBeenCalledWith('harbor-card:2');
  });

  it('opens the chosen copy with its seat and walks held copies', () => {
    render(
      <HeldEditionFollow
        open
        title="Harbor Card"
        editions={[
          postcardEdition('harbor-card:1'),
          postcardEdition('harbor-card:2'),
        ]}
        choose="open"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use harbor-card:1' }));
    let face = screen.getByTestId('postcard-face');
    expect(face.getAttribute('data-token')).toBe('harbor-card:1');
    expect(face.getAttribute('data-title')).toBe('Harbor Card · #1');
    const opened = faceCalls.find((c) => c.tokenId === 'harbor-card:1');
    expect(opened?.onPrev).toBeUndefined();
    expect(opened?.onNext).toBeTypeOf('function');
    expect(opened?.warmTokenIds).toEqual(['harbor-card:2']);

    act(() => {
      opened?.onNext?.();
    });
    face = screen.getByTestId('postcard-face');
    expect(face.getAttribute('data-token')).toBe('harbor-card:2');
    expect(face.getAttribute('data-title')).toBe('Harbor Card · #2');
    const second = faceCalls.find((c) => c.tokenId === 'harbor-card:2');
    expect(second?.onPrev).toBeTypeOf('function');
    expect(second?.onNext).toBeUndefined();
    expect(second?.warmTokenIds).toEqual(['harbor-card:1']);
  });

  it('ignores copies the viewer does not hold', () => {
    render(
      <HeldEditionFollow
        open
        title="Harbor Card"
        editions={[
          postcardEdition('harbor-card:1'),
          postcardEdition('harbor-card:2', { ownerId: 'someone-else.near' }),
        ]}
        choose="open"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use harbor-card:1' }));
    const face = screen.getByTestId('postcard-face');
    expect(face.getAttribute('data-token')).toBe('harbor-card:1');
    const opened = faceCalls.find((c) => c.tokenId === 'harbor-card:1');
    expect(opened?.onPrev).toBeUndefined();
    expect(opened?.onNext).toBeUndefined();
    expect(opened?.warmTokenIds).toEqual([]);
  });
});
