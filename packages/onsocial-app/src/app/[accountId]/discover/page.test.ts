import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadDiscoverTrendingSeed = vi.fn();
const loadDiscoverProfilesPage = vi.fn();

vi.mock('@/lib/discover-trending-server', () => ({
  loadDiscoverTrendingSeed: (...args: unknown[]) =>
    loadDiscoverTrendingSeed(...args),
}));
vi.mock('@/lib/discover-profiles-server', () => ({
  loadDiscoverProfilesPage: (...args: unknown[]) =>
    loadDiscoverProfilesPage(...args),
}));
vi.mock('@/lib/resolve-account', () => ({
  resolveAccountId: async () => 'alice.testnet',
}));
vi.mock('@/features/discover/discover-page-panel', () => ({
  DiscoverPagePanel: () => null,
}));

describe('account Discover page shared seed', () => {
  beforeEach(() => {
    loadDiscoverTrendingSeed.mockReset();
    loadDiscoverProfilesPage.mockReset();
    loadDiscoverTrendingSeed.mockResolvedValue({ posts: [] });
    loadDiscoverProfilesPage.mockResolvedValue(null);
  });

  it('loads the shared trending seed', async () => {
    const { default: DiscoverAccountPage } = await import('./page');
    await DiscoverAccountPage({
      params: Promise.resolve({ accountId: '@alice.testnet' }),
      searchParams: Promise.resolve({}),
    });
    expect(loadDiscoverTrendingSeed).toHaveBeenCalledTimes(1);
    expect(loadDiscoverTrendingSeed).toHaveBeenCalledWith();
    expect(loadDiscoverProfilesPage).toHaveBeenCalledWith('', null, 0, 24, {
      face: 'all',
    });
  });
});
