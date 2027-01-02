import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
} from '@/lib/public-edge-cache';

const loadDiscoverTrendingSeedResult = vi.fn();

vi.mock('@/lib/discover-trending-server', () => ({
  loadDiscoverTrendingSeedResult: (...args: unknown[]) =>
    loadDiscoverTrendingSeedResult(...args),
}));

const seed = {
  tickers: [],
  topics: [],
  movingTickers: [],
  movingTopics: [],
  places: [],
  profiles: [],
  hubs: [],
  posts: [{ postId: 'hot-1' }],
  talkedAbout: [],
  justSold: [],
  postedCount: 1,
  postedCapped: false,
};

describe('discover trending route cache headers', () => {
  beforeEach(() => {
    loadDiscoverTrendingSeedResult.mockReset();
    vi.stubEnv('E2E_GRAPH_STUBS', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the public header and the seed on a successful read', async () => {
    loadDiscoverTrendingSeedResult.mockResolvedValue({
      seed,
      degraded: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover/trending')
    );
    const body = (await response.json()) as { posts: unknown[] };

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      PUBLIC_EDGE_CACHE_HEADER
    );
    expect(PUBLIC_EDGE_CACHE_HEADER).toBe(
      'public, max-age=0, s-maxage=15, stale-while-revalidate=60'
    );
    expect(body.posts).toEqual([{ postId: 'hot-1' }]);
    expect(loadDiscoverTrendingSeedResult).toHaveBeenCalledWith({
      fresh: false,
    });
  });

  it('returns 502 and private no-store when the loader misses', async () => {
    loadDiscoverTrendingSeedResult.mockResolvedValue({
      seed: null,
      degraded: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover/trending')
    );
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(PRIVATE_NO_STORE_HEADER).toBe('private, no-store');
    expect(body.error).toBe('Discover trending failed');
  });

  it('keeps a degraded seed off the public cache', async () => {
    loadDiscoverTrendingSeedResult.mockResolvedValue({
      seed: { ...seed, talkedAboutFailed: true },
      degraded: true,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover/trending')
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
  });

  it('bypasses the public cache and asks for a fresh seed', async () => {
    loadDiscoverTrendingSeedResult.mockResolvedValue({
      seed,
      degraded: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover/trending?fresh=1')
    );

    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(loadDiscoverTrendingSeedResult).toHaveBeenCalledWith({
      fresh: true,
    });
  });

  it('bypasses the public cache when e2e graph stubs are on', async () => {
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    loadDiscoverTrendingSeedResult.mockResolvedValue({
      seed,
      degraded: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover/trending')
    );

    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(loadDiscoverTrendingSeedResult).toHaveBeenCalledWith({
      fresh: true,
    });
  });
});
