import { describe, expect, it, vi } from 'vitest';
import { ScarcesQuery } from './scarces.js';
import type { QueryModule } from './index.js';
import { GraphQLValidationError } from './_shared.js';

function makeQuery(
  handler: (req: {
    query: string;
    variables?: Record<string, unknown>;
  }) => unknown
) {
  const graphql = vi.fn(
    async (req: { query: string; variables?: Record<string, unknown> }) =>
      handler(req)
  );
  return {
    spies: { graphql },
    mod: { graphql } as unknown as QueryModule,
  };
}

describe('ScarcesQuery.activeListings', () => {
  it('filters by sourcePostPaths with _in and dedupes paths', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesActiveListings: [] },
    }));
    const q = new ScarcesQuery(mod);
    await q.activeListings({
      kinds: ['lazy'],
      sourcePostPaths: [
        'alice.near/post/1',
        'bob.near/post/2',
        'alice.near/post/1',
        '  ',
      ],
      limit: 10,
    });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.variables).toEqual({
      limit: 10,
      offset: 0,
      kinds: ['lazy'],
      sourcePostPaths: ['alice.near/post/1', 'bob.near/post/2'],
    });
    expect(req.query).toContain('sourcePostPath: {_in: $sourcePostPaths}');
    expect(req.query).toContain('$sourcePostPaths: [String!]!');
  });

  it('omits the sourcePostPaths clause when the list is empty', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesActiveListings: [] },
    }));
    const q = new ScarcesQuery(mod);
    await q.activeListings({ sourcePostPaths: [], limit: 5 });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.variables).toEqual({ limit: 5, offset: 0 });
    expect(req.query).not.toContain('sourcePostPath: {_in');
    expect(req.query).not.toContain('$sourcePostPaths');
  });
});

describe('ScarcesQuery.allowlist', () => {
  it('queries by collection and optional account', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesAllowlist: [] },
    }));
    const q = new ScarcesQuery(mod);
    await q.allowlist({
      collectionId: 'drop-1',
      accountId: 'alice.near',
      limit: 20,
    });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.variables).toEqual({
      collectionId: 'drop-1',
      accountId: 'alice.near',
      limit: 20,
      offset: 0,
    });
    expect(req.query).toContain('scarcesAllowlist');
    expect(req.query).toContain('collectionId: {_eq: $collectionId}');
    expect(req.query).toContain('accountId: {_eq: $accountId}');
  });

  it('returns empty when collectionId is blank', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesAllowlist: [{ id: 'x' }] },
    }));
    const q = new ScarcesQuery(mod);
    await expect(q.allowlist({ collectionId: '  ' })).resolves.toEqual([]);
    expect(spies.graphql).not.toHaveBeenCalled();
  });
});

describe('ScarcesQuery.collectionsCurrent', () => {
  it('filters by sourcePostPaths with _in and dedupes paths', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesCollectionsCurrent: [] },
    }));
    const q = new ScarcesQuery(mod);
    await q.collectionsCurrent({
      sourcePostPaths: ['alice.near/post/1', 'alice.near/post/1'],
      includeUnavailable: true,
      limit: 10,
    });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.variables).toEqual({
      limit: 10,
      offset: 0,
      sourcePostPaths: ['alice.near/post/1'],
    });
    expect(req.query).toContain('sourcePostPath: {_in: $sourcePostPaths}');
  });

  it('combines singular sourcePostPath with the batch filter', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesCollectionsCurrent: [] },
    }));
    const q = new ScarcesQuery(mod);
    await q.collectionsCurrent({
      sourcePostPath: 'alice.near/post/9',
      sourcePostPaths: ['bob.near/post/2'],
    });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.variables?.sourcePostPath).toBe('alice.near/post/9');
    expect(req.variables?.sourcePostPaths).toEqual(['bob.near/post/2']);
    expect(req.query).toContain('sourcePostPath: {_eq: $sourcePostPath}');
    expect(req.query).toContain('sourcePostPath: {_in: $sourcePostPaths}');
  });
});

function missingUncancellableError() {
  const message =
    "field 'uncancellable' not found in type: 'scarces_collections_current'";
  return new GraphQLValidationError(message, [{ message }]);
}

