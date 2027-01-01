import { describe, expect, it } from 'vitest';
import {
  collectionIdFromSaleEvent,
  excludeMovingHubsAlreadySold,
  fetchMovingMentionRows,
  firstPosterTimestamps,
  isMovingLandingPainted,
  justSoldCollectionRefs,
  mergeMovingMentions,
  countRecentPosters,
  movingActivePeeks,
  movingChipCountLabel,
  movingPostedCountLabel,
  preferStandingPosters,
  resolveLockedActiveProfiles,
  movingSectionFromSeed,
  talkedAboutOverlayRoot,
  orderRowsByAccountIds,
  parentPostRefFromReply,
  postHasAmplifyHeat,
  recentPosterIds,
  selectHotPosts,
  catchUpThreadRef,
  catchUpThreadRefReady,
  indexedConversationRootRef,
  repliedToThreadFocusHref,
  talkedAboutKey,
  talkedAboutReplies,
} from './discover-moving';
import type { PostRow } from '@onsocial/sdk';

function post(
  accountId: string,
  postId: string,
  amplifyHeat?: number
): PostRow {
  return {
    accountId,
    postId,
    value: '{}',
    blockHeight: 1,
    blockTimestamp: 1,
    amplifyHeat,
  };
}

describe('discover-moving', () => {
  it('treats missing or zero heat as cold', () => {
    expect(postHasAmplifyHeat(post('a.near', '1'))).toBe(false);
    expect(postHasAmplifyHeat(post('a.near', '1', 0))).toBe(false);
    expect(postHasAmplifyHeat(post('a.near', '1', 0.4))).toBe(true);
  });

  it('drops chrono fallback posts from Hot', () => {
    expect(
      selectHotPosts([
        post('cold.near', '1', 0),
        post('hot.near', '2', 1.2),
        post('also.near', '3'),
      ]).map((row) => row.postId)
    ).toEqual(['2']);
  });

  it('lists recent posters once, in feed order', () => {
    expect(
      recentPosterIds(
        [
          post('alice.near', '1'),
          post('bob.near', '2'),
          post('alice.near', '3'),
          post('cara.near', '4'),
        ],
        2
      )
    ).toEqual(['alice.near', 'bob.near']);
  });

  it('counts unique last-window posters', () => {
    expect(
      countRecentPosters([
        post('alice.near', '1'),
        post('bob.near', '2'),
        post('alice.near', '3'),
      ])
    ).toBe(2);
  });

  it('labels last-window density, and caps when the scan is full', () => {
    expect(movingPostedCountLabel(0, false)).toBe('');
    expect(movingPostedCountLabel(1, false)).toBe('1 just posted');
    expect(movingPostedCountLabel(18, false)).toBe('18 just posted');
    expect(movingPostedCountLabel(18, true)).toBe('18+ just posted');
  });

  it('lifts people you stand with who also just posted', () => {
    expect(
      preferStandingPosters(
        [
          { accountId: 'ada.near' },
          { accountId: 'ken.near' },
          { accountId: 'mia.near' },
        ],
        ['ken.near'],
        2
      ).map((row) => row.accountId)
    ).toEqual(['ken.near', 'ada.near']);
  });

  it('skips faces already on the scan when filling Active', () => {
    expect(
      recentPosterIds(
        [
          post('alice.near', '1'),
          post('bob.near', '2'),
          post('cara.near', '3'),
        ],
        2,
        ['alice.near']
      )
    ).toEqual(['bob.near', 'cara.near']);
  });

  it('keeps last posters on Active even when they also have a hot post', () => {
    expect(
      movingActivePeeks(
        [{ accountId: 'alice.near', name: 'Alice', avatarUrl: '/a.png' }],
        [{ accountId: 'alice.near', blockTimestamp: 30 }],
        6
      ).map((row) => row.accountId)
    ).toEqual(['alice.near']);
  });

  it('drops hubs already on Just sold', () => {
    expect(
      excludeMovingHubsAlreadySold(
        [
          { appId: 'radio.near', title: 'Night Radio' },
          { appId: 'other.near', title: 'Other hub' },
        ],
        [{ appId: 'radio.near', title: 'Dawn folio' }]
      ).map((row) => row.appId)
    ).toEqual(['other.near']);
    expect(
      excludeMovingHubsAlreadySold(
        [
          { appId: 'radio.near', title: 'Night Radio' },
          { appId: 'other.near', title: 'Other hub' },
        ],
        [{ appId: null, title: 'Night Radio' }]
      ).map((row) => row.appId)
    ).toEqual(['radio.near', 'other.near']);
  });

  it('keeps the first post time per author', () => {
    expect([
      ...firstPosterTimestamps([
        { accountId: 'alice.near', blockTimestamp: 30 },
        { accountId: 'bob.near', blockTimestamp: 20 },
        { accountId: 'alice.near', blockTimestamp: 10 },
      ]),
    ]).toEqual([
      ['alice.near', 30000],
      ['bob.near', 20000],
    ]);
  });

  it('builds Active face peeks from posters and last-post time', () => {
    expect(
      movingActivePeeks(
        [
          { accountId: 'bob.near', name: 'Bob', avatarUrl: '/b.png' },
          { accountId: 'alice.near', name: 'Alice', avatarUrl: '/a.png' },
        ],
        [
          { accountId: 'alice.near', blockTimestamp: 30 },
          { accountId: 'bob.near', blockTimestamp: 20 },
          { accountId: 'alice.near', blockTimestamp: 10 },
        ],
        2
      )
    ).toEqual([
      {
        accountId: 'alice.near',
        name: 'Alice',
        avatarUrl: '/a.png',
        lastPostTimestamp: 30000,
      },
      {
        accountId: 'bob.near',
        name: 'Bob',
        avatarUrl: '/b.png',
        lastPostTimestamp: 20000,
      },
    ]);
  });

  it('reorders profile rows to match poster ids', () => {
    expect(
      orderRowsByAccountIds(
        [{ accountId: 'bob.near' }, { accountId: 'alice.near' }],
        ['alice.near', 'cara.near', 'bob.near']
      ).map((row) => row.accountId)
    ).toEqual(['alice.near', 'bob.near']);
  });

  it('reads the parent thread off a reply', () => {
    expect(
      parentPostRefFromReply({
        parentAuthor: 'alice.near',
        parentPath: 'alice.near/post/root-1',
      })
    ).toEqual({ author: 'alice.near', postId: 'root-1' });
    expect(
      parentPostRefFromReply({
        parentAuthor: 'alice.near',
        parentPath: 'alice.near/groups/dao/content/post/g1',
      })
    ).toEqual({ author: 'alice.near', postId: 'g1' });
  });

  it('keys Talked about rows by the conversation they answer', () => {
    const answer = {
      parentAuthor: 'alice.near',
      parentPath: 'alice.near/post/a',
    };
    expect(talkedAboutKey({ ...post('bob.near', 'r1'), ...answer })).toBe(
      talkedAboutKey({ ...post('cara.near', 'r2'), ...answer })
    );
  });

  it('keeps the first reply per parent, newest conversation first', () => {
    const first = {
      ...post('bob.near', 'r1'),
      parentAuthor: 'alice.near',
      parentPath: 'alice.near/post/a',
    };
    const second = {
      ...post('cara.near', 'r2'),
      parentAuthor: 'dana.near',
      parentPath: 'dana.near/post/b',
    };
    const laterOnFirst = {
      ...post('eve.near', 'r3'),
      parentAuthor: 'alice.near',
      parentPath: 'alice.near/post/a',
    };
    expect(
      talkedAboutReplies([first, second, laterOnFirst], 2).map(
        (row) => row.postId
      )
    ).toEqual(['r1', 'r2']);
  });

  it('opens the parent thread focused on the reply that moved it', () => {
    expect(
      repliedToThreadFocusHref({
        ...post('bob.near', 'r1'),
        parentAuthor: 'alice.near',
        parentPath: 'alice.near/post/root-1',
      })
    ).toBe('/@alice.near/posts/root-1?reply=r1');
  });

  it('lands Talked about on the parent the reply answered', () => {
    const nested = {
      ...post('cara.near', 'nested'),
      parentAuthor: 'bob.near',
      parentPath: 'bob.near/post/mid',
      rootAuthor: 'alice.near',
      rootPath: 'alice.near/post/root-1',
    };
    expect(repliedToThreadFocusHref(nested)).toBe(
      '/@bob.near/posts/mid?reply=nested'
    );
    expect(
      repliedToThreadFocusHref({
        ...post('cara.near', 'nested'),
        parentAuthor: 'bob.near',
        parentPath: 'bob.near/post/mid',
      })
    ).toBe('/@bob.near/posts/mid?reply=nested');
  });

  it('Catch me up summarizes the indexed conversation top from a mid sheet', () => {
    expect(
      catchUpThreadRef(
        {
          ...post('bob.near', 'mid'),
          rootAuthor: 'alice.near',
          rootPath: 'alice.near/post/root-1',
        },
        { author: 'bob.near', postId: 'mid' }
      )
    ).toEqual({ author: 'alice.near', postId: 'root-1' });
    expect(
      catchUpThreadRef(post('alice.near', 'root-1'), {
        author: 'fallback.near',
        postId: 'x',
      })
    ).toEqual({ author: 'alice.near', postId: 'root-1' });
    expect(
      indexedConversationRootRef({
        rootAuthor: 'alice.near',
        rootPath: 'alice.near/post/root-1',
      })
    ).toEqual({ author: 'alice.near', postId: 'root-1' });
  });

  it('waits for ancestor tip before Catch me up on a nested sheet without rootPath', () => {
    const mid = {
      ...post('bob.near', 'mid'),
      parentAuthor: 'alice.near',
      parentPath: 'alice.near/post/root-1',
    };
    expect(
      catchUpThreadRefReady(mid, {
        ancestorsReady: false,
        hasAncestorTop: false,
      })
    ).toBe(false);
    expect(
      catchUpThreadRefReady(mid, {
        ancestorsReady: true,
        hasAncestorTop: true,
      })
    ).toBe(true);
    expect(
      catchUpThreadRef(mid, { author: 'bob.near', postId: 'mid' }, null)
    ).toEqual({ author: 'bob.near', postId: 'mid' });
    expect(
      catchUpThreadRef(
        mid,
        { author: 'bob.near', postId: 'mid' },
        { author: 'alice.near', postId: 'root-1' }
      )
    ).toEqual({ author: 'alice.near', postId: 'root-1' });
    expect(
      catchUpThreadRefReady(post('alice.near', 'root-1'), {
        ancestorsReady: false,
        hasAncestorTop: false,
      })
    ).toBe(true);
  });

  it('keeps the newest sale per drop', () => {
    expect(
      justSoldCollectionRefs(
        [
          { collectionId: 'dawn', appId: 'radio.near', blockTimestamp: 30 },
          { collectionId: 'dusk', appId: 'shop.near', blockTimestamp: 20 },
          { collectionId: 'dawn', appId: 'radio.near', blockTimestamp: 10 },
          { collectionId: '', blockTimestamp: 40 },
        ],
        2
      )
    ).toEqual([
      { collectionId: 'dawn', appId: 'radio.near', lastSaleTimestamp: 30000 },
      { collectionId: 'dusk', appId: 'shop.near', lastSaleTimestamp: 20000 },
    ]);
  });

  it('reads a drop id from sale extraData when the column is empty', () => {
    expect(
      collectionIdFromSaleEvent({
        collectionId: '',
        extraData: '{"collection_id":"dawn","token_id":"s:1"}',
      })
    ).toBe('dawn');
    expect(
      justSoldCollectionRefs(
        [
          {
            extraData: '{"collection_id":"dawn"}',
            appId: 'radio.near',
            blockTimestamp: 30,
          },
        ],
        1
      )
    ).toEqual([
      { collectionId: 'dawn', appId: 'radio.near', lastSaleTimestamp: 30000 },
    ]);
  });

  it('mixes last-mentioned topics, tickers, and places without counts', () => {
    expect(
      mergeMovingMentions(
        [
          { hashtag: 'gm', lastBlock: 10 },
          { hashtag: 'near', lastBlock: 30 },
        ],
        [{ ticker: 'social', lastBlock: 20 }],
        [{ place: 'lisbon', lastBlock: 25 }],
        3
      )
    ).toEqual([
      { kind: 'topic', id: 'near', lastBlock: 30, lastTimestamp: 0 },
      { kind: 'place', id: 'lisbon', lastBlock: 25, lastTimestamp: 0 },
      { kind: 'ticker', id: 'social', lastBlock: 20, lastTimestamp: 0 },
    ]);
  });

  it('orders Mentioned by real mention time when present', () => {
    expect(
      mergeMovingMentions(
        [{ hashtag: 'old', lastBlock: 99, lastTimestamp: 10 }],
        [{ ticker: 'social', lastBlock: 1, lastTimestamp: 50 }],
        [{ place: 'lisbon', lastBlock: 2, lastTimestamp: 40 }],
        3
      )
    ).toEqual([
      { kind: 'ticker', id: 'social', lastBlock: 1, lastTimestamp: 50000 },
      { kind: 'place', id: 'lisbon', lastBlock: 2, lastTimestamp: 40000 },
      { kind: 'topic', id: 'old', lastBlock: 99, lastTimestamp: 10000 },
    ]);
  });

  it('falls back to last-block trending when mention stubs are empty', async () => {
    const query = {
      hashtags: {
        recentMentions: async () => [],
        trending: async () => [{ hashtag: 'gm', postCount: 4, lastBlock: 9 }],
      },
      tickers: {
        recentMentions: async () => {
          throw new Error('denied');
        },
        trending: async () => [
          { ticker: 'social', postCount: 2, lastBlock: 8 },
        ],
      },
      places: {
        recentMentions: async () => [
          { place: 'lisbon', postCount: 0, lastBlock: 3, lastTimestamp: 30 },
        ],
        trending: async () => {
          throw new Error('should not run');
        },
      },
    };
    await expect(fetchMovingMentionRows(query, 6)).resolves.toEqual({
      topics: [{ hashtag: 'gm', postCount: 4, lastBlock: 9 }],
      tickers: [{ ticker: 'social', postCount: 2, lastBlock: 8 }],
      places: [
        { place: 'lisbon', postCount: 0, lastBlock: 3, lastTimestamp: 30 },
      ],
    });
  });
});

