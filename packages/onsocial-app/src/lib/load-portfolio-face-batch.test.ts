import { afterEach, describe, expect, it, vi } from 'vitest';

const graphqlMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    query: { graphql: graphqlMock },
    profiles: {
      avatarUrl: (p: { avatar?: string }) => p.avatar ?? null,
      bannerUrl: (p: { banner?: string }) => p.banner ?? null,
      avatarMedia: (p: { avatar?: string }) =>
        p.avatar ? { kind: 'image', url: p.avatar } : null,
      bannerMedia: (p: { banner?: string }) =>
        p.banner ? { kind: 'image', url: p.banner } : null,
    },
  }),
}));

import { loadPortfolioFaceBatch } from '@/lib/load-portfolio-face-batch';

afterEach(() => {
  graphqlMock.mockReset();
});

describe('loadPortfolioFaceBatch', () => {
  it('loads shell, pageConfig, profileRow, reputation, postCount, and articlePresence in one GraphQL call', async () => {
    graphqlMock.mockResolvedValueOnce({
      data: {
        profilesCurrent: [
          {
            accountId: 'alice.testnet',
            field: 'name',
            value: 'Alice',
            blockHeight: 100,
            blockTimestamp: 1000,
            operation: 'set',
          },
          {
            accountId: 'alice.testnet',
            field: 'banner',
            value: 'https://cdn.test/banner.png',
            blockHeight: 100,
            blockTimestamp: 1000,
            operation: 'set',
          },
        ],
        pagesCurrent: [
          {
            accountId: 'alice.testnet',
            dataId: 'main',
            value: JSON.stringify({
              mood: { id: 'celebration' },
              face: { avatarMode: 'cover', heroSource: 'banner' },
            }),
            operation: 'set',
          },
        ],
        profileSearch: [
          {
            accountId: 'alice.testnet',
            name: 'Alice',
            bio: null,
            avatar: null,
            banner: 'https://cdn.test/banner.png',
            standingCount: 11,
            standingWithCount: 4,
            mutualStandingCount: 2,
            endorsementsReceivedCount: 3,
            endorsementsGivenCount: 1,
            firstProfileTimestamp: 900,
            lastProfileBlock: 100,
            lastProfileTimestamp: 1000,
            lastActivityBlock: 101,
          },
        ],
        reputationScores: [
          {
            reputation: '84.5',
            rank: 7,
            socialScore: '10',
            commitmentScore: '10',
            qualityScore: '10',
            consistencyScore: '10',
            scarcesScore: '10',
            confidenceScore: '0.9',
            totalPosts: 15,
            paidSupportSpenders: 2,
            uniqueInboundPeers: 5,
            uniqueScarceFans: 1,
            amplifyEvents: 3,
            lockMonths: 6,
          },
        ],
        postsCurrentAggregate: { aggregate: { count: 14 } },
        longformPosts: [
          {
            value: JSON.stringify({
              text: 'Hello world',
              x: { onsocial: { article: { title: 'Field Notes' } } },
            }),
          },
        ],
      },
    });

    const result = await loadPortfolioFaceBatch('alice.testnet');

    expect(graphqlMock).toHaveBeenCalledTimes(1);
    expect(result).not.toBeNull();
    expect(result?.shell?.name).toBe('Alice');
    expect(result?.shell?.bannerUrl).toBe('https://cdn.test/banner.png');
    expect(result?.pageConfig).toEqual({
      mood: { id: 'celebration' },
      face: { avatarMode: 'cover', heroSource: 'banner' },
    });
    expect(result?.profileRow?.standingCount).toBe(11);
    expect(result?.reputation?.reputation).toBe(84.5);
    expect(result?.reputation?.rank).toBe(7);
    expect(result?.postCount).toBe(14);
    expect(result?.articlePresence).toBe(true);
  });

  it('returns null when the batched GraphQL query throws so callers can fall back', async () => {
    graphqlMock.mockRejectedValueOnce(new Error('network down'));
    const result = await loadPortfolioFaceBatch('offline.testnet');
    expect(result).toBeNull();
  });
});
