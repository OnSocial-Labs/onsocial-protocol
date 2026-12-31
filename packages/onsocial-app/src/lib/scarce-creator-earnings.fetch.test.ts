import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScarcesEventRow } from '@onsocial/sdk';

const graph = vi.hoisted(() => ({
  creatorEarnings: vi.fn(),
  creatorEarningsTotal: vi.fn(),
  collectionCurrent: vi.fn(),
}));

const posts = vi.hoisted(() => ({
  fail: false,
}));

const chain = vi.hoisted(() => ({
  viewNearContract: vi.fn(),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        creatorEarnings: graph.creatorEarnings,
        creatorEarningsTotal: graph.creatorEarningsTotal,
        collectionCurrent: graph.collectionCurrent,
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
    viewNearContract: chain.viewNearContract,
  };
});

vi.mock('@/lib/post-routes', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/post-routes')>(
      '@/lib/post-routes'
    );
  return {
    ...actual,
    resolvePostThreadHrefsFromSourcePaths: async (
      paths: Array<string | undefined>
    ) => {
      if (posts.fail) throw new Error('post lookup failed');
      const out = new Map<string, string>();
      for (const path of paths) {
        if (!path) continue;
        const match = path.match(/^(.+)\/post\/(.+)$/);
        if (match?.[1] && match[2]) {
          out.set(path, `/@${match[1]}/posts/${match[2]}`);
        }
      }
      return out;
    },
  };
});

import {
  fetchScarceCreatorEarnings,
  fetchScarceCreatorEarningsTotal,
} from '@/lib/scarce-creator-earnings';

function event(partial: Partial<ScarcesEventRow>): ScarcesEventRow {
  return {
    eventType: 'LAZY_LISTING_UPDATE',
    operation: 'purchased',
    author: 'buyer.near',
    blockHeight: 1,
    blockTimestamp: 1,
    tokenId: 's:1',
    collectionId: null,
    listingId: null,
    ownerId: null,
    creatorId: 'creator.near',
    buyerId: 'buyer.near',
    sellerId: null,
    bidder: null,
    accountId: null,
    appId: null,
    scarceContractId: null,
    amount: null,
    price: '1000000000000000000000000',
    oldPrice: null,
    newPrice: null,
    bidAmount: null,
    marketplaceFee: null,
    appPoolAmount: null,
    creatorPayment: '1000000000000000000000000',
    usdE6: null,
    quantity: null,
    totalSupply: null,
    redeemCount: null,
    maxRedeems: null,
    reservePrice: null,
    buyNowPrice: null,
    expiresAt: null,
    reason: null,
    memo: null,
    extraData: JSON.stringify({ title: 'Print' }),
    ...partial,
  };
}

beforeEach(() => {
  graph.creatorEarnings.mockReset();
  graph.creatorEarningsTotal.mockReset();
  graph.collectionCurrent.mockReset().mockResolvedValue(null);
  chain.viewNearContract.mockReset().mockResolvedValue(null);
  posts.fail = false;
});

describe('fetchScarceCreatorEarningsTotal', () => {
  it('returns the indexer lifetime total, not a page sum', async () => {
    graph.creatorEarningsTotal.mockResolvedValue({
      totalYocto: '41000000000000000000000000',
      salesYocto: '41000000000000000000000000',
      royaltiesYocto: '0',
    });
    await expect(
      fetchScarceCreatorEarningsTotal('creator.near')
    ).resolves.toEqual({
      totalYocto: '41000000000000000000000000',
      salesYocto: '41000000000000000000000000',
      royaltiesYocto: '0',
    });
    expect(graph.creatorEarnings).not.toHaveBeenCalled();
  });
});

