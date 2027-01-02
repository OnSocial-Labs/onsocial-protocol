import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadDiscoverTrendingSeed = vi.fn();
const loadDiscoverProfilesPage = vi.fn();
const loadGuildsIndexPage = vi.fn();

vi.mock('@/lib/discover-trending-server', () => ({
  loadDiscoverTrendingSeed: (...args: unknown[]) =>
    loadDiscoverTrendingSeed(...args),
}));
vi.mock('@/lib/discover-profiles-server', () => ({
  loadDiscoverProfilesPage: (...args: unknown[]) =>
    loadDiscoverProfilesPage(...args),
}));
vi.mock('@/lib/load-guilds-index-page', () => ({
  loadGuildsIndexPage: (...args: unknown[]) => loadGuildsIndexPage(...args),
}));
vi.mock('@/features/discover/discover-page-panel', () => ({
  DiscoverPagePanel: () => null,
}));
vi.mock('@/features/discover/discover-loading-screen', () => ({
  DiscoverLoadingScreen: () => null,
}));

describe('Discover page shared seed', () => {
  beforeEach(() => {
    loadDiscoverTrendingSeed.mockReset();
    loadDiscoverProfilesPage.mockReset();
    loadGuildsIndexPage.mockReset();
    loadDiscoverTrendingSeed.mockResolvedValue({ posts: [] });
    loadDiscoverProfilesPage.mockResolvedValue(null);
    loadGuildsIndexPage.mockResolvedValue(null);
  });

  it('loads the shared trending seed on the default Moving tab', async () => {
    const { default: DiscoverPage } = await import('./page');
    await DiscoverPage({ searchParams: Promise.resolve({}) });
    expect(loadDiscoverTrendingSeed).toHaveBeenCalledTimes(1);
    expect(loadDiscoverTrendingSeed).toHaveBeenCalledWith();
  });
});
