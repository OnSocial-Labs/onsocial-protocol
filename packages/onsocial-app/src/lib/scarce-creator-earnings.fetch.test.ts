import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScarcesEventRow } from '@onsocial/sdk';

const graph = vi.hoisted(() => ({
  creatorEarnings: vi.fn(),
  creatorEarningsTotal: vi.fn(),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        creatorEarnings: graph.creatorEarnings,
        creatorEarningsTotal: graph.creatorEarningsTotal,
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
    viewNearContract: async () => null,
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
});
