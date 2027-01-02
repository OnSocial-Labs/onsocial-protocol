import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
} from '@/lib/public-edge-cache';

const loadDiscoverProfilesPage = vi.fn();

vi.mock('@/lib/discover-profiles-server', () => ({
  loadDiscoverProfilesPage: (...args: unknown[]) =>
    loadDiscoverProfilesPage(...args),
}));

const page = {
  query: '',
  face: 'all',
  industry: '',
  craft: '',
  limit: 24,
  offset: 0,
  hasMore: false,
  profiles: [{ accountId: 'alice.near' }],
};

describe('discover profiles route cache headers', () => {
  beforeEach(() => {
    loadDiscoverProfilesPage.mockReset();
    loadDiscoverProfilesPage.mockResolvedValue(page);
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    vi.stubEnv('ONSOCIAL_API_KEY', 'test-key');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the public header on an anonymous success', async () => {
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/discover?limit=24&offset=0')
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      PUBLIC_EDGE_CACHE_HEADER
    );
    expect(PUBLIC_EDGE_CACHE_HEADER).toBe(
      'public, max-age=0, s-maxage=15, stale-while-revalidate=60'
    );
    expect(loadDiscoverProfilesPage).toHaveBeenCalledWith(
      '',
      null,
      0,
      24,
      { face: 'all' },
      { fresh: false }
    );
  });

  it('keeps viewer reads private and passes the viewer to the live loader', async () => {
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/discover?limit=24&offset=0&viewerAccountId=alice.near'
      )
    );

    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(loadDiscoverProfilesPage).toHaveBeenCalledWith(
      '',
      'alice.near',
      0,
      24,
      { face: 'all' },
      { fresh: false }
    );
  });

  it('bypasses the public cache on fresh and e2e stub reads', async () => {
    const { GET } = await import('./route');
    const fresh = await GET(
      new NextRequest('http://localhost/api/discover?fresh=1')
    );
    expect(fresh.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(loadDiscoverProfilesPage).toHaveBeenCalledWith(
      '',
      null,
      0,
      24,
      { face: 'all' },
      { fresh: true }
    );

    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    const stubs = await GET(new NextRequest('http://localhost/api/discover'));
    expect(stubs.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
  });

  it('leaves 502 and 503 responses without Cache-Control', async () => {
    const { GET } = await import('./route');
    loadDiscoverProfilesPage.mockRejectedValueOnce(new Error('discover down'));
    const failed = await GET(new NextRequest('http://localhost/api/discover'));
    expect(failed.status).toBe(502);
    expect(failed.headers.get('Cache-Control')).toBeNull();

    loadDiscoverProfilesPage.mockRejectedValueOnce(
      new Error('ONSOCIAL_API_KEY is not set')
    );
    const missing = await GET(new NextRequest('http://localhost/api/discover'));
    expect(missing.status).toBe(503);
    expect(missing.headers.get('Cache-Control')).toBeNull();
  });
});
