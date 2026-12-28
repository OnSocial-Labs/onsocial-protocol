import { describe, expect, it, vi } from 'vitest';
import { OnSocialError } from '../../internal/http.js';
import { ScarcesFromPostApi } from './from-post.js';
import type { ScarcesTokensApi } from './tokens.js';
import type { ScarcesLazyApi } from './lazy.js';
import type { QueryModule } from '../../query/index.js';
import type { ScarcesEventRow } from '../../query/scarces.js';

function row(over: Partial<ScarcesEventRow>): ScarcesEventRow {
  return {
    eventType: 'TOKEN_OPERATION',
    operation: 'mint',
    author: 'alice.near',
    blockHeight: 1,
    blockTimestamp: 1,
    tokenId: null,
    collectionId: null,
    listingId: null,
    ownerId: null,
    creatorId: null,
    buyerId: null,
    sellerId: null,
    bidder: null,
    accountId: null,
    appId: null,
    scarceContractId: null,
    amount: null,
    price: null,
    oldPrice: null,
    newPrice: null,
    bidAmount: null,
    marketplaceFee: null,
    appPoolAmount: null,
    creatorPayment: null,
    quantity: null,
    totalSupply: null,
    reservePrice: null,
    buyNowPrice: null,
    expiresAt: null,
    reason: null,
    memo: null,
    extraData: null,
    ...over,
  } as ScarcesEventRow;
}

function makeApi(
  events: ScarcesEventRow[],
  tokensById: Record<string, unknown> = {}
) {
  const eventsFn = vi.fn(async (_opts: unknown) => events);
  const query = {
    scarces: { events: eventsFn },
  } as unknown as QueryModule;
  const tokenGetFn = vi.fn(
    async (tokenId: string) => tokensById[tokenId] ?? null
  );
  const tokens = { get: tokenGetFn } as unknown as ScarcesTokensApi;
  const lazy = {} as ScarcesLazyApi;
  const api = new ScarcesFromPostApi(tokens, lazy, undefined, query);
  return { api, eventsFn, tokenGetFn };
}

const POST = { author: 'alice.near', postId: '42' };

