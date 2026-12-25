import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getOne, getMany, statsForAccounts, fetchOwned, serverClient } =
  vi.hoisted(() => {
    const getOne = vi.fn();
    const getMany = vi.fn();
    const statsForAccounts = vi.fn();
    const serverClient = {
      social: { getOne },
      profiles: {
        getMany,
        avatarMedia: () => null,
        avatarUrl: () => null,
      },
      query: { profiles: { statsForAccounts } },
    };
    return {
      getOne,
      getMany,
      statsForAccounts,
      fetchOwned: vi.fn(),
      serverClient,
    };
  });

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => serverClient,
}));

vi.mock('@/features/market/market-listings', () => ({
  fetchOwnedScarcesPage: (...args: unknown[]) => fetchOwned(...args),
  VAULT_OWNED_MAX_TOKENS: 5000,
}));

import { loadCollectiblesPageData } from '@/lib/load-collectibles-page';

describe('collectibles SSR creator faces', () => {
  beforeEach(() => {
    getOne.mockReset();
    getMany.mockReset();
    statsForAccounts.mockReset();
    fetchOwned.mockReset();
  });

  it('reads faces from the indexer and does not call social.getOne', async () => {
    fetchOwned.mockResolvedValue({
      items: [{ creatorId: 'alice.near' }],
    });
    getMany.mockResolvedValue({
      'alice.near': { name: 'Alice', avatar: null },
    });
    statsForAccounts.mockResolvedValue([]);

    const page = await loadCollectiblesPageData('alice.near');

    expect(fetchOwned).toHaveBeenCalledWith(
      'alice.near',
      expect.objectContaining({
        client: serverClient,
        maxTokens: 5000,
      })
    );
    expect(getMany).toHaveBeenCalledWith(['alice.near']);
    expect(statsForAccounts).toHaveBeenCalledWith(['alice.near']);
    expect(page.creatorFaces?.['alice.near']?.displayName).toBe('Alice');
    expect(getOne).not.toHaveBeenCalled();
  });
});
