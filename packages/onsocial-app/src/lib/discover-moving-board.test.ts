import { describe, expect, it, vi } from 'vitest';
import {
  emptyMovingBoard,
  loadMovingBoard,
  mergeMovingBoardSoft,
  movingBoardFromSeed,
} from './discover-moving-board';

const { rankHubPeeks, fetchJustSoldScarcePeeks, fetchTalkedAboutPosts } =
  vi.hoisted(() => ({
    rankHubPeeks: vi.fn(),
    fetchJustSoldScarcePeeks: vi.fn(),
    fetchTalkedAboutPosts: vi.fn(),
  }));

vi.mock('@/features/discover/discover-community-ranking', () => ({
  rankHubPeeks,
}));
vi.mock('@/features/discover/discover-scarce-peeks', () => ({
  fetchJustSoldScarcePeeks,
}));
vi.mock('@/features/discover/discover-talked-about', () => ({
  fetchTalkedAboutPosts,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function mentionSource<T>(rows: T[]) {
  return {
    recentMentions: async () => rows,
    trending: async () => rows,
  };
}

describe('movingBoardFromSeed', () => {
  it('paints an empty board when the seed is missing', () => {
    expect(movingBoardFromSeed(null)).toEqual(emptyMovingBoard());
  });

  it('copies every strip so the client can paint once', () => {
    const board = movingBoardFromSeed({
      posts: [{ accountId: 'a.near', postId: '1' } as never],
      movingTickers: [{ ticker: 'social', postCount: 0, lastBlock: 1 }],
      hubs: [{ appId: 'studio.near', title: 'Studio' }],
    });
    expect(board.posts).toHaveLength(1);
    expect(board.tickers).toEqual([
      { ticker: 'social', postCount: 0, lastBlock: 1 },
    ]);
    expect(board.hubs).toEqual([
      {
        appId: 'studio.near',
        title: 'Studio',
        bannerUrl: null,
        markUrl: null,
        lastActivityTimestamp: null,
      },
    ]);
    expect(board.talkedAbout).toEqual([]);
    expect(board.postedCount).toBe(0);
    expect(board.postedCapped).toBe(false);
  });

  it('keeps last-window poster scale from the seed', () => {
    const board = movingBoardFromSeed({
      profiles: [
        {
          accountId: 'a.near',
          name: 'Ada',
          avatarUrl: null,
          lastPostTimestamp: 1,
        },
      ],
      postedCount: 18,
      postedCapped: true,
    });
    expect(board.postedCount).toBe(18);
    expect(board.postedCapped).toBe(true);
  });
});

describe('mergeMovingBoardSoft', () => {
  it('keeps prior row order for surviving ids', () => {
    const prev = movingBoardFromSeed({
      posts: [
        { accountId: 'a.near', postId: '1' } as never,
        { accountId: 'b.near', postId: '2' } as never,
      ],
    });
    const next = movingBoardFromSeed({
      posts: [
        { accountId: 'c.near', postId: '3' } as never,
        { accountId: 'a.near', postId: '1', value: 'fresh' } as never,
      ],
      postedCount: 4,
      postedCapped: true,
    });
    const { board: merged } = mergeMovingBoardSoft(prev, next);
    expect(merged.posts.map((row) => row.postId)).toEqual(['1', '3']);
    expect(merged.posts[0]?.value).toBe('fresh');
    expect(merged.postedCount).toBe(4);
    expect(merged.postedCapped).toBe(true);
  });

  it('keeps a Talked about conversation in place across refreshes', () => {
    const answered = { accountId: 'a.near', postId: '1' } as never;
    const talk = (postId: string, parent: string, extra = {}) =>
      ({
        accountId: 'r.near',
        postId,
        parentAuthor: 'a.near',
        parentPath: `a.near/post/${parent}`,
        ...extra,
      }) as never;
    const prev = movingBoardFromSeed({
      talkedAbout: [talk('r1', '1', { answered }), talk('r2', '2')],
    });
    const next = movingBoardFromSeed({
      talkedAbout: [talk('r2', '2'), talk('r3', '1')],
    });
    const merged = mergeMovingBoardSoft(prev, next).board;
    expect(merged.talkedAbout.map((row) => row.postId)).toEqual(['r3', 'r2']);
    expect(merged.talkedAbout[0]?.answered).toBe(answered);

    const failed = movingBoardFromSeed({ talkedAboutFailed: true });
    const held = mergeMovingBoardSoft(prev, failed).board;
    expect(held.talkedAbout).toHaveLength(2);
    expect(held.talkedAboutFailed).toBe(false);
    expect(
      mergeMovingBoardSoft(emptyMovingBoard(), failed).board.talkedAboutFailed
    ).toBe(true);
  });

  it('holds a painted strip through one empty soft poll, then clears', () => {
    const prev = movingBoardFromSeed({
      posts: [{ accountId: 'a.near', postId: '1' } as never],
    });
    const empty = movingBoardFromSeed({ posts: [] });
    const first = mergeMovingBoardSoft(prev, empty);
    expect(first.board.posts.map((row) => row.postId)).toEqual(['1']);
    expect(first.emptyStreaks.posts).toBe(1);
    const second = mergeMovingBoardSoft(first.board, empty, first.emptyStreaks);
    expect(second.board.posts).toEqual([]);
    expect(second.emptyStreaks.posts).toBe(2);
  });

  it('keeps the full 12-person Active room pool across soft polls', () => {
    const makeProfiles = (ids: string[]) =>
      ids.map((accountId, index) => ({
        accountId,
        name: accountId,
        avatarUrl: null,
        lastPostTimestamp: 1_000 - index,
      }));
    const prevIds = Array.from({ length: 12 }, (_, index) => `p${index + 1}.near`);
    const nextIds = [...prevIds.slice(1), 'p13.near'];
    const merged = mergeMovingBoardSoft(
      movingBoardFromSeed({ profiles: makeProfiles(prevIds) }),
      movingBoardFromSeed({ profiles: makeProfiles(nextIds) })
    ).board;
    expect(merged.profiles).toHaveLength(12);
    expect(merged.profiles.map((row) => row.accountId)).toEqual([
      ...prevIds.slice(1),
      'p13.near',
    ]);
  });
});

describe('loadMovingBoard', () => {
  it('waits for every strip before returning one board', async () => {
    const hot = deferred<{
      items: Array<{
        accountId: string;
        postId: string;
        value: string;
        blockHeight: number;
        blockTimestamp: number;
        amplifyHeat: number;
      }>;
    }>();
    const talked = deferred<unknown[]>();
    const sold = deferred<unknown[]>();
    const hubs = deferred<
      Array<{
        appId: string;
        title: string;
        bannerUrl: null;
        markUrl: null;
        lastActivityTimestamp: number;
      }>
    >();

    fetchTalkedAboutPosts.mockReturnValue(talked.promise);
    fetchJustSoldScarcePeeks.mockReturnValue(sold.promise);
    rankHubPeeks.mockReturnValue(hubs.promise);

    const os = {
      query: {
        feed: {
          recent: (opts: { sort?: string }) =>
            opts.sort === 'hot' ? hot.promise : Promise.resolve({ items: [] }),
        },
        profiles: { statsForAccounts: async () => [] },
        hashtags: mentionSource([]),
        tickers: mentionSource([]),
        places: mentionSource([]),
      },
    };

    let settled = false;
    const pending = loadMovingBoard(os as never).then((board) => {
      settled = true;
      return board;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    hot.resolve({
      items: [
        {
          accountId: 'hot.near',
          postId: '1',
          value: '{}',
          blockHeight: 1,
          blockTimestamp: 1,
          amplifyHeat: 2,
        },
      ],
    });
    talked.resolve([]);
    sold.resolve([]);
    await Promise.resolve();
    expect(settled).toBe(false);

    hubs.resolve([
      {
        appId: 'fresh.near',
        title: 'Fresh',
        bannerUrl: null,
        markUrl: null,
        lastActivityTimestamp: 90,
      },
    ]);
    const board = await pending;
    expect(settled).toBe(true);
    expect(board.posts.map((row) => row.accountId)).toEqual(['hot.near']);
    expect(board.hubs.map((row) => row.appId)).toEqual(['fresh.near']);
    expect(board.talkedAbout).toEqual([]);
    expect(board.justSold).toEqual([]);
    expect(board.postedCount).toBe(0);
    expect(board.postedCapped).toBe(false);
  });

  it('counts unique last-window posters on the board', async () => {
    fetchTalkedAboutPosts.mockResolvedValue([]);
    fetchJustSoldScarcePeeks.mockResolvedValue([]);
    rankHubPeeks.mockResolvedValue([]);

    const os = {
      profiles: { avatarUrl: () => null },
      query: {
        feed: {
          recent: (opts: { sort?: string }) =>
            Promise.resolve({
              items:
                opts.sort === 'hot'
                  ? []
                  : [
                      {
                        accountId: 'ada.near',
                        postId: '1',
                        value: '{}',
                        blockHeight: 1,
                        blockTimestamp: 1,
                      },
                      {
                        accountId: 'ken.near',
                        postId: '2',
                        value: '{}',
                        blockHeight: 2,
                        blockTimestamp: 2,
                      },
                      {
                        accountId: 'ada.near',
                        postId: '3',
                        value: '{}',
                        blockHeight: 3,
                        blockTimestamp: 3,
                      },
                    ],
            }),
        },
        profiles: {
          statsForAccounts: async (ids: string[]) =>
            ids.map((accountId) => ({ accountId })),
        },
        hashtags: mentionSource([]),
        tickers: mentionSource([]),
        places: mentionSource([]),
      },
    };

    const board = await loadMovingBoard(os as never);
    expect(board.postedCount).toBe(2);
    expect(board.postedCapped).toBe(false);
    expect(board.talkedAboutFailed).toBe(false);

    fetchTalkedAboutPosts.mockRejectedValueOnce(new Error('down'));
    const failed = await loadMovingBoard(os as never);
    expect(failed.talkedAbout).toEqual([]);
    expect(failed.talkedAboutFailed).toBe(true);
  });
});
