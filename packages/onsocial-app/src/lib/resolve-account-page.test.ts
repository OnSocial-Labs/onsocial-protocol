import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchPublicPageData = vi.fn();

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound');
  },
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
}));

vi.mock('@/lib/page-data', () => ({
  fetchPublicPageData: (...args: unknown[]) => fetchPublicPageData(...args),
}));

describe('resolveAccountPage', () => {
  beforeEach(() => {
    fetchPublicPageData.mockReset();
  });

  it('resolves the account id without waiting on page data', async () => {
    const { resolveAccountPage } = await import('@/lib/resolve-account');
    await expect(
      resolveAccountPage(Promise.resolve({ accountId: '@Alice.Testnet' }))
    ).resolves.toEqual({ accountId: 'alice.testnet' });
    expect(fetchPublicPageData).not.toHaveBeenCalled();
  });
});