describe('moving peek labels', () => {
  it('compacts chip counts', () => {
    expect(movingChipCountLabel(12)).toBe('12');
    expect(movingChipCountLabel(12500)).toBe('12.5K');
  });

  it('seeds Talked about with the parent post shell', () => {
    const reply = {
      ...post('bob.near', '9'),
      parentAuthor: 'ada.near',
      parentPath: '/ada.near/post/1',
    };
    expect(talkedAboutOverlayRoot(reply)).toMatchObject({
      accountId: 'ada.near',
      postId: '1',
      value: '',
    });
    expect(talkedAboutOverlayRoot(post('solo.near', '2'))).toBeNull();
  });
});

describe('moving landing paint', () => {
  it('treats an empty SSR seed as still loading', () => {
    expect(
      isMovingLandingPainted({
        movingTickers: [],
        movingTopics: [],
        places: [],
        profiles: [],
        hubs: [],
        posts: [],
        talkedAbout: [],
        justSold: [],
      })
    ).toBe(false);
    expect(movingSectionFromSeed([], false)).toBeNull();
    expect(movingSectionFromSeed([{ id: '1' }], false)).toEqual([{ id: '1' }]);
  });

  it('keeps a painted seed, including empty sections', () => {
    expect(isMovingLandingPainted({ posts: [post('a.near', '1')] })).toBe(true);
    expect(movingSectionFromSeed([], true)).toEqual([]);
  });
});

