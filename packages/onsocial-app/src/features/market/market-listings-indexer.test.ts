import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const activeListings = vi.fn();
const ownedBy = vi.fn();
const collectionCurrent = vi.fn();
const collectionsCurrentByIds = vi.fn();
const tokensCurrentByIds = vi.fn();
const viewNearContract = vi.fn();

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        activeListings,
        ownedBy,
        collectionCurrent,
        collectionsCurrentByIds,
        tokensCurrentByIds,
      },
    },
  }),
}));

vi.mock('@/lib/app-near-rpc', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/app-near-rpc')>(
      '@/lib/app-near-rpc'
    );
  return {
    ...actual,
    viewNearContract: (...args: unknown[]) => viewNearContract(...args),
  };
});

const resolvePostThreadHrefsFromSourcePaths = vi.hoisted(() =>
  vi.fn(async () => new Map<string, string>())
);

vi.mock('@/lib/post-routes', () => ({
  resolvePostThreadHrefsFromSourcePaths,
}));

import {
  clearOwnerTokenMetaCache,
  fetchLiveListingsForCreator,
  fetchMarketListings,
  fetchOwnedScarcesAll,
  fetchOwnedScarcesForCollection,
  fetchOwnedScarcesPage,
  invalidateLiveListingsCache,
} from '@/features/market/market-listings';
import { invalidateOwnedVaultCache } from '@/features/market/owned-vault-cache';

const ONE_NEAR_YOCTO = '1000000000000000000000000';