describe('ScarcesQuery catalog uncancellable fallback', () => {
  it('retries collectionCurrent without uncancellable and treats the row as cancellable', async () => {
    const { mod, spies } = makeQuery((req) => {
      if (req.query.includes('uncancellable'))
        throw missingUncancellableError();
      return {
        data: { scarcesCollectionsCurrent: [{ collectionId: 'drop-1' }] },
      };
    });
    const q = new ScarcesQuery(mod);
    const row = await q.collectionCurrent('drop-1');
    expect(row?.collectionId).toBe('drop-1');
    expect(row?.uncancellable).toBe(false);
    expect(spies.graphql).toHaveBeenCalledTimes(2);
    expect(spies.graphql.mock.calls[0]![0].query).toContain('uncancellable');
    expect(spies.graphql.mock.calls[1]![0].query).not.toContain(
      'uncancellable'
    );
  });

  it('retries collectionsCurrent and collectionsCurrentByIds the same way', async () => {
    const { mod, spies } = makeQuery((req) => {
      if (req.query.includes('uncancellable'))
        throw missingUncancellableError();
      return {
        data: {
          scarcesCollectionsCurrent: [
            { collectionId: 'drop-1' },
            { collectionId: 'drop-2' },
          ],
        },
      };
    });
    const q = new ScarcesQuery(mod);
    const listed = await q.collectionsCurrent({ includeUnavailable: true });
    const batched = await q.collectionsCurrentByIds(['drop-1', 'drop-2']);
    expect(listed.map((row) => row.uncancellable)).toEqual([false, false]);
    expect(batched.map((row) => row.uncancellable)).toEqual([false, false]);
    expect(spies.graphql.mock.calls[0]![0].query).toContain('uncancellable');
    expect(spies.graphql.mock.calls[1]![0].query).not.toContain(
      'uncancellable'
    );
    expect(spies.graphql.mock.calls[2]![0].query).not.toContain(
      'uncancellable'
    );
  });

  it('does not retry an unrelated GraphQL validation error', async () => {
    const message =
      "field 'title' not found in type: 'scarces_collections_current'";
    const { mod, spies } = makeQuery(() => {
      throw new GraphQLValidationError(message, [{ message }]);
    });
    const q = new ScarcesQuery(mod);
    await expect(q.collectionCurrent('drop-1')).rejects.toThrow(/title/);
    expect(spies.graphql).toHaveBeenCalledTimes(1);
  });

  it('keeps uncancellable true when Hasura returns the column', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesCollectionsCurrent: [
          { collectionId: 'drop-1', uncancellable: true },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    const row = await q.collectionCurrent('drop-1');
    expect(row?.uncancellable).toBe(true);
    expect(spies.graphql).toHaveBeenCalledTimes(1);
    expect(spies.graphql.mock.calls[0]![0].query).toContain('uncancellable');
  });
});

function missingBurnableError() {
  const message =
    "field 'burnable' not found in type: 'ScarcesCollectionsCurrent'";
  return new GraphQLValidationError(message, [{ message }]);
}

describe('ScarcesQuery catalog burnable fallback', () => {
  it('retries collectionCurrent without burnable and leaves the flag unknown', async () => {
    const { mod, spies } = makeQuery((req) => {
      if (req.query.includes('burnable')) throw missingBurnableError();
      return {
        data: {
          scarcesCollectionsCurrent: [
            { collectionId: 'drop-1', uncancellable: false },
          ],
        },
      };
    });
    const q = new ScarcesQuery(mod);
    const row = await q.collectionCurrent('drop-1');
    expect(row?.collectionId).toBe('drop-1');
    expect(row?.burnable).toBeUndefined();
    expect(spies.graphql.mock.calls[0]![0].query).toContain('burnable');
    const last = spies.graphql.mock.calls[spies.graphql.mock.calls.length - 1]!;
    expect(last[0].query).not.toContain('burnable');
  });

  it('keeps burnable when Hasura returns the column', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesCollectionsCurrent: [
          { collectionId: 'drop-1', uncancellable: false, burnable: true },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    const row = await q.collectionCurrent('drop-1');
    expect(row?.burnable).toBe(true);
    expect(spies.graphql.mock.calls[0]![0].query).toContain('burnable');
  });
});

