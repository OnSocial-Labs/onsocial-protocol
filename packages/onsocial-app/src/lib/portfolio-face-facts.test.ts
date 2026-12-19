import { afterEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    offers: { list },
  }),
}));

describe('loadPortfolioFaceOffers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    list.mockReset();
  });

  it('leaves offers unknown in Playwright so /api/offers stubs can fill the line', async () => {
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    const { loadPortfolioFaceOffers } = await import('./portfolio-face-facts');
    await expect(loadPortfolioFaceOffers('alice.testnet')).resolves.toEqual({
      offers: [],
      known: false,
    });
    expect(list).not.toHaveBeenCalled();
  });

  it('marks a successful live read known', async () => {
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    list.mockResolvedValue([
      {
        offerId: 'o-1',
        title: 'Brand identity',
        description: null,
        url: null,
        since: 1,
      },
    ]);
    const { loadPortfolioFaceOffers } = await import('./portfolio-face-facts');
    await expect(loadPortfolioFaceOffers('bob.testnet')).resolves.toEqual({
      offers: [
        {
          offerId: 'o-1',
          title: 'Brand identity',
          description: null,
          url: null,
          since: 1,
        },
      ],
      known: true,
    });
  });
});
