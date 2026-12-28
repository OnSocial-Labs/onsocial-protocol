import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PostRow,
  ScarcesActiveListingRow,
  ScarcesCollectionCurrentRow,
} from '@onsocial/sdk';
import {
  engagementSeedFromFeedRows,
  fillEngagementSeedFromFeedRows,
  hydrateCollectionEmbedsForPosts,
  hydrateLazyScarceEmbedsForPosts,
  hydrateTokenEmbedsForPosts,
  loadPostEngagementMap,
} from '@/lib/feed-paint-hydrate';
import { EMPTY_POST_ENGAGEMENT } from '@/hooks/use-post-engagement';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { loadViewerOverlays } from '@/lib/viewer-overlay-cache';

const ONE_NEAR = '1000000000000000000000000';

function post(accountId: string, postId: string): PostRow {
  return {
    accountId,
    postId,
    value: 'hi',
    blockHeight: 1,
    blockTimestamp: 1,
  };
}

describe('engagementSeedFromFeedRows', () => {
  it('paints counts from row public fields without a network round-trip', () => {
    const posts = [
      {
        ...post('a.near', '1'),
        replyCount: 1,
        quoteCount: 0,
        repostCount: 2,
        reactionCount: 5,
      },
    ];
    expect(engagementSeedFromFeedRows(posts)['a.near:1']).toEqual({
      ...EMPTY_POST_ENGAGEMENT,
      replyCount: 1,
      quoteCount: 0,
      repostCount: 2,
      reactionCount: 5,
      threadCountsReady: true,
      reactionCountReady: true,
    });
  });

  it('marks amplify ready only when the feed column is present', () => {
    const posts = [
      {
        ...post('a.near', '1'),
        replyCount: 0,
        reactionCount: 0,
        amplifyCount: 4,
      },
    ];
    expect(engagementSeedFromFeedRows(posts)['a.near:1']).toMatchObject({
      amplifyCount: 4,
      amplifyCountReady: true,
      viewerFlagsReady: false,
    });
  });

  it('fills only gaps so confirmed seed wins over row defaults', () => {
    const posts = [
      {
        ...post('a.near', '1'),
        replyCount: 0,
        reactionCount: 1,
      },
      {
        ...post('b.near', '2'),
        replyCount: 0,
        reactionCount: 3,
      },
    ];
    const current = {
      'a.near:1': {
        ...EMPTY_POST_ENGAGEMENT,
        reactionCount: 9,
        reactionRoll: 1,
      },
    };
    const next = fillEngagementSeedFromFeedRows(current, posts);
    expect(next['a.near:1'].reactionCount).toBe(9);
    expect(next['a.near:1'].reactionRoll).toBe(1);
    expect(next['b.near:2'].reactionCount).toBe(3);
  });
});

