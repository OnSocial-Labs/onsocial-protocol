import { beforeEach, describe, expect, it, vi } from 'vitest';

const graph = vi.hoisted(() => ({
  activeListings: vi.fn(),
  events: vi.fn(),
}));

const rpc = vi.hoisted(() => ({
  viewNearContract: vi.fn(),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        activeListings: graph.activeListings,
        events: graph.events,
      },
    },
  }),
}));

vi.mock('@/lib/app-near-rpc', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/app-near-rpc')>(
      '@/lib/app-near-rpc'
    );
  return { ...actual, viewNearContract: rpc.viewNearContract };
});

vi.mock('@/features/scarces/scarce-offers', () => ({
  fetchOfferSummariesByTokenIds: async () => new Map(),
}));

import { fetchListingActions } from '@/features/scarces/listing-actions';

const OWNER = 'greenghost.onsocial.testnet';

function listing(overrides: Record<string, unknown>) {
  return {
    listingKey: 'native:s:1',
    kind: 'native',
    listingId: null,
    tokenId: 's:1',
    sellerId: OWNER,
    creatorId: OWNER,
    price: '0',
    usdE6: '',
    highestBid: null,
    bidCount: 0,
    remaining: null,
    expiresAt: null,
    reservePrice: null,
    title: 'The Secret Life of Cats',
    media: null,
    sourcePostPath: null,
    listedBlockTimestamp: 1,
    ...overrides,
  };
}

beforeEach(() => {
  graph.activeListings.mockReset();
  graph.events.mockReset();
  rpc.viewNearContract.mockReset();
  graph.activeListings.mockResolvedValue([]);
  graph.events.mockResolvedValue([]);
});

describe('fetchListingActions', () => {
  it('keeps the dollar price on a dollar-priced listing', async () => {
    graph.activeListings.mockResolvedValue([
      listing({ price: '0', usdE6: '1000000' }),
    ]);
    const page = await fetchListingActions(OWNER);
    expect(page.failed).toBeUndefined();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.usdE6).toBe('1000000');
  });

  it('marks the page failed when the seller listing read fails', async () => {
    graph.activeListings.mockRejectedValue(new Error('indexer down'));
    const page = await fetchListingActions(OWNER);
    expect(page.failed).toBe(true);
  });

  it('reads seller listings past the first page', async () => {
    const first = Array.from({ length: 80 }, (_, index) =>
      listing({
        listingKey: `native:s:${index}`,
        tokenId: `s:${index}`,
        title: `Listing ${index}`,
      })
    );
    graph.activeListings.mockImplementation(
      async (opts: { sellerId?: string; offset?: number }) => {
        if (!opts.sellerId) return [];
        return (opts.offset ?? 0) === 0
          ? first
          : [listing({ tokenId: 's:last', title: 'Last listing' })];
      }
    );
    const page = await fetchListingActions(OWNER);
    expect(page.items).toHaveLength(81);
    expect(page.items.some((item) => item.title === 'Last listing')).toBe(true);
  });

  it('finds a won auction from indexed bids without a contract view', async () => {
    const ended = String((Date.now() - 60_000) * 1_000_000);
    graph.events.mockImplementation(
      async (opts: { author?: string; tokenIds?: string[] }) => {
        if (opts.author) {
          return [
            {
              id: 'bid-1',
              tokenId: 's:win',
              author: OWNER,
              bidder: OWNER,
              blockHeight: 10,
              operation: 'auction_bid',
            },
          ];
        }
        if (opts.tokenIds?.includes('s:win')) {
          return [
            {
              id: 'bid-1',
              tokenId: 's:win',
              author: OWNER,
              bidder: OWNER,
              blockHeight: 10,
              bidAmount: '1000',
              operation: 'auction_bid',
            },
          ];
        }
        return [];
      }
    );
    graph.activeListings.mockImplementation(
      async (opts: { tokenIds?: string[] }) =>
        opts.tokenIds?.includes('s:win')
          ? [
              listing({
                kind: 'auction',
                tokenId: 's:win',
                sellerId: 'seller.onsocial.testnet',
                title: 'Won auction',
                highestBid: '1000',
                bidCount: 1,
                expiresAt: ended,
                reservePrice: '1',
              }),
            ]
          : []
    );

    const page = await fetchListingActions(OWNER);
    expect(page.items.map((item) => item.kind)).toEqual(['collect_win']);
    expect(page.items[0]?.title).toBe('Won auction');
    expect(rpc.viewNearContract).not.toHaveBeenCalled();
  });
});
