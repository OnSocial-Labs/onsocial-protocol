import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({
  cookies: () => {
    throw new Error(
      'cookies() must not run on the shared Discover profiles cache path'
    );
  },
  headers: () => {
    throw new Error(
      'headers() must not run on the shared Discover profiles cache path'
    );
  },
}));

const discoverPage = vi.fn();
const cacheCalls: Array<{ keys: string[]; revalidate: number | undefined }> =
  [];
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
      profiles: {
        discoverPage: (...args: unknown[]) => discoverPage(...args),
      },
    },
  }),
}));

vi.mock('@/lib/discover-profiles-server-map', () => ({
  mapDiscoverPageToResponse: async (
    _os: unknown,
    page: { profiles?: unknown[] },
    query: string,
    limit: number,
    offset: number
  ) => ({
    query,
    face: 'all',
    industry: '',
    craft: '',
    limit,
    offset,
    hasMore: false,
    profiles: page.profiles ?? [],
  }),
}));

const {
  DISCOVER_PROFILES_CACHE_KEY,
  canShareDiscoverProfilesCache,
  loadDiscoverProfilesPage,
} = await import('@/lib/discover-profiles-server');

describe('loadDiscoverProfilesPage shared cache', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    discoverPage.mockReset();
    cacheCalls.length = 0;
    shared.clear();
    discoverPage.mockResolvedValue({
      profiles: [{ accountId: 'alice.near' }],
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('shares the anonymous no-query first page and keys face, network, and API URL', async () => {
    const first = await loadDiscoverProfilesPage('', null, 0, 24, {
      face: 'all',
    });
    const second = await loadDiscoverProfilesPage('', null, 0, 24, {
      face: 'all',
    });

    expect(first.profiles).toEqual([{ accountId: 'alice.near' }]);
    expect(second).toEqual(first);
    expect(discoverPage).toHaveBeenCalledTimes(1);
    expect(cacheCalls[0]?.keys[0]).toBe(DISCOVER_PROFILES_CACHE_KEY);
    expect(cacheCalls[0]?.keys).toContain('all');
    expect(cacheCalls[0]?.revalidate).toBe(15);
  });

  it('never caches viewer, free-text query, industry, craft, or later pages', async () => {
    expect(
      canShareDiscoverProfilesCache('', 'alice.near', 0, 24, { face: 'all' })
    ).toBe(false);
    expect(
      canShareDiscoverProfilesCache('green', null, 0, 24, { face: 'all' })
    ).toBe(false);
    expect(
      canShareDiscoverProfilesCache('', null, 0, 24, {
        face: 'orgs',
        industry: 'Design',
      })
    ).toBe(false);
    expect(
      canShareDiscoverProfilesCache('', null, 0, 24, {
        face: 'people',
        craft: 'photo',
      })
    ).toBe(false);
    expect(
      canShareDiscoverProfilesCache('', null, 24, 24, { face: 'all' })
    ).toBe(false);

    await loadDiscoverProfilesPage('', 'alice.near', 0, 24, { face: 'all' });
    await loadDiscoverProfilesPage('', 'alice.near', 0, 24, { face: 'all' });
    expect(discoverPage).toHaveBeenCalledTimes(2);
    expect(cacheCalls).toHaveLength(0);

    discoverPage.mockClear();
    await loadDiscoverProfilesPage('green', null, 0, 24, { face: 'all' });
    await loadDiscoverProfilesPage('green', null, 0, 24, { face: 'all' });
    expect(discoverPage).toHaveBeenCalledTimes(2);
  });

  it('does not store a thrown read, and the next call reads again', async () => {
    discoverPage.mockRejectedValue(new Error('discover down'));
    await expect(
      loadDiscoverProfilesPage('', null, 0, 24, { face: 'people' })
    ).rejects.toThrow('discover down');
    const failedReads = discoverPage.mock.calls.length;
    discoverPage.mockResolvedValue({
      profiles: [{ accountId: 'bob.near' }],
    });
    const next = await loadDiscoverProfilesPage('', null, 0, 24, {
      face: 'people',
    });
    expect(next.profiles).toEqual([{ accountId: 'bob.near' }]);
    expect(discoverPage.mock.calls.length).toBeGreaterThan(failedReads);
  });

  it('bypasses the cache when fresh or stubs are on', async () => {
    await loadDiscoverProfilesPage(
      '',
      null,
      0,
      24,
      { face: 'all' },
      { fresh: true }
    );
    await loadDiscoverProfilesPage(
      '',
      null,
      0,
      24,
      { face: 'all' },
      { fresh: true }
    );
    expect(discoverPage).toHaveBeenCalledTimes(2);

    discoverPage.mockClear();
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    await loadDiscoverProfilesPage('', null, 0, 24, { face: 'daos' });
    await loadDiscoverProfilesPage('', null, 0, 24, { face: 'daos' });
    expect(discoverPage).toHaveBeenCalledTimes(2);
  });

  it('returns and reuses the anonymous first page when cookies and headers throw', async () => {
    const first = await loadDiscoverProfilesPage('', null, 0, 24, {
      face: 'all',
    });
    const second = await loadDiscoverProfilesPage('', null, 0, 24, {
      face: 'all',
    });

    expect(first.profiles).toEqual([{ accountId: 'alice.near' }]);
    expect(second).toEqual(first);
    expect(discoverPage).toHaveBeenCalledTimes(1);
  });
});
