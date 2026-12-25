import { beforeEach, describe, expect, it } from 'vitest';
import {
  invalidateOwnedVaultCache,
  peekOwnedVaultPage,
  putOwnedVaultPage,
} from '@/features/market/owned-vault-cache';
import {
  clearHiddenOwnedTokens,
  ownedTokenIsHidden,
} from '@/features/market/owned-token-hide';
import {
  clearOwnedCollectionHold,
  peekOwnedCollectionHold,
  rememberOwnedCollectionHold,
} from '@/features/scarces/owned-collection-hold-cache';
import {
  refreshOwnedHoldings,
  sentTransferTokenIds,
} from '@/lib/owned-holdings-refresh';

describe('owned holdings refresh', () => {
  beforeEach(() => {
    invalidateOwnedVaultCache();
    clearHiddenOwnedTokens();
    clearOwnedCollectionHold();
  });

  it('hides sent copies, drops the vault page, and clears a hold on that copy', () => {
    putOwnedVaultPage('alice.near', {
      items: [
        {
          tokenId: 'night-drive:1',
          title: 'Night Drive',
          ownerId: 'alice.near',
          listingKind: null,
          collectionId: 'night-drive',
        },
      ],
      nextFromEnd: 1,
      hasMore: false,
    });
    rememberOwnedCollectionHold('alice.near', 'night-drive', 'night-drive:1');

    refreshOwnedHoldings('alice.near', {
      goneTokenIds: ['night-drive:1'],
      collectionIds: ['night-drive'],
    });

    expect(ownedTokenIsHidden('alice.near', 'night-drive:1')).toBe(true);
    expect(peekOwnedVaultPage('alice.near')).toBeNull();
    expect(
      peekOwnedCollectionHold('alice.near', 'night-drive')
    ).toBeUndefined();
  });

  it('keeps a hold on a remaining copy of the same drop', () => {
    rememberOwnedCollectionHold('alice.near', 'night-drive', 'night-drive:2');
    refreshOwnedHoldings('alice.near', {
      goneTokenIds: ['night-drive:1'],
      collectionIds: ['night-drive'],
    });
    expect(peekOwnedCollectionHold('alice.near', 'night-drive')).toBe(
      'night-drive:2'
    );
  });

  it('clears a hold named by a gone copy even when the drop id is missing', () => {
    rememberOwnedCollectionHold('alice.near', 'thought-drop', 's:66');
    refreshOwnedHoldings('alice.near', {
      goneTokenIds: ['s:66'],
    });
    expect(
      peekOwnedCollectionHold('alice.near', 'thought-drop')
    ).toBeUndefined();
  });

  it('reads every sent copy from a batch transfer', () => {
    expect(
      sentTransferTokenIds({
        tokenId: 'night-drive:1',
        sent: [{ tokenId: 'night-drive:1' }, { tokenId: 'night-drive:4' }],
      })
    ).toEqual(['night-drive:1', 'night-drive:4']);
  });
});
