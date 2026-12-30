import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recent = vi.fn();

const shared = new Map<string, { at: number; value: string }>();

vi.mock('next/cache', () => ({
  unstable_cache:
    <T>(
      read: (key: string) => Promise<T>,
      _: string[],
      opts: { revalidate: number }
    ) =>
    async (key: string) => {
      const store = async () => {
        const value = await read(key);
        shared.set(key, { at: Date.now(), value: JSON.stringify(value) });
        return value;
      };
      const hit = shared.get(key);
      if (!hit) return store();
      if (Date.now() - hit.at > opts.revalidate * 1000) {
        await store().catch(() => undefined);
      }
      return JSON.parse(hit.value) as T;
    },
}));
vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({ query: { feed: { recent } } }),
}));
vi.mock('@/lib/feed-paint-hydrate', () => ({
  loadPostEngagementMap: async () => ({}),
  hydrateScarceEmbedsForPosts: async () => ({}),
  hydrateQuotedFeedPaint: async () => ({ scarceEmbeds: {}, tallies: {} }),
}));
vi.mock('@/lib/fetch-page-drawer-meta', () => ({
  resolveDaoMembershipsForAccounts: async () => ({}),
}));
vi.mock('@/lib/prepare-feed-paint', () => ({
  FEED_REVEAL_BUDGET_MS: 2_500,
  feedAuthorIds: () => [],
  quotedSeedFromFeedRows: () => ({}),
  loadFeedQuotes: async () => ({}),
  loadFeedPollTallies: async () => ({}),
  settleFeedSidePaint: async () => ({
    quoted: {},
    tallies: {},
    memberships: {},
  }),
  seedDaoMembershipMisses: (_ids: unknown, memberships: unknown) => memberships,
}));

const { clearHomeFeedPageCacheForTests, loadHomeFeedPage } = await import(
  '@/lib/load-home-feed-page'
);

function page(postId: string) {
  return {
    items: [
      {
        accountId: 'alice.near',
        postId,
        value: '{"text":"hi"}',
        blockHeight: 1,
        blockTimestamp: 1,
      },
    ],
  };
}

describe('loadHomeFeedPage public cache', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    vi.useFakeTimers({ toFake: ['Date'] });
    recent.mockReset();
    clearHomeFeedPageCacheForTests();
    shared.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('shares one public page across visitors and keeps sorts apart', async () => {
    recent.mockResolvedValue(page('1'));
    const [a, b] = await Promise.all([
      loadHomeFeedPage({ sort: 'hot' }),
      loadHomeFeedPage({ sort: 'hot' }),
    ]);
    expect(a).toBe(b);
    expect(await loadHomeFeedPage({ sort: 'hot' })).toBe(a);
    expect(recent).toHaveBeenCalledTimes(1);
    await loadHomeFeedPage({ sort: 'recent' });
    expect(recent).toHaveBeenCalledTimes(2);
  });

  it('serves a slightly old page while refreshing it in the background', async () => {
    recent.mockResolvedValueOnce(page('1')).mockResolvedValue(page('2'));
    await loadHomeFeedPage();
    vi.setSystemTime(Date.now() + 20_000);
    expect((await loadHomeFeedPage())?.page.items[0]?.postId).toBe('1');
    expect(recent).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 20_000);
    const next = await loadHomeFeedPage();
    expect(next?.page.items[0]?.postId).toBe('2');
  });

  it('reuses the shared page on a fresh server and after a quiet spell', async () => {
    recent.mockResolvedValueOnce(page('1')).mockResolvedValue(page('2'));
    await loadHomeFeedPage();
    clearHomeFeedPageCacheForTests();
    expect((await loadHomeFeedPage())?.page.items[0]?.postId).toBe('1');
    expect(recent).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect((await loadHomeFeedPage())?.page.items[0]?.postId).toBe('1');
    expect(recent).toHaveBeenCalledTimes(2);
  });

  it('builds a new page when the shared one is too old', async () => {
    recent.mockResolvedValueOnce(page('1')).mockResolvedValue(page('2'));
    await loadHomeFeedPage();
    vi.setSystemTime(Date.now() + 6 * 60_000);
    expect((await loadHomeFeedPage())?.page.items[0]?.postId).toBe('2');
  });

  it('does not keep failures or empty pages', async () => {
    recent.mockRejectedValueOnce(new Error('down'));
    expect(await loadHomeFeedPage()).toBeNull();
    recent.mockResolvedValueOnce({ items: [] });
    expect((await loadHomeFeedPage())?.page.items).toEqual([]);
    recent.mockResolvedValueOnce(page('3'));
    expect((await loadHomeFeedPage())?.page.items[0]?.postId).toBe('3');
  });

  it('skips the shared cache when test stubs are on', async () => {
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    recent.mockResolvedValue(page('1'));
    await loadHomeFeedPage();
    await loadHomeFeedPage();
    expect(recent).toHaveBeenCalledTimes(2);
  });
});
