import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearHiddenOwnedTokens,
  filterHiddenOwnedTokens,
  hideOwnedTokens,
  ownedTokenIsHidden,
  revealOwnedTokens,
} from '@/features/market/owned-token-hide';

describe('owned token hide', () => {
  beforeEach(() => {
    clearHiddenOwnedTokens();
  });

  it('drops a hidden copy from a lagging owned page', () => {
    hideOwnedTokens('Alice.near', ['night-drive:1'], 1_000);
    expect(
      filterHiddenOwnedTokens(
        'alice.near',
        [{ tokenId: 'night-drive:1' }, { tokenId: 'night-drive:2' }],
        1_500
      )
    ).toEqual([{ tokenId: 'night-drive:2' }]);
    expect(ownedTokenIsHidden('alice.near', 'night-drive:1', 1_500)).toBe(true);
  });

  it('lets a later fetch paint the copy again after the lag window', () => {
    hideOwnedTokens('alice.near', ['night-drive:1'], 1_000);
    expect(
      filterHiddenOwnedTokens(
        'alice.near',
        [{ tokenId: 'night-drive:1' }],
        1_000 + 30_000 + 1
      )
    ).toEqual([{ tokenId: 'night-drive:1' }]);
  });

  it('reveals a copy that just arrived', () => {
    hideOwnedTokens('alice.near', ['night-drive:1'], 1_000);
    revealOwnedTokens('alice.near', ['night-drive:1']);
    expect(ownedTokenIsHidden('alice.near', 'night-drive:1', 1_100)).toBe(
      false
    );
  });
});