describe('ScarcesFromPostApi.embed', () => {
  it("returns status 'none' when no scarces reference the post", async () => {
    const { api } = makeApi([]);
    const r = await api.embed(POST);
    expect(r.status).toBe('none');
    expect(r.events).toEqual([]);
  });

  it('matches by extra.sourcePost.path', async () => {
    const { api } = makeApi([
      row({
        operation: 'mint',
        tokenId: 's:1',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('minted');
    expect(r.tokenId).toBe('s:1');
  });

  it('matches by sourcePost.author + sourcePost.postId fallback', async () => {
    const { api } = makeApi([
      row({
        operation: 'mint',
        tokenId: 's:1',
        extraData: JSON.stringify({
          sourcePost: { author: 'alice.near', postId: '42' },
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('minted');
  });

  it("derives 'lazy_listing' from indexer created op", async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'created',
        listingId: 'll:1',
        appId: 'hub.near',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '5',
          kind: 'art',
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('lazy_listing');
    expect(r.listingId).toBe('ll:1');
    expect(r.priceNear).toBe('5');
    expect(r.appId).toBe('hub.near');
    expect(r.mediumKind).toBe('art');
  });

  it('copies usdE6 from event extraData', async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'created',
        listingId: 'll:1',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '5',
          usdE6: ' 2500000 ',
        }),
      }),
    ]);
    const camel = await api.embed(POST);
    expect(camel.usdE6).toBe('2500000');

    const snake = await makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'created',
        listingId: 'll:1',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          price_near: '5',
          usd_e6: '4000000',
        }),
      }),
    ]).api.embed(POST);
    expect(snake.usdE6).toBe('4000000');
  });

  it("derives 'drop' from COLLECTION_UPDATE create", async () => {
    const { api } = makeApi([
      row({
        eventType: 'COLLECTION_UPDATE',
        operation: 'create',
        collectionId: 'sunset-a1b2c3',
        appId: 'store.near',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '1',
          remaining: 10,
          copies: 10,
          kind: 'video',
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('drop');
    expect(r.collectionId).toBe('sunset-a1b2c3');
    expect(r.appId).toBe('store.near');
    expect(r.mediumKind).toBe('video');
    expect(r.remaining).toBe(10);
  });

  it("derives 'lazy_listing' from legacy lazy_create op", async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING',
        operation: 'lazy_create',
        listingId: 'l:1',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '5',
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('lazy_listing');
    expect(r.listingId).toBe('l:1');
    expect(r.priceNear).toBe('5');
  });

  it("derives 'sold' for lazy purchased when sold out / no remaining", async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        listingId: 'll:1',
        tokenId: 's:9',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '5',
          remaining: 0,
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('sold');
    expect(r.listingId).toBe('ll:1');
    expect(r.tokenId).toBe('s:9');
  });

  it("keeps 'lazy_listing' after purchase when remaining > 0", async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        listingId: 'll:1',
        tokenId: 's:9',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
          priceNear: '5',
          remaining: 3,
          copies: 5,
        }),
      }),
    ]);
    const r = await api.embed(POST);
    expect(r.status).toBe('lazy_listing');
    expect(r.listingId).toBe('ll:1');
    expect(r.remaining).toBe(3);
    expect(r.copies).toBe(5);
  });

  it("derives 'none' for cancelled lazy listing without a token", async () => {
    const { api } = makeApi([
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        operation: 'cancelled',
        listingId: 'll:1',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
        }),
      }),
    ]);
    expect((await api.embed(POST)).status).toBe('none');
  });

  it("derives 'auction' from eventType", async () => {
    const { api } = makeApi([
      row({
        eventType: 'AUCTION_OPERATION',
        operation: 'create',
        extraData: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
        }),
      }),
    ]);
    expect((await api.embed(POST)).status).toBe('auction');
  });

  it('ignores rows whose extraData does not match the post', async () => {
    const { api } = makeApi([
      row({
        extraData: JSON.stringify({
          sourcePost: { path: 'bob.near/post/99' },
        }),
      }),
    ]);
    expect((await api.embed(POST)).status).toBe('none');
  });

  it('ignores rows with no extraData and rows with malformed JSON', async () => {
    const { api } = makeApi([
      row({ extraData: null }),
      row({ extraData: '{not json' }),
    ]);
    expect((await api.embed(POST)).status).toBe('none');
  });

  it('falls back to token metadata sourcePost when event extraData is compact', async () => {
    const { api, tokenGetFn } = makeApi(
      [
        row({
          operation: 'quick_mint',
          tokenId: 's:1',
          extraData: JSON.stringify({
            author: 'alice.near',
            operation: 'quick_mint',
            owner_id: 'alice.near',
            token_id: 's:1',
          }),
        }),
      ],
      {
        's:1': {
          token_id: 's:1',
          owner_id: 'alice.near',
          metadata: {
            extra: JSON.stringify({
              sourcePost: { path: 'alice.near/post/42' },
            }),
          },
        },
      }
    );

    const r = await api.embed(POST);

    expect(tokenGetFn).toHaveBeenCalledWith('s:1');
    expect(r.status).toBe('minted');
    expect(r.tokenId).toBe('s:1');
  });

  it('matches legacy os.mintPost metadata during token fallback', async () => {
    const { api } = makeApi(
      [row({ operation: 'quick_mint', tokenId: 's:1', extraData: null })],
      {
        's:1': {
          token_id: 's:1',
          owner_id: 'alice.near',
          metadata: {
            extra: JSON.stringify({
              postAuthor: 'alice.near',
              postId: '42',
              postPath: 'alice.near/post/42',
            }),
          },
        },
      }
    );

    expect((await api.embed(POST)).status).toBe('minted');
  });

  it('ignores compact events when token metadata points at another post', async () => {
    const { api } = makeApi(
      [row({ operation: 'quick_mint', tokenId: 's:1', extraData: null })],
      {
        's:1': {
          token_id: 's:1',
          owner_id: 'alice.near',
          metadata: {
            extra: JSON.stringify({
              sourcePost: { path: 'alice.near/post/99' },
            }),
          },
        },
      }
    );

    expect((await api.embed(POST)).status).toBe('none');
  });

  it('returns an empty embed when the token read is down and does not log', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const eventsFn = vi.fn(async () => [
      row({ operation: 'quick_mint', tokenId: 's:1', extraData: null }),
    ]);
    const query = {
      scarces: { events: eventsFn },
    } as unknown as QueryModule;
    const tokenGetFn = vi.fn(async () => {
      throw new OnSocialError(502, {
        error: 'OnSocial gateway unreachable',
        details: 'chain read failed',
      });
    });
    const api = new ScarcesFromPostApi(
      { get: tokenGetFn } as unknown as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      query
    );

    const embed = await api.embed(POST);

    expect(tokenGetFn).toHaveBeenCalledWith('s:1');
    expect(embed).toEqual({ status: 'none', events: [] });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it('throws when no QueryModule is wired', async () => {
    const api = new ScarcesFromPostApi(
      {} as ScarcesTokensApi,
      {} as ScarcesLazyApi
    );
    await expect(api.embed(POST)).rejects.toThrow(/QueryModule/);
  });

  it('copies usdE6 from the collection catalog row', async () => {
    const eventsFn = vi.fn(async () => []);
    const collectionsCurrent = vi.fn(async () => [
      {
        collectionId: 'sunset',
        appId: 'hub.near',
        price: '1000000000000000000000000',
        usdE6: ' 2500000 ',
        remaining: 4,
        totalSupply: 10,
        cancelled: false,
        banned: false,
        paused: false,
        media: '',
        mediumKind: 'art',
        sourcePostPath: 'alice.near/post/42',
        extraJson: null,
        metadata: null,
        metadataTemplate: null,
      },
    ]);
    const query = {
      scarces: { events: eventsFn, collectionsCurrent },
    } as unknown as QueryModule;
    const api = new ScarcesFromPostApi(
      {} as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      query
    );

    const embed = await api.embed(POST);

    expect(embed.status).toBe('drop');
    expect(embed.collectionId).toBe('sunset');
    expect(embed.priceNear).toBe('1');
    expect(embed.usdE6).toBe('2500000');
  });

  it('falls back to the creator catalog when the path query misses', async () => {
    const eventsFn = vi.fn(async () => []);
    const collectionsCurrent = vi.fn(
      async (opts: { sourcePostPath?: string; creatorId?: string }) => {
        if (opts.sourcePostPath) return [];
        if (opts.creatorId === 'alice.near') {
          return [
            {
              collectionId: 'sunset',
              appId: 'hub.near',
              price: '1000000000000000000000000',
              usdE6: '2500000',
              remaining: 4,
              totalSupply: 10,
              cancelled: false,
              banned: false,
              paused: false,
              media: '',
              mediumKind: 'art',
              sourcePostPath: null,
              extraJson: JSON.stringify({
                sourcePost: { path: 'alice.near/post/42' },
              }),
              metadata: null,
              metadataTemplate: null,
            },
          ];
        }
        return [];
      }
    );
    const query = {
      scarces: { events: eventsFn, collectionsCurrent },
    } as unknown as QueryModule;
    const api = new ScarcesFromPostApi(
      {} as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      query
    );

    const embed = await api.embed(POST);

    expect(embed.status).toBe('drop');
    expect(embed.collectionId).toBe('sunset');
    expect(collectionsCurrent).toHaveBeenCalledWith(
      expect.objectContaining({ creatorId: 'alice.near' })
    );
  });

  it('reads settled history for a page of posts in two batched reads', async () => {
    const created = row({
      eventType: 'LAZY_LISTING_UPDATE',
      operation: 'created',
      listingId: 'll:1',
      extraData: JSON.stringify({
        extra: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
        }),
      }),
    });
    const bought = row({
      eventType: 'LAZY_LISTING_UPDATE',
      operation: 'purchased',
      listingId: 'll:1',
      tokenId: 's:2',
    });
    const sourcePostEvents = vi.fn(async () => [created]);
    const eventsForScarces = vi.fn(async () => [bought, created]);
    const tokenGetFn = vi.fn();
    const api = new ScarcesFromPostApi(
      { get: tokenGetFn } as unknown as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      {
        scarces: { sourcePostEvents, eventsForScarces },
      } as unknown as QueryModule
    );
    const map = await api.embedHistory([
      POST,
      { author: 'bob.near', postId: '7' },
    ]);
    expect(sourcePostEvents).toHaveBeenCalledTimes(1);
    expect(eventsForScarces).toHaveBeenCalledWith([], ['ll:1'], {
      limit: 100,
      offset: 0,
    });
    expect(tokenGetFn).not.toHaveBeenCalled();
    expect(map).toEqual({
      'alice.near/post/42': { status: 'sold', tokenId: 's:2', events: [] },
    });
  });

  it('pages source-post events past the 100-row cap', async () => {
    const filler = Array.from({ length: 100 }, (_, i) =>
      row({
        eventType: 'LAZY_LISTING_UPDATE',
        listingId: `ll:other-${i}`,
        extraData: JSON.stringify({
          extra: JSON.stringify({
            sourcePost: { path: `other.near/post/${i}` },
          }),
        }),
      })
    );
    const created = row({
      eventType: 'LAZY_LISTING_UPDATE',
      operation: 'created',
      listingId: 'll:1',
      extraData: JSON.stringify({
        extra: JSON.stringify({
          sourcePost: { path: 'alice.near/post/42' },
        }),
      }),
    });
    const bought = row({
      eventType: 'LAZY_LISTING_UPDATE',
      operation: 'purchased',
      listingId: 'll:1',
      tokenId: 's:2',
    });
    const sourcePostEvents = vi.fn(
      async (_accounts: readonly string[], opts?: { offset?: number }) =>
        (opts?.offset ?? 0) === 0 ? filler : [created]
    );
    const eventsForScarces = vi.fn(async () => [bought, created]);
    const api = new ScarcesFromPostApi(
      { get: vi.fn() } as unknown as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      {
        scarces: { sourcePostEvents, eventsForScarces },
      } as unknown as QueryModule
    );
    const map = await api.embedHistory([POST]);
    expect(sourcePostEvents).toHaveBeenCalledTimes(2);
    expect(map['alice.near/post/42']).toEqual({
      status: 'sold',
      tokenId: 's:2',
      events: [],
    });
  });

  it('resolves drop editions through one catalog read', async () => {
    const eventsFn = vi.fn(async () => [
      row({ operation: 'transfer', tokenId: 'sunset:1' }),
      row({ operation: 'transfer', tokenId: 'sunset:2' }),
    ]);
    const collectionsCurrentByIds = vi.fn(async () => [
      { collectionId: 'sunset', sourcePostPath: 'alice.near/post/42' },
    ]);
    const tokenGetFn = vi.fn();
    const api = new ScarcesFromPostApi(
      { get: tokenGetFn } as unknown as ScarcesTokensApi,
      {} as ScarcesLazyApi,
      undefined,
      {
        scarces: { events: eventsFn, collectionsCurrentByIds },
      } as unknown as QueryModule
    );
    const embed = await api.embed(POST);
    expect(collectionsCurrentByIds).toHaveBeenCalledWith(['sunset']);
    expect(tokenGetFn).not.toHaveBeenCalled();
    expect(embed.tokenId).toBe('sunset:1');
  });

  it('passes author scope to query.scarces.events', async () => {
    const { api, eventsFn } = makeApi([]);
    await api.embed(POST);
    expect(eventsFn).toHaveBeenCalledWith({
      author: 'alice.near',
      limit: 50,
    });
  });
});
