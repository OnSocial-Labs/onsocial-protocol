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
  isInterceptMisfireSegment: () => false,
}));
vi.mock('@/features/discover/discover-panel', () => ({
  DiscoverOverlaySheet: () => null,
}));
vi.mock('@/components/overlay/overlay-intercept-root', () => ({
  OverlayInterceptRoot: ({ children }: { children: unknown }) => children,
}));
vi.mock('@/components/overlay/intercept-misfire-recovery', () => ({
  InterceptMisfireRecovery: () => null,
}));
vi.mock('@/components/portfolio/portfolio-face-overlay-leave', () => ({
  PortfolioFaceOverlayLeave: () => null,
}));

describe('Discover overlay shared seed', () => {
  beforeEach(() => {
    loadDiscoverTrendingSeed.mockReset();
    loadDiscoverProfilesPage.mockReset();
    loadDiscoverTrendingSeed.mockResolvedValue({ posts: [] });
    loadDiscoverProfilesPage.mockResolvedValue(null);
  });

  it('loads the shared trending seed', async () => {
    const { default: DiscoverOverlayRoute } = await import('./page');
    await DiscoverOverlayRoute({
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