describe('indexer-first market listings', () => {
  beforeEach(() => {
    invalidateLiveListingsCache();
    invalidateOwnedVaultCache();
    clearOwnerTokenMetaCache();
    activeListings.mockReset();
    ownedBy.mockReset();
    collectionCurrent.mockReset();
    collectionsCurrentByIds.mockReset();
    tokensCurrentByIds.mockReset();
    tokensCurrentByIds.mockResolvedValue([]);
    viewNearContract.mockReset();
    resolvePostThreadHrefsFromSourcePaths.mockReset();
    resolvePostThreadHrefsFromSourcePaths.mockResolvedValue(new Map());
  });

  afterEach(() => {
    invalidateLiveListingsCache();
    invalidateOwnedVaultCache();
  });

  it('fetchLiveListingsForCreator uses activeListings and never RPC', async () => {
    activeListings.mockResolvedValue([
      {
        listingKey: 'lazy:ll:1',
        kind: 'lazy',
        listingId: 'll:1',
        tokenId: null,
        sellerId: 'alice.near',
        creatorId: 'alice.near',
        appId: null,
        price: '1',
        usdE6: '50000000',
        priceNumeric: '1',
        reservePrice: null,
        buyNowPrice: null,
        highestBid: null,
        bidCount: null,
        copies: 10,
        remaining: 7,
        mintedCount: 3,
        expiresAt: null,
        title: 'Night Drive',
        media: 'ipfs://bafycover',
        sourcePostPath: 'alice.near/post/p1',
        cardBg: null,
        extraJson: null,
        listedBlockHeight: 1,
        listedBlockTimestamp: Date.now(),
        updatedBlockHeight: 1,
        updatedBlockTimestamp: Date.now(),
      },
    ]);

    const items = await fetchLiveListingsForCreator('alice.near');

    expect(activeListings).toHaveBeenCalledWith({
      sellerId: 'alice.near',
      kinds: ['lazy'],
      limit: 40,
    });
    expect(viewNearContract).not.toHaveBeenCalled();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'lazy',
      listingId: 'll:1',
      creatorId: 'alice.near',
      title: 'Night Drive',
      remaining: 7,
      sourcePostPath: 'alice.near/post/p1',
      usdE6: '50000000',
    });
    expect(items[0]?.artistId).toBeUndefined();
  });

  it('sets artistId when seller differs from mint creator', async () => {
    activeListings.mockResolvedValue([
      {
        listingKey: 'native:drop-1:2',
        kind: 'native',
        listingId: null,
        tokenId: 'drop-1:2',
        sellerId: 'bob.near',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR_YOCTO,
        priceNumeric: '1',
        reservePrice: null,
        buyNowPrice: null,
        highestBid: null,
        bidCount: null,
        copies: null,
        remaining: null,
        mintedCount: null,
        expiresAt: null,
        title: 'Night Drive #2',
        media: null,
        sourcePostPath: 'alice.near/post/p1',
        cardBg: null,
        extraJson: null,
        listedBlockHeight: 1,
        listedBlockTimestamp: Date.now(),
        updatedBlockHeight: 1,
        updatedBlockTimestamp: Date.now(),
      },
    ]);

    const page = await fetchMarketListings({ limit: 10 });
    expect(page.items[0]).toMatchObject({
      kind: 'native',
      creatorId: 'bob.near',
      artistId: 'alice.near',
      title: 'Night Drive #2',
    });
  });

  it('does not fetch collections to invent artistId when listing omits mint creator', async () => {
    activeListings.mockResolvedValue([
      {
        listingKey: 'native:drop-1:2',
        kind: 'native',
        listingId: null,
        tokenId: 'drop-1:2',
        sellerId: 'greenghost.onsocial.testnet',
        creatorId: null,
        appId: null,
        price: ONE_NEAR_YOCTO,
        priceNumeric: '1',
        reservePrice: null,
        buyNowPrice: null,
        highestBid: null,
        bidCount: null,
        copies: null,
        remaining: null,
        mintedCount: null,
        expiresAt: null,
        title: 'Onsocial music album #1',
        media: null,
        sourcePostPath: null,
        cardBg: null,
        extraJson: JSON.stringify({ kind: 'audio', audioFormat: 'album' }),
        listedBlockHeight: 1,
        listedBlockTimestamp: Date.now(),
        updatedBlockHeight: 1,
        updatedBlockTimestamp: Date.now(),
      },
    ]);

    const page = await fetchMarketListings({ limit: 10 });
    expect(collectionsCurrentByIds).not.toHaveBeenCalled();
    expect(page.items[0]).toMatchObject({
      kind: 'native',
      creatorId: 'greenghost.onsocial.testnet',
      title: 'Onsocial music album #1',
    });
    expect(page.items[0]?.artistId).toBeUndefined();
  });

  it('keeps listing rows when post href lookup fails', async () => {
    activeListings.mockResolvedValue([
      {
        listingKey: 'native:drop-1:2',
        kind: 'native',
        tokenId: 'drop-1:2',
        sellerId: 'bob.near',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR_YOCTO,
        priceNumeric: '1',
        reservePrice: null,
        buyNowPrice: null,
        highestBid: null,
        bidCount: null,
        copies: null,
        remaining: null,
        mintedCount: null,
        expiresAt: null,
        title: 'Night Drive #2',
        media: null,
        sourcePostPath: 'alice.near/post/p1',
        cardBg: null,
        extraJson: null,
        listedBlockHeight: 1,
        listedBlockTimestamp: Date.now(),
        updatedBlockHeight: 1,
        updatedBlockTimestamp: Date.now(),
      },
    ]);
    resolvePostThreadHrefsFromSourcePaths.mockRejectedValue(
      new Error('Authentication required')
    );

    const page = await fetchMarketListings({ limit: 10 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      kind: 'native',
      title: 'Night Drive #2',
      sourcePostPath: 'alice.near/post/p1',
    });
    expect(page.items[0]?.postHref).toBeUndefined();
  });

  it('fetchOwnedScarcesPage uses ownedBy + collectionsCurrentByIds without nft_tokens_for_owner', async () => {
    ownedBy.mockResolvedValue({
      items: [
        {
          tokenId: 'drop-1:2',
          ownerId: 'bob.near',
          burned: false,
          collectionId: 'drop-1',
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 2,
        },
        {
          tokenId: 'drop-2:1',
          ownerId: 'bob.near',
          burned: false,
          collectionId: 'drop-2',
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 2,
        },
      ],
      nextOffset: undefined,
    });
    collectionsCurrentByIds.mockResolvedValue([
      {
        collectionId: 'drop-1',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR_YOCTO,
        allowlistPrice: null,
        totalSupply: 10,
        mintedCount: 2,
        remaining: 8,
        startTime: null,
        endTime: null,
        createdAt: null,
        mintMode: null,
        maxPerWallet: null,
        paused: false,
        cancelled: false,
        banned: false,
        transferable: true,
        renewable: false,
        maxRedeems: null,
        randomAssignment: false,
        uncancellable: false,
        burnable: true,
        appCommissionBps: null,
        // Thin columns — real face lives in metadataTemplate (production shape).
        title: null,
        media: null,
        description: null,
        kind: null,
        metadataTemplate: JSON.stringify({
          title: 'Drop One',
          media: 'bafymediaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          description: 'A drop',
          extra: JSON.stringify({ kind: 'audio', audioFormat: 'single' }),
        }),
        metadata: null,
        extraJson: null,
        royaltyJson: null,
      },
      {
        collectionId: 'drop-2',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR_YOCTO,
        allowlistPrice: null,
        totalSupply: 5,
        mintedCount: 1,
        remaining: 4,
        startTime: null,
        endTime: null,
        createdAt: null,
        mintMode: null,
        maxPerWallet: null,
        paused: false,
        cancelled: false,
        banned: false,
        transferable: true,
        renewable: false,
        maxRedeems: null,
        randomAssignment: false,
        uncancellable: false,
        appCommissionBps: null,
        title: null,
        media: null,
        description: null,
        kind: null,
        metadataTemplate: JSON.stringify({
          title: 'Drop Two',
          media: 'bafymediabbbbbbbbbbbbbbbbbbbbbbbbbbb',
          description: 'B drop',
          extra: JSON.stringify({ kind: 'image' }),
        }),
        metadata: null,
        extraJson: null,
        royaltyJson: null,
      },
    ]);
    activeListings.mockResolvedValue([]);

    const page = await fetchOwnedScarcesPage('bob.near');

    expect(ownedBy).toHaveBeenCalledWith('bob.near', {
      limit: 24,
      offset: 0,
    });
    expect(collectionsCurrentByIds).toHaveBeenCalledTimes(1);
    expect(collectionsCurrentByIds).toHaveBeenCalledWith(['drop-1', 'drop-2']);
    expect(collectionCurrent).not.toHaveBeenCalled();
    expect(viewNearContract).not.toHaveBeenCalled();
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      tokenId: 'drop-1:2',
      title: 'Drop One',
      ownerId: 'bob.near',
      collectionId: 'drop-1',
      mediumKind: 'audio',
      listingKind: null,
      transferable: true,
      burnable: true,
    });
    expect(page.items[0]?.mediaUrl).toBeTruthy();
    expect(page.hasMore).toBe(false);
  });

  it('fetchOwnedScarcesForCollection asks ownedBy for that drop only', async () => {
    ownedBy.mockResolvedValue({
      items: [
        {
          tokenId: 'drop-1:2',
          ownerId: 'bob.near',
          burned: false,
          collectionId: 'drop-1',
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 2,
        },
        {
          tokenId: 'drop-1:1',
          ownerId: 'bob.near',
          burned: false,
          collectionId: 'drop-1',
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 1,
        },
      ],
      nextOffset: undefined,
    });
    collectionsCurrentByIds.mockResolvedValue([]);
    activeListings.mockResolvedValue([]);

    const editions = await fetchOwnedScarcesForCollection('bob.near', 'drop-1');

    expect(ownedBy).toHaveBeenCalledTimes(1);
    expect(ownedBy).toHaveBeenCalledWith('bob.near', {
      limit: 24,
      offset: 0,
      collectionId: 'drop-1',
    });
    expect(editions.map((item) => item.tokenId)).toEqual([
      'drop-1:1',
      'drop-1:2',
    ]);
  });

  it('fetchOwnedScarcesPage falls back to RPC when ownedBy fails', async () => {
    ownedBy.mockRejectedValue(new Error('hasura down'));
    viewNearContract.mockImplementation(
      async (_contract: string, method: string) => {
        if (method === 'nft_supply_for_owner') return '1';
        if (method === 'nft_tokens_for_owner') {
          return [
            {
              token_id: 's:99',
              owner_id: 'bob.near',
              metadata: {
                title: 'Solo',
                media: null,
                extra: null,
              },
            },
          ];
        }
        if (method === 'get_sales_by_owner_id') return [];
        throw new Error(`unexpected ${method}`);
      }
    );
    // Indexer listed-state path fails with ownedBy; RPC sales path used after.
    activeListings.mockRejectedValue(new Error('hasura down'));

    const page = await fetchOwnedScarcesPage('bob.near', {
      bypassCache: true,
    });

    expect(viewNearContract).toHaveBeenCalledWith(
      expect.any(String),
      'nft_supply_for_owner',
      expect.objectContaining({ account_id: 'bob.near' })
    );
    expect(viewNearContract).toHaveBeenCalledWith(
      expect.any(String),
      'nft_tokens_for_owner',
      expect.any(Object)
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.tokenId).toBe('s:99');
  });

  it('fetchOwnedScarcesPage rejects when indexer and RPC both fail', async () => {
    ownedBy.mockRejectedValue(new Error('hasura down'));
    viewNearContract.mockRejectedValue(new Error('rpc down'));
    activeListings.mockRejectedValue(new Error('hasura down'));

    await expect(
      fetchOwnedScarcesPage('bob.near', { bypassCache: true })
    ).rejects.toThrow(/rpc down/);
  });

  it('stops hasMore at the Market cap unless maxTokens is raised', async () => {
    ownedBy.mockResolvedValue({
      items: Array.from({ length: 24 }, (_, index) => ({
        tokenId: `drop-${index}:1`,
        ownerId: 'bob.near',
        burned: false,
        collectionId: `drop-${index}`,
        appId: null,
        mintedBlockTimestamp: 1,
        updatedBlockTimestamp: 2,
      })),
      nextOffset: 300,
    });
    collectionsCurrentByIds.mockResolvedValue([]);
    activeListings.mockResolvedValue([]);

    const capped = await fetchOwnedScarcesPage('bob.near', {
      fromEnd: 276,
      pageSize: 24,
      bypassCache: true,
    });
    expect(capped.hasMore).toBe(false);

    const vault = await fetchOwnedScarcesPage('bob.near', {
      fromEnd: 276,
      pageSize: 24,
      maxTokens: 5000,
      bypassCache: true,
    });
    expect(vault.hasMore).toBe(true);
  });

  it('fetchOwnedScarcesAll walks until the indexer is exhausted', async () => {
    ownedBy
      .mockResolvedValueOnce({
        items: [
          {
            tokenId: 'a:1',
            ownerId: 'bob.near',
            burned: false,
            collectionId: 'a',
            appId: null,
            mintedBlockTimestamp: 1,
            updatedBlockTimestamp: 1,
          },
        ],
        nextOffset: 1,
      })
      .mockResolvedValueOnce({
        items: [
          {
            tokenId: 'b:1',
            ownerId: 'bob.near',
            burned: false,
            collectionId: 'b',
            appId: null,
            mintedBlockTimestamp: 1,
            updatedBlockTimestamp: 1,
          },
        ],
        nextOffset: undefined,
      });
    collectionsCurrentByIds.mockResolvedValue([]);
    activeListings.mockResolvedValue([]);

    const all = await fetchOwnedScarcesAll('bob.near', {
      pageSize: 1,
      maxTokens: 5000,
      bypassCache: true,
    });
    expect(all.items.map((item) => item.tokenId)).toEqual(['a:1', 'b:1']);
    expect(all.hasMore).toBe(false);
    expect(ownedBy).toHaveBeenCalledTimes(2);
  });

  it('fills thin solo titles from the token indexer and skips nft_tokens_for_owner', async () => {
    ownedBy.mockResolvedValue({
      items: [
        {
          tokenId: 's:1',
          ownerId: 'bob.near',
          burned: false,
          collectionId: null,
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 1,
        },
      ],
      nextOffset: undefined,
    });
    collectionsCurrentByIds.mockResolvedValue([]);
    tokensCurrentByIds.mockResolvedValue([
      {
        tokenId: 's:1',
        title: 'First note',
        media: 'bafymediaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        metadata: null,
        sourcePostPath: null,
        mediumKind: null,
      },
    ]);
    activeListings.mockResolvedValue([]);

    const page = await fetchOwnedScarcesPage('bob.near', { bypassCache: true });

    expect(tokensCurrentByIds).toHaveBeenCalledWith(['s:1']);
    expect(viewNearContract).not.toHaveBeenCalled();
    expect(page.items[0]?.title).toBe('First note');
    expect(page.items[0]?.mediaUrl).toBeTruthy();
  });

  it('hydrates thin vault rows from one owner token page', async () => {
    ownedBy.mockResolvedValue({
      items: [
        {
          tokenId: 's:1',
          ownerId: 'bob.near',
          burned: false,
          collectionId: null,
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 1,
        },
        {
          tokenId: 's:2',
          ownerId: 'bob.near',
          burned: false,
          collectionId: null,
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 1,
        },
      ],
      nextOffset: undefined,
    });
    collectionsCurrentByIds.mockResolvedValue([]);
    activeListings.mockResolvedValue([]);
    viewNearContract.mockImplementation(
      async (_contract: string, method: string) => {
        if (method === 'nft_tokens_for_owner') {
          return [
            {
              token_id: 's:1',
              owner_id: 'bob.near',
              metadata: { title: 'First note', media: null, extra: null },
            },
            {
              token_id: 's:2',
              owner_id: 'bob.near',
              metadata: { title: 'Second note', media: null, extra: null },
            },
          ];
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    const page = await fetchOwnedScarcesPage('bob.near', { bypassCache: true });

    expect(page.items.map((item) => item.title)).toEqual([
      'First note',
      'Second note',
    ]);
    expect(
      viewNearContract.mock.calls.filter(
        (call) => call[1] === 'nft_tokens_for_owner'
      )
    ).toHaveLength(1);
    expect(
      viewNearContract.mock.calls.some((call) => call[1] === 'nft_token')
    ).toBe(false);
  });

  it('pages owner listings past the first 50', async () => {
    ownedBy.mockResolvedValue({
      items: [
        {
          tokenId: 'drop-1:1',
          ownerId: 'bob.near',
          burned: false,
          collectionId: 'drop-1',
          appId: null,
          mintedBlockTimestamp: 1,
          updatedBlockTimestamp: 1,
        },
      ],
      nextOffset: undefined,
    });
    collectionsCurrentByIds.mockResolvedValue([
      {
        collectionId: 'drop-1',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR_YOCTO,
        allowlistPrice: null,
        totalSupply: 1,
        mintedCount: 1,
        remaining: 0,
        startTime: null,
        endTime: null,
        createdAt: null,
        mintMode: null,
        maxPerWallet: null,
        paused: false,
        cancelled: false,
        banned: false,
        transferable: true,
        renewable: false,
        maxRedeems: null,
        randomAssignment: false,
        uncancellable: false,
        appCommissionBps: null,
        title: 'Drop One',
        media: 'bafymediaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        description: null,
        kind: 'art',
        metadataTemplate: null,
        metadata: null,
        extraJson: null,
        royaltyJson: null,
      },
    ]);
    activeListings.mockImplementation(
      async (opts: { offset?: number; limit?: number }) => {
        if ((opts.offset ?? 0) === 0) {
          return Array.from({ length: 50 }, (_, index) => ({
            listingKey: `native:drop-other:${index}`,
            kind: 'native',
            tokenId: `drop-other:${index}`,
            sellerId: 'bob.near',
            price: ONE_NEAR_YOCTO,
          }));
        }
        return [
          {
            listingKey: 'native:drop-1:1',
            kind: 'native',
            tokenId: 'drop-1:1',
            sellerId: 'bob.near',
            price: ONE_NEAR_YOCTO,
          },
        ];
      }
    );

    const page = await fetchOwnedScarcesPage('bob.near', { bypassCache: true });

    expect(activeListings).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 50, limit: 50 })
    );
    expect(page.items[0]?.listingKind).toBe('fixed');
  });
});
