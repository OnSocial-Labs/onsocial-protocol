import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tickersTrending = vi.fn();
const hashtagsTrending = vi.fn();
const loadMovingBoard = vi.fn();
const cacheCalls: Array<{
  keys: string[];
  revalidate: number | undefined;
}> = [];
const shared = new Map<string, unknown>();

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, cache: <T>(fn: T) => fn };
});

vi.mock('next/cache', () => ({
  unstable_cache: <T>(
    read: () => Promise<T>,
    keys: string[],
    opts: { revalidate?: number }
  ) => {
    cacheCalls.push({ keys, revalidate: opts.revalidate });
    return async () => {
      const key = keys.join('|');
      if (shared.has(key)) return shared.get(key) as T;
      const value = await read();
      shared.set(key, value);
      return value;
    };
  },
}));

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    query: {
      tickers: { trending: (...args: unknown[]) => tickersTrending(...args) },
      hashtags: {
        trending: (...args: unknown[]) => hashtagsTrending(...args),
      },
    },
  }),
}));

vi.mock('@/lib/discover-moving-board', () => ({
  loadMovingBoard: (...args: unknown[]) => loadMovingBoard(...args),
}));

const {
  DISCOVER_TRENDING_SEED_CACHE_KEY,
  loadDiscoverTrendingSeed,
  loadDiscoverTrendingSeedResult,
} = await import('@/lib/discover-trending-server');

function board(overrides?: { talkedAboutFailed?: boolean }) {
  return {
    tickers: [],
    topics: [],
    places: [],
    profiles: [],
    hubs: [],
    posts: [{ postId: 'hot-1' }],
    talkedAbout: [],
    talkedAboutFailed: overrides?.talkedAboutFailed === true,
    justSold: [],
    postedCount: 1,
    postedCapped: false,
  };
}

describe('loadDiscoverTrendingSeed shared cache', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    tickersTrending.mockReset();
    hashtagsTrending.mockReset();
    loadMovingBoard.mockReset();
    cacheCalls.length = 0;
    shared.clear();
    tickersTrending.mockResolvedValue([{ ticker: 'near', postCount: 2 }]);
    hashtagsTrending.mockResolvedValue([{ hashtag: 'art', postCount: 3 }]);
    loadMovingBoard.mockResolvedValue(board());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reuses a successful seed and keys the cache by network and API URL', async () => {
    const first = await loadDiscoverTrendingSeed();
    const second = await loadDiscoverTrendingSeed();

    expect(first?.posts).toEqual([{ postId: 'hot-1' }]);
    expect(second).toEqual(first);
    expect(tickersTrending).toHaveBeenCalledTimes(1);
    expect(cacheCalls[0]?.keys[0]).toBe(DISCOVER_TRENDING_SEED_CACHE_KEY);
    expect(cacheCalls[0]?.keys).toContain('testnet');
    expect(cacheCalls[0]?.keys.some((key) => key.includes('http'))).toBe(true);
    expect(cacheCalls[0]?.revalidate).toBe(15);
  });

  it('does not store a null seed, and the next call reads again', async () => {
    loadMovingBoard.mockRejectedValue(new Error('board down'));
    expect(await loadDiscoverTrendingSeed()).toBeNull();
    const failedReads = loadMovingBoard.mock.calls.length;
    loadMovingBoard.mockResolvedValue(board());
    expect((await loadDiscoverTrendingSeed())?.posts).toEqual([
      { postId: 'hot-1' },
    ]);
    expect(loadMovingBoard.mock.calls.length).toBeGreaterThan(failedReads);
  });

  it('does not store a degraded seed, and the next call reads again', async () => {
    loadMovingBoard.mockResolvedValue(board({ talkedAboutFailed: true }));
    const first = await loadDiscoverTrendingSeedResult();
    expect(first.degraded).toBe(true);
    expect(first.seed?.talkedAboutFailed).toBe(true);
    const failedReads = loadMovingBoard.mock.calls.length;
    loadMovingBoard.mockResolvedValue(board());
    const second = await loadDiscoverTrendingSeedResult();
    expect(second.degraded).toBe(false);
    expect(loadMovingBoard.mock.calls.length).toBeGreaterThan(failedReads);
  });

  it('does not store a seed whose tickers read failed', async () => {
    tickersTrending.mockRejectedValue(new Error('tickers down'));
    const first = await loadDiscoverTrendingSeedResult();
    expect(first.degraded).toBe(true);
    expect(first.seed?.tickers).toEqual([]);
    const failedReads = tickersTrending.mock.calls.length;
    tickersTrending.mockResolvedValue([{ ticker: 'near', postCount: 2 }]);
    const second = await loadDiscoverTrendingSeedResult();
    expect(second.degraded).toBe(false);
    expect(tickersTrending.mock.calls.length).toBeGreaterThan(failedReads);
  });

  it('bypasses the cache when fresh or stubs are on', async () => {
    await loadDiscoverTrendingSeed({ fresh: true });
    await loadDiscoverTrendingSeed({ fresh: true });
    expect(tickersTrending).toHaveBeenCalledTimes(2);

    tickersTrending.mockClear();
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    await loadDiscoverTrendingSeed();
    await loadDiscoverTrendingSeed();
    expect(tickersTrending).toHaveBeenCalledTimes(2);
  });

  it('keeps cookies and headers out of the cached read', () => {
    const source = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        'discover-trending-server.ts'
      ),
      'utf8'
    );
    const cachedStart = source.indexOf(
      'async function readSharedDiscoverTrendingSeed'
    );
    const cachedEnd = source.indexOf('const loadDiscoverTrendingSeedCached');
    const cached = source.slice(cachedStart, cachedEnd);
    expect(cached).not.toContain('cookies(');
    expect(cached).not.toContain('headers(');
    expect(source).toContain('e2eGraphStubsAllowed()');
    expect(source.indexOf('e2eGraphStubsAllowed()')).toBeLessThan(
      source.indexOf('unstable_cache(')
    );
  });
});