describe('resolveLockedActiveProfiles', () => {
  const pool = Array.from({ length: 12 }, (_, index) => ({
    accountId: `p${index + 1}.near`,
  }));

  it('keeps all 6 locked rows when standing promotes later pool accounts', () => {
    const firstPaint = resolveLockedActiveProfiles(pool, [], null, 6);
    const lockedIds = firstPaint.map((row) => row.accountId);
    expect(lockedIds).toEqual([
      'p1.near',
      'p2.near',
      'p3.near',
      'p4.near',
      'p5.near',
      'p6.near',
    ]);

    const afterStanding = resolveLockedActiveProfiles(
      pool,
      ['p7.near', 'p8.near', 'p9.near'],
      lockedIds,
      6
    );
    expect(afterStanding.map((row) => row.accountId)).toEqual(lockedIds);
  });

  it('replaces only departed locked rows with highest-ranked standing candidates', () => {
    const lockedIds = [
      'p1.near',
      'p2.near',
      'p3.near',
      'p4.near',
      'p5.near',
      'p6.near',
    ];
    const nextPool = pool.filter((row) => row.accountId !== 'p4.near');
    const resolved = resolveLockedActiveProfiles(
      nextPool,
      ['p9.near'],
      lockedIds,
      6
    );
    expect(resolved.map((row) => row.accountId)).toEqual([
      'p1.near',
      'p2.near',
      'p3.near',
      'p5.near',
      'p6.near',
      'p9.near',
    ]);
  });

  it('biases initial unlocked order toward standing accounts', () => {
    const initial = resolveLockedActiveProfiles(
      pool,
      ['p8.near', 'p11.near'],
      null,
      6
    );
    expect(initial.map((row) => row.accountId)).toEqual([
      'p8.near',
      'p11.near',
      'p1.near',
      'p2.near',
      'p3.near',
      'p4.near',
    ]);
  });
});
