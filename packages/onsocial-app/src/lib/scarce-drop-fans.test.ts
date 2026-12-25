import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearDropFanIdsCache,
  coalesceDropFanIds,
  dropFanIdsFromReactions,
  isDropListFanPath,
  loadDropFanIds,
  peekDropFanIds,
  rememberDropFanIds,
} from '@/lib/scarce-drop-fans';

const { graphql } = vi.hoisted(() => ({ graphql: vi.fn() }));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({ query: { graphql } }),
}));

afterEach(() => {
  clearDropFanIdsCache();
});

describe('drop list fans', () => {
  it('keeps loves on this drop and its tracks', () => {
    expect(isDropListFanPath('night', 'scarce/night')).toBe(true);
    expect(isDropListFanPath('night', 'alice.near/scarce/night')).toBe(true);
    expect(isDropListFanPath('night', 'alice.near/scarce/night/')).toBe(true);
    expect(
      isDropListFanPath('night', 'alice.near/scarce/night/track/bafk')
    ).toBe(true);
    expect(isDropListFanPath('night', 'alice.near/scarce/night-drive')).toBe(
      false
    );
    expect(
      isDropListFanPath('night', 'alice.near/scarce/night-drive/track/bafk')
    ).toBe(false);
    expect(isDropListFanPath('night', 'alice.near/post/1')).toBe(false);
  });

  it('lists each fan once and leaves the creator out', () => {
    expect(
      dropFanIdsFromReactions(
        [
          { accountId: 'ada.near', path: 'bob.near/scarce/night/track/a' },
          { accountId: 'ada.near', path: 'bob.near/scarce/night' },
          { accountId: ' bob.near ', path: 'bob.near/scarce/night' },
          { accountId: 'cy.near', path: 'bob.near/scarce/other' },
          { accountId: '', path: 'bob.near/scarce/night' },
          { accountId: 'bo.near', path: 'bob.near/scarce/night/track/b' },
        ],
        'night',
        'bob.near'
      )
    ).toEqual(['ada.near', 'bo.near']);
  });

  it('starts with an empty peek before any warm load', () => {
    expect(peekDropFanIds('bob.near', 'night')).toBeNull();
  });

  it('write-through love seats win over a stale empty warm peek', () => {
    rememberDropFanIds('bob.near', 'night', []);
    expect(peekDropFanIds('bob.near', 'night')).toEqual([]);
    rememberDropFanIds('bob.near', 'night', ['ada.near']);
    expect(peekDropFanIds('bob.near', 'night')).toEqual(['ada.near']);
    expect(coalesceDropFanIds([], ['ada.near'])).toEqual(['ada.near']);
    expect(coalesceDropFanIds(['ada.near'], [])).toEqual([]);
  });

  it('keeps a write-through roster over a warm read that lands later', async () => {
    let finish!: (rows: Array<{ accountId: string; path: string }>) => void;
    graphql.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = (rows) => resolve({ data: { reactionsCurrent: rows } });
        })
    );
    const warm = loadDropFanIds('bob.near', 'night');
    rememberDropFanIds('bob.near', 'night', ['ada.near']);
    finish([{ accountId: 'cy.near', path: 'bob.near/scarce/night' }]);
    await expect(warm).resolves.toEqual(['ada.near']);
    expect(peekDropFanIds('bob.near', 'night')).toEqual(['ada.near']);
  });
});
