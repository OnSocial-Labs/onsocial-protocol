import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/resolve-account', () => ({
  resolveAccountId: async () => 'alice.testnet',
  resolveAccountPage: async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return { accountId: 'alice.testnet' };
  },
}));

vi.mock('@/lib/page-data', () => ({
  fetchPublicPageData: async () => null,
}));

vi.mock('@/lib/profile-shell', () => ({
  loadProfileShell: async () => null,
}));

vi.mock('@/lib/load-dao-page', () => ({
  resolveDaoPortfolioSummary: () => null,
}));

vi.mock('@/lib/portfolio-hero-path', () => ({
  loadPortfolioHeroDaoContext: async () => ({ page: null }),
}));

vi.mock('@/lib/portfolio-dao-entity', () => ({
  resolveProtocolFaceDaoKind: () => null,
}));

vi.mock('@/lib/protocol-face-pair', () => ({
  protocolFacePairSibling: () => null,
}));

vi.mock('@/components/portfolio/portfolio-account-face', () => ({
  PortfolioAccountFace: () => null,
}));

vi.mock('@/components/portfolio/protocol-face-pair', () => ({
  ProtocolFacePair: () => null,
  ProtocolFacePairFallback: () => null,
}));

describe('account page lookups', () => {
  it('starts search params while the account id is still resolving', async () => {
    const { default: AccountPage } = await import('./page');
    let searchStarted = false;
    let searchFinishedDuringResolve = false;
    const searchParams = new Promise<{
      avatar?: string | string[];
      avatarMode?: string | string[];
    }>((resolve) => {
      searchStarted = true;
      queueMicrotask(() => {
        searchFinishedDuringResolve = true;
        resolve({});
      });
    });
    const pending = AccountPage({
      params: Promise.resolve({ accountId: '@alice.testnet' }),
      searchParams,
    });
    await Promise.resolve();
    expect(searchStarted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(searchFinishedDuringResolve).toBe(true);
    await pending;
  });
});
