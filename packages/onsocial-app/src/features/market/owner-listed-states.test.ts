// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  invalidateOwnedVaultCache,
  sharedOwnerListedStates,
} from '@/features/market/owned-vault-cache';

describe('owner listed states', () => {
  it('reads an owner’s listings once until holdings refresh', async () => {
    invalidateOwnedVaultCache();
    const read = vi.fn(async () => new Map());
    await sharedOwnerListedStates('alice.near', read);
    await sharedOwnerListedStates('Alice.near', read);
    expect(read).toHaveBeenCalledOnce();
    invalidateOwnedVaultCache('alice.near');
    await sharedOwnerListedStates('alice.near', read);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