describe('fetchScarceCreatorEarnings', () => {
  it('keeps the recent list paginated and does not sum the page', async () => {
    const rows = Array.from({ length: 40 }, (_, index) =>
      event({
        blockHeight: index + 1,
        extraData: JSON.stringify({ title: `Print ${index}` }),
      })
    );
    graph.creatorEarnings.mockResolvedValue(rows);
    const page = await fetchScarceCreatorEarnings('creator.near', {
      limit: 40,
    });
    expect(page.items).toHaveLength(40);
    expect(page.hasMore).toBe(true);
    expect(page).not.toHaveProperty('totalYocto');
    expect(graph.creatorEarnings).toHaveBeenCalledWith('creator.near', {
      limit: 40,
      offset: 0,
    });
    expect(graph.creatorEarningsTotal).not.toHaveBeenCalled();
  });

  it('drops a zero creator payment and falls back to price only when payment is missing', async () => {
    graph.creatorEarnings.mockResolvedValue([
      event({
        creatorPayment: '0',
        price: '9000000000000000000000000',
        extraData: JSON.stringify({ title: 'Zero pay' }),
      }),
      event({
        creatorPayment: null,
        price: '2000000000000000000000000',
        extraData: JSON.stringify({ title: 'Price fallback' }),
      }),
      event({
        creatorPayment: 'nope',
        price: '3000000000000000000000000',
        extraData: JSON.stringify({ title: 'Invalid pay' }),
      }),
      event({
        operation: 'royalty_paid',
        creatorPayment: '400000000000000000000000',
        price: '1000000000000000000000000',
        extraData: JSON.stringify({ title: 'Royalty' }),
      }),
    ]);
    const page = await fetchScarceCreatorEarnings('creator.near');
    expect(
      page.items.map((row) => [row.title, row.paymentYocto, row.kind])
    ).toEqual([
      ['Price fallback', '2000000000000000000000000', 'sale'],
      ['Invalid pay', '3000000000000000000000000', 'sale'],
      ['Royalty', '400000000000000000000000', 'royalty'],
    ]);
  });

  it('keeps paging open when the indexer page is full', async () => {
    graph.creatorEarnings.mockResolvedValue(
      Array.from({ length: 40 }, (_, index) =>
        event({
          id: `sale-${index}`,
          paymentYocto: '1000000000000000000000000',
          extraData: JSON.stringify({ title: `Print ${index}` }),
        })
      )
    );
    const page = await fetchScarceCreatorEarnings('creator.near', {
      limit: 40,
      offset: 40,
    });
    expect(page.hasMore).toBe(true);
    expect(graph.creatorEarnings).toHaveBeenCalledWith('creator.near', {
      limit: 40,
      offset: 40,
    });
  });

  it('fills lazy, royalty, and collection titles from the same sources as main', async () => {
    graph.creatorEarnings.mockResolvedValue([
      event({
        id: 'lazy-s338',
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        tokenId: 's:338',
        listingId: 'll:337',
        extraData:
          '{"listing_id":"ll:337","token_id":"s:338","token_ids":["s:338"],"quantity":1,"remaining":4}',
        paymentYocto: '98500000000000000000000',
      }),
      event({
        id: 'royalty-s338',
        eventType: 'SCARCE_UPDATE',
        operation: 'royalty_paid',
        tokenId: 's:338',
        listingId: null,
        extraData:
          '{"token_id":"s:338","creator_payment":"24500000000000000000000","price":"500000000000000000000000"}',
        creatorPayment: '24500000000000000000000',
        price: '500000000000000000000000',
        paymentYocto: '24500000000000000000000',
      }),
      event({
        id: 'royalty-collection',
        eventType: 'SCARCE_UPDATE',
        operation: 'royalty_paid',
        tokenId: 'royalty-test:1',
        listingId: null,
        extraData: '{"token_id":"royalty-test:1"}',
        paymentYocto: '1000000000000000000000000',
      }),
      event({
        id: 'drop-sale',
        eventType: 'COLLECTION_UPDATE',
        operation: 'purchase',
        tokenId: null,
        listingId: null,
        collectionId: 'onsocial-music-album-1-2elrg0',
        extraData:
          '{"collection_id":"onsocial-music-album-1-2elrg0","token_ids":["onsocial-music-album-1-2elrg0:1"]}',
        paymentYocto: '1000000000000000000000000',
      }),
      event({
        id: 'lazy-multi',
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        tokenId: 's:401',
        listingId: 'll:400',
        extraData:
          '{"listing_id":"ll:400","token_id":"s:401","token_ids":["s:401","s:402"],"quantity":2}',
        paymentYocto: '2000000000000000000000000',
      }),
    ]);
    chain.viewNearContract.mockImplementation(
      async (
        _contract: string,
        method: string,
        args: { token_id?: string }
      ) => {
        if (method !== 'nft_token') return null;
        if (args.token_id === 's:338' || args.token_id === 's:401') {
          return {
            metadata: {
              title:
                args.token_id === 's:338'
                  ? "What's up #OnSocial"
                  : 'Lazy Art #1',
              extra: JSON.stringify({
                sourcePost: {
                  path:
                    args.token_id === 's:338'
                      ? 'test03.onsocial.testnet/post/1784378071325'
                      : 'onsocial.testnet/post/1',
                },
              }),
            },
          };
        }
        if (args.token_id === 'royalty-test:1') {
          return { metadata: { title: 'Royalty Test #{}', extra: null } };
        }
        return null;
      }
    );
    graph.collectionCurrent.mockResolvedValue({
      collectionId: 'onsocial-music-album-1-2elrg0',
      title: 'Onsocial music album #1',
      sourcePostPath: null,
      banned: false,
    });

    const page = await fetchScarceCreatorEarnings('creator.near');
    expect(page.items.map((row) => [row.title, row.postHref ?? null])).toEqual([
      ["What's up #OnSocial", '/@test03.onsocial.testnet/posts/1784378071325'],
      ["What's up #OnSocial", '/@test03.onsocial.testnet/posts/1784378071325'],
      ['Royalty Test #{}', null],
      ['Onsocial music album #1', null],
      ['Lazy Art #1', '/@onsocial.testnet/posts/1'],
    ]);
    expect(chain.viewNearContract).toHaveBeenCalledWith(
      'scarces.onsocial.testnet',
      'nft_token',
      { token_id: 's:338' }
    );
    expect(chain.viewNearContract).toHaveBeenCalledWith(
      'scarces.onsocial.testnet',
      'nft_token',
      { token_id: 'royalty-test:1' }
    );
    expect(graph.collectionCurrent).toHaveBeenCalledWith(
      'onsocial-music-album-1-2elrg0'
    );
  });

  it('keeps a resolved title when the post lookup fails', async () => {
    posts.fail = true;
    graph.creatorEarnings.mockResolvedValue([
      event({
        id: 'lazy-s338',
        tokenId: 's:338',
        listingId: 'll:337',
        extraData: '{"listing_id":"ll:337","token_id":"s:338"}',
        paymentYocto: '98500000000000000000000',
      }),
    ]);
    chain.viewNearContract.mockResolvedValue({
      metadata: {
        title: "What's up #OnSocial",
        extra: JSON.stringify({
          sourcePost: { path: 'test03.onsocial.testnet/post/1784378071325' },
        }),
      },
    });
    const page = await fetchScarceCreatorEarnings('creator.near');
    expect(page.items[0]?.title).toBe("What's up #OnSocial");
    expect(page.items[0]?.postHref).toBeUndefined();
  });

  it('keeps indexer titles when enrich is off', async () => {
    graph.creatorEarnings.mockResolvedValue([
      event({
        id: 'lazy-s338',
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        tokenId: 's:338',
        listingId: 'll:337',
        extraData:
          '{"listing_id":"ll:337","token_id":"s:338","token_ids":["s:338"]}',
        paymentYocto: '98500000000000000000000',
      }),
    ]);
    const page = await fetchScarceCreatorEarnings('creator.near', {
      enrich: false,
    });
    expect(page.items).toHaveLength(1);
    expect(chain.viewNearContract).not.toHaveBeenCalled();
  });
});