describe('ScarcesQuery.tokensCurrentByIds', () => {
  it('returns an empty list when Hasura has not tracked the token table', async () => {
    const message =
      "field 'scarcesTokensCurrent' not found in type: 'query_root'";
    const { mod, spies } = makeQuery(() => {
      throw new GraphQLValidationError(message, [{ message }]);
    });
    const q = new ScarcesQuery(mod);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      await expect(
        Promise.all([
          q.tokensCurrentByIds(['s:1']),
          q.tokensCurrentByIds(['s:2']),
        ])
      ).resolves.toEqual([[], []]);
      await expect(q.tokensCurrentByIds(['s:3'])).resolves.toEqual([]);
      expect(spies.graphql).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(now + 5 * 60 * 1000);
      await q.tokensCurrentByIds(['s:4']);
      expect(spies.graphql).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('reads title and media for the asked token ids', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesTokensCurrent: [
          {
            tokenId: 's:1',
            title: 'First note',
            media: 'bafy',
            metadata: null,
            sourcePostPath: null,
            mediumKind: null,
          },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    const clock = vi
      .spyOn(Date, 'now')
      .mockReturnValue(Date.now() + 60 * 60 * 1000);
    const rows = await q
      .tokensCurrentByIds(['s:1', 's:1', ''])
      .finally(() => clock.mockRestore());
    expect(rows).toEqual([
      {
        tokenId: 's:1',
        title: 'First note',
        media: 'bafy',
        metadata: null,
        sourcePostPath: null,
        mediumKind: null,
      },
    ]);
    expect(spies.graphql.mock.calls[0]![0].variables).toEqual({ ids: ['s:1'] });
  });
});

describe('ScarcesQuery.creatorEarnings', () => {
  it('reads paying rows with a stable same-block order', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesCreatorEarningEvents: [
          {
            id: 'sale-2',
            operation: 'purchased',
            author: 'buyer.near',
            buyerId: 'buyer.near',
            price: '4',
            creatorPayment: '4',
            paymentYocto: '4',
            blockHeight: 40,
            blockTimestamp: '400',
            extraData: '{"title":"Print"}',
          },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    const rows = await q.creatorEarnings('  creator.near  ', {
      limit: 40,
      offset: 40,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.paymentYocto).toBe('4');
    expect(rows[0]?.creatorId).toBe('creator.near');
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.query).toContain('scarcesCreatorEarningEvents');
    expect(req.query).toContain('blockHeight: DESC');
    expect(req.query).toContain('id: DESC');
    expect(req.variables).toEqual({
      creatorId: 'creator.near',
      limit: 40,
      offset: 40,
    });
  });

  it('skips the graph for a blank creator', async () => {
    const { mod, spies } = makeQuery(() => ({ data: {} }));
    const q = new ScarcesQuery(mod);
    await expect(q.creatorEarnings('  ')).resolves.toEqual([]);
    expect(spies.graphql).not.toHaveBeenCalled();
  });
});

describe('ScarcesQuery.lazyListingCreatedByIds', () => {
  it('loads create events for the requested listing ids', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesEvents: [
          {
            listingId: 'll:1',
            extraData: '{"title":"Drop"}',
            id: 'created-1',
          },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    const rows = await q.lazyListingCreatedByIds(['ll:1', 'll:1', '']);
    expect(rows[0]?.listingId).toBe('ll:1');
    expect(rows[0]?.operation).toBe('created');
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.query).toContain('LAZY_LISTING_UPDATE');
    expect(req.variables).toEqual({ ids: ['ll:1'], limit: 2 });
  });
});

describe('ScarcesQuery.creatorEarningsTotal', () => {
  it('reads the per-creator view and keeps a yocto total above 2^53', async () => {
    const total = '2000000000000000000000002';
    const { mod, spies } = makeQuery(() => ({
      data: {
        scarcesCreatorEarnings: [
          {
            creatorId: 'edge.near',
            totalYocto: total,
            salesYocto: '2000000000000000000000000',
            royaltiesYocto: '2',
          },
        ],
      },
    }));
    const q = new ScarcesQuery(mod);
    await expect(q.creatorEarningsTotal('  edge.near  ')).resolves.toEqual({
      totalYocto: total,
      salesYocto: '2000000000000000000000000',
      royaltiesYocto: '2',
    });
    const req = spies.graphql.mock.calls[0]![0];
    expect(req.query).toContain('scarcesCreatorEarnings');
    expect(req.variables).toEqual({ creatorId: 'edge.near' });
  });

  it('returns zeros when the creator has no row or a blank id', async () => {
    const { mod, spies } = makeQuery(() => ({
      data: { scarcesCreatorEarnings: [] },
    }));
    const q = new ScarcesQuery(mod);
    await expect(q.creatorEarningsTotal('missing.near')).resolves.toEqual({
      totalYocto: '0',
      salesYocto: '0',
      royaltiesYocto: '0',
    });
    await expect(q.creatorEarningsTotal('  ')).resolves.toEqual({
      totalYocto: '0',
      salesYocto: '0',
      royaltiesYocto: '0',
    });
    expect(spies.graphql).toHaveBeenCalledTimes(1);
  });
});
