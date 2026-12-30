import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScarcesEventRow } from '@onsocial/sdk';

const graph = vi.hoisted(() => ({
  creatorEarnings: vi.fn(),
  creatorEarningsTotal: vi.fn(),
  tokensCurrentByIds: vi.fn(),
  tokenFaceEventsByIds: vi.fn(),
  lazyListingCreatedByIds: vi.fn(),
  collectionsCurrentByIds: vi.fn(),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        creatorEarnings: graph.creatorEarnings,
        creatorEarningsTotal: graph.creatorEarningsTotal,
        tokensCurrentByIds: graph.tokensCurrentByIds,
        tokenFaceEventsByIds: graph.tokenFaceEventsByIds,
        lazyListingCreatedByIds: graph.lazyListingCreatedByIds,
        collectionsCurrentByIds: graph.collectionsCurrentByIds,
      },
    },
  }),
}));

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
  graph.tokensCurrentByIds.mockReset().mockResolvedValue([]);
  graph.tokenFaceEventsByIds.mockReset().mockResolvedValue([]);
  graph.lazyListingCreatedByIds.mockReset().mockResolvedValue([]);
  graph.collectionsCurrentByIds.mockReset().mockResolvedValue([]);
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

  it('fills a missing title from batched indexer reads', async () => {
    graph.creatorEarnings.mockResolvedValue([
      event({
        tokenId: 's:9',
        listingId: null,
        extraData: null,
        paymentYocto: '1000000000000000000000000',
      }),
      event({
        tokenId: null,
        listingId: 'll:4',
        extraData: null,
        paymentYocto: '1000000000000000000000000',
      }),
    ]);
    graph.tokensCurrentByIds.mockResolvedValue([
      {
        tokenId: 's:9',
        title: 'Quick note',
        sourcePostPath: 'alice.near/post/9',
        metadata: null,
      },
    ]);
    graph.lazyListingCreatedByIds.mockResolvedValue([
      event({
        listingId: 'll:4',
        extraData: JSON.stringify({
          title: 'Drop four',
          extra: { sourcePost: { path: 'bob.near/post/4' } },
        }),
      }),
    ]);

    const page = await fetchScarceCreatorEarnings('creator.near');
    expect(page.items.map((row) => [row.title, row.postHref])).toEqual([
      ['Quick note', '/@alice.near/posts/9'],
      ['Drop four', '/@bob.near/posts/4'],
    ]);
    expect(graph.tokensCurrentByIds).toHaveBeenCalledWith(['s:9']);
    expect(graph.lazyListingCreatedByIds).toHaveBeenCalledWith(['ll:4']);
    expect(graph.tokenFaceEventsByIds).toHaveBeenCalledWith(['s:9']);
  });
});