describe('feed-paint-hydrate', () => {
  const activeListings = vi.fn();
  const collectionsCurrent = vi.fn();
  const collectionsCurrentByIds = vi.fn();
  const countsByPaths = vi.fn();
  const statesForPosts = vi.fn();
  const amplifyCountsForPostPaths = vi.fn();
  const viewerAmplifiedForPostPaths = vi.fn();
  const savesForPaths = vi.fn();
  const viewerReposts = vi.fn();

  const embedHistory = vi.fn();

  const os = {
    scarces: { fromPost: { embedHistory } },
    query: {
      scarces: {
        activeListings,
        collectionsCurrent,
        collectionsCurrentByIds,
      },
      threads: { countsByPaths, viewerReposts },
      reactions: { statesForPosts },
      socialSpend: { amplifyCountsForPostPaths, viewerAmplifiedForPostPaths },
      saves: { forPaths: savesForPaths },
    },
  };

  beforeEach(() => {
    clearViewerAppCaches();
    activeListings.mockReset();
    collectionsCurrent.mockReset();
    collectionsCurrentByIds.mockReset();
    countsByPaths.mockReset();
    statesForPosts.mockReset();
    amplifyCountsForPostPaths.mockReset();
    viewerAmplifiedForPostPaths.mockReset();
    savesForPaths.mockReset();
    viewerReposts.mockReset();
    collectionsCurrent.mockResolvedValue([]);
    embedHistory.mockReset();
    embedHistory.mockResolvedValue({});
    savesForPaths.mockResolvedValue([]);
    viewerReposts.mockResolvedValue([]);
    viewerAmplifiedForPostPaths.mockResolvedValue({});
  });

  it('loadPostEngagementMap batches thread/reaction/amplify counts', async () => {
    countsByPaths.mockResolvedValue({
      'alice.near/post/p1': { replyCount: 2, quoteCount: 1, repostCount: 0 },
    });
    statesForPosts.mockResolvedValue({
      'alice.near:p1': {
        counts: { total: 5 },
        viewerReacted: [],
      },
    });
    amplifyCountsForPostPaths.mockResolvedValue({
      'alice.near/post/p1': { amplifyCount: 3, viewerAmplified: false },
    });

    const map = await loadPostEngagementMap(os as never, [
      post('alice.near', 'p1'),
    ]);

    expect(map['alice.near:p1']).toEqual({
      ...EMPTY_POST_ENGAGEMENT,
      replyCount: 2,
      quoteCount: 1,
      repostCount: 0,
      reactionCount: 5,
      threadCountsReady: true,
      reactionCountReady: true,
      amplifyCount: 3,
      amplifyCountReady: true,
      viewerFlagsReady: false,
    });
    expect(countsByPaths).toHaveBeenCalledTimes(1);
    expect(statesForPosts).toHaveBeenCalledTimes(1);
    expect(amplifyCountsForPostPaths).toHaveBeenCalledTimes(1);
    expect(savesForPaths).not.toHaveBeenCalled();
    expect(viewerReposts).not.toHaveBeenCalled();
  });

  it('loadPostEngagementMap paints viewer colour with counts in one map', async () => {
    const painted = {
      ...post('alice.near', 'p1'),
      replyCount: 2,
      quoteCount: 1,
      repostCount: 0,
      reactionCount: 5,
      amplifyCount: 3,
    };
    statesForPosts.mockResolvedValue({
      'alice.near:p1': {
        counts: { total: 5 },
        viewerReacted: ['like'],
      },
    });
    viewerAmplifiedForPostPaths.mockResolvedValue({
      'alice.near/post/p1': true,
    });
    savesForPaths.mockResolvedValue([{ contentPath: 'alice.near/post/p1' }]);
    viewerReposts.mockResolvedValue([
      {
        refPath: 'alice.near/post/p1',
        repostId: 'r1',
        groupId: null,
      },
    ]);

    const map = await loadPostEngagementMap(os as never, [painted], {
      viewer: 'carol.near',
    });

    expect(map['alice.near:p1']).toMatchObject({
      replyCount: 2,
      quoteCount: 1,
      repostCount: 0,
      reactionCount: 5,
      amplifyCount: 3,
      viewerReacted: true,
      viewerAmplified: true,
      viewerSaved: true,
      viewerReposted: true,
      viewerRepostId: 'r1',
      viewerFlagsReady: true,
    });
    // Row already had public counts — skip recount; colour via viewer batch.
    expect(countsByPaths).not.toHaveBeenCalled();
    expect(amplifyCountsForPostPaths).not.toHaveBeenCalled();
    expect(statesForPosts).toHaveBeenCalledWith(
      [{ owner: 'alice.near', postId: 'p1' }],
      { viewer: 'carol.near' }
    );
    expect(viewerAmplifiedForPostPaths).toHaveBeenCalledWith('carol.near', [
      'alice.near/post/p1',
    ]);
    expect(savesForPaths).toHaveBeenCalledWith('carol.near', [
      'alice.near/post/p1',
    ]);
    expect(viewerReposts).toHaveBeenCalledWith('carol.near', [
      'alice.near/post/p1',
    ]);
  });

  it('loadPostEngagementMap shares its viewer read with the rows on screen', async () => {
    const painted = {
      ...post('alice.near', 'p1'),
      replyCount: 0,
      quoteCount: 0,
      repostCount: 0,
      reactionCount: 1,
      amplifyCount: 0,
    };
    statesForPosts.mockResolvedValue({
      'alice.near:p1': { counts: { total: 1 }, viewerReacted: ['like'] },
    });
    const [map, overlays] = await Promise.all([
      loadPostEngagementMap(os as never, [painted], { viewer: 'carol.near' }),
      loadViewerOverlays(
        os as never,
        'carol.near',
        [
          {
            key: 'alice.near:p1',
            path: 'alice.near/post/p1',
            owner: 'alice.near',
            postId: 'p1',
          },
        ],
        () => false
      ),
    ]);
    expect(map['alice.near:p1']?.viewerReacted).toBe(true);
    expect(overlays['alice.near:p1']?.viewerReacted).toBe(true);
    expect(statesForPosts).toHaveBeenCalledTimes(1);
    expect(savesForPaths).toHaveBeenCalledTimes(1);
    expect(viewerReposts).toHaveBeenCalledTimes(1);
  });

  it('loadPostEngagementMap leaves viewer flags unready when a viewer read fails', async () => {
    countsByPaths.mockResolvedValue({});
    statesForPosts.mockRejectedValue(new Error('down'));
    amplifyCountsForPostPaths.mockResolvedValue({});
    const map = await loadPostEngagementMap(
      os as never,
      [post('alice.near', 'p1')],
      { viewer: 'carol.near' }
    );
    expect(map['alice.near:p1']?.viewerFlagsReady).toBe(false);
  });

  it('loadPostEngagementMap reads viewer amplify for rows that already had a count', async () => {
    countsByPaths.mockResolvedValue({});
    statesForPosts.mockResolvedValue({});
    amplifyCountsForPostPaths.mockResolvedValue({});
    viewerAmplifiedForPostPaths.mockResolvedValue({
      'alice.near/post/p1': true,
    });
    const counted = {
      ...post('alice.near', 'p1'),
      replyCount: 0,
      quoteCount: 0,
      repostCount: 0,
      reactionCount: 0,
      amplifyCount: 2,
    };
    const map = await loadPostEngagementMap(
      os as never,
      [counted, post('bob.near', 'p2')],
      { viewer: 'carol.near' }
    );
    expect(viewerAmplifiedForPostPaths).toHaveBeenCalledWith('carol.near', [
      'alice.near/post/p1',
    ]);
    expect(map['alice.near:p1']?.viewerAmplified).toBe(true);
  });

  it('loadPostEngagementMap seeds repost originals from refPath', async () => {
    countsByPaths.mockResolvedValue({
      'bob.near/post/orig': { replyCount: 4, quoteCount: 0, repostCount: 2 },
    });
    statesForPosts.mockResolvedValue({
      'bob.near:orig': { counts: { total: 7 }, viewerReacted: [] },
    });
    amplifyCountsForPostPaths.mockResolvedValue({});

    const shell: PostRow = {
      ...post('alice.near', 'shell'),
      refType: 'repost',
      refPath: 'bob.near/post/orig',
    };
    const map = await loadPostEngagementMap(os as never, [shell]);

    // Original is seeded even though its row wasn't in the page.
    expect(map['bob.near:orig']).toMatchObject({
      replyCount: 4,
      repostCount: 2,
      reactionCount: 7,
    });
    expect(map['alice.near:shell']).toBeDefined();
    // Both paths went into the single batched calls.
    expect(countsByPaths).toHaveBeenCalledWith([
      'alice.near/post/shell',
      'bob.near/post/orig',
    ]);
    expect(statesForPosts).toHaveBeenCalledWith(
      [
        { owner: 'alice.near', postId: 'shell' },
        { owner: 'bob.near', postId: 'orig' },
      ],
      {}
    );
  });

  it('hydrateLazyScarceEmbedsForPosts batches one activeListings by sourcePostPaths', async () => {
    const row: ScarcesActiveListingRow = {
      listingKey: 'lazy:ll:1',
      kind: 'lazy',
      listingId: 'll:1',
      tokenId: null,
      sellerId: 'alice.near',
      creatorId: 'alice.near',
      appId: null,
      price: ONE_NEAR,
      usdE6: '2500000',
      priceNumeric: '1',
      reservePrice: null,
      buyNowPrice: null,
      highestBid: null,
      bidCount: null,
      copies: 10,
      remaining: 7,
      mintedCount: 3,
      expiresAt: null,
      title: 'Night',
      media: 'ipfs://bafycover',
      sourcePostPath: 'alice.near/post/p1',
      cardBg: null,
      extraJson: null,
      mediumKind: null,
      audioFormat: null,
      facets: null,
      listedBlockHeight: 1,
      listedBlockTimestamp: 9,
      updatedBlockHeight: 1,
      updatedBlockTimestamp: 9,
    };
    activeListings.mockResolvedValue([row]);

    const map = await hydrateLazyScarceEmbedsForPosts(os as never, [
      post('alice.near', 'p1'),
      post('alice.near', 'p2'),
    ]);

    expect(activeListings).toHaveBeenCalledTimes(1);
    expect(activeListings).toHaveBeenCalledWith({
      kinds: ['lazy', 'native', 'auction'],
      sourcePostPaths: ['alice.near/post/p1', 'alice.near/post/p2'],
      limit: 8,
    });
    expect(map['alice.near/post/p1']).toMatchObject({
      status: 'lazy_listing',
      listingId: 'll:1',
      remaining: 7,
      copies: 10,
      priceNear: '1',
      usdE6: '2500000',
    });
    expect(map['alice.near/post/p2']).toEqual({ status: 'none', events: [] });
    expect(embedHistory).toHaveBeenCalledTimes(1);

    collectionsCurrent.mockImplementation(
      async (opts: { sourcePostPaths?: string[]; creatorId?: string }) => {
        if (opts.creatorId === 'alice.near') {
          return [
            {
              collectionId: 'legacy-drop',
              creatorId: 'alice.near',
              sourcePostPath: null,
              extraJson: JSON.stringify({
                sourcePost: { path: 'alice.near/post/p2' },
              }),
              metadataTemplate: null,
              cancelled: false,
              banned: false,
              paused: false,
              remaining: 2,
              totalSupply: 4,
              price: ONE_NEAR,
              createdBlockTimestamp: 3,
            },
          ];
        }
        return [];
      }
    );
    const legacy = await hydrateLazyScarceEmbedsForPosts(os as never, [
      post('alice.near', 'p2'),
    ]);
    expect(legacy['alice.near/post/p2']).toMatchObject({
      status: 'drop',
      collectionId: 'legacy-drop',
    });

    collectionsCurrent.mockReset();
    collectionsCurrent.mockResolvedValue([]);
    embedHistory.mockRejectedValueOnce(new Error('down'));
    const partial = await hydrateLazyScarceEmbedsForPosts(os as never, [
      post('alice.near', 'p1'),
      post('alice.near', 'p2'),
    ]);
    expect(partial['alice.near/post/p1']?.status).toBe('lazy_listing');
    expect(partial['alice.near/post/p2']).toBeUndefined();
  });

  it('hydrateCollectionEmbedsForPosts batches collectionsCurrentByIds', async () => {
    const row = {
      collectionId: 'drop-1',
      creatorId: 'creator.near',
      appId: null,
      price: ONE_NEAR,
      usdE6: '5000000',
      allowlistPrice: null,
      totalSupply: 10,
      mintedCount: 2,
      remaining: 8,
      startTime: null,
      endTime: null,
      createdAt: 1,
      createdBlockTimestamp: 1,
      mintMode: 'open',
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
      title: 'Night',
      media: 'ipfs://bafycover',
      description: null,
      kind: 'audio',
      mediumKind: 'audio',
      metadataTemplate: null,
      metadata: null,
      extraJson: null,
      royaltyJson: null,
      sourcePostPath: null,
    } as unknown as ScarcesCollectionCurrentRow;
    collectionsCurrentByIds.mockResolvedValue([row]);
    activeListings.mockResolvedValue([]);

    const map = await hydrateCollectionEmbedsForPosts(os as never, [
      {
        ...post('alice.near', 'p1'),
        value: JSON.stringify({
          v: 1,
          text: 'night',
          embeds: [
            {
              kind: 'collection',
              chain: 'near',
              contract: 'scarces.onsocial.testnet',
              collectionId: 'drop-1',
            },
          ],
        }),
      },
    ]);

    expect(collectionsCurrentByIds).toHaveBeenCalledWith(['drop-1']);
    expect(map['alice.near/post/p1']).toMatchObject({
      status: 'drop',
      collectionId: 'drop-1',
      creatorId: 'creator.near',
      remaining: 8,
      mediumKind: 'audio',
      priceNear: '1',
      usdE6: '5000000',
    });
  });

  it('hydrateTokenEmbedsForPosts resolves listed token embeds', async () => {
    activeListings.mockResolvedValue([
      {
        listingKey: 'native:s:post-1',
        kind: 'native',
        listingId: 'nl:1',
        tokenId: 's:post-1',
        sellerId: 'alice.near',
        creatorId: 'alice.near',
        appId: null,
        price: ONE_NEAR,
        usdE6: '1000000',
        priceNumeric: '1',
        reservePrice: null,
        buyNowPrice: null,
        highestBid: null,
        bidCount: null,
        copies: 1,
        remaining: null,
        mintedCount: null,
        expiresAt: null,
        title: 'Night',
        media: 'ipfs://bafycover',
        sourcePostPath: 'alice.near/post/orig',
        cardBg: null,
        extraJson: null,
        mediumKind: 'art',
        audioFormat: null,
        facets: null,
        listedBlockHeight: 1,
        listedBlockTimestamp: 9,
        updatedBlockHeight: 1,
        updatedBlockTimestamp: 9,
      } satisfies ScarcesActiveListingRow,
    ]);

    const map = await hydrateTokenEmbedsForPosts(os as never, [
      {
        ...post('alice.near', 'announce'),
        value: JSON.stringify({
          v: 1,
          text: 'for sale',
          embeds: [
            {
              kind: 'token',
              chain: 'near',
              contract: 'scarces.onsocial.testnet',
              tokenId: 's:post-1',
            },
          ],
          x: {
            onsocial: {
              drop: {
                tokenId: 's:post-1',
                title: 'Night',
                sourcePostPath: 'alice.near/post/orig',
              },
            },
          },
        }),
      },
    ]);

    expect(activeListings).toHaveBeenCalledWith({
      kinds: ['native', 'auction'],
      tokenIds: ['s:post-1'],
      limit: 1,
    });
    expect(map['alice.near/post/announce']).toMatchObject({
      status: 'listed',
      tokenId: 's:post-1',
      listingId: 'nl:1',
      priceNear: '1',
      usdE6: '1000000',
    });
  });
});
