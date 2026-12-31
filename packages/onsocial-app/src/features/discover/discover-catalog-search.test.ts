import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscoverProfileSummary } from '@/lib/discover-profiles';

const fetchDiscoverProfiles = vi.hoisted(() => vi.fn());

vi.mock('@/lib/discover-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/discover-profiles')>()),
  fetchDiscoverProfiles,
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      graphql: async () => ({
        data: { articlesSearch: [], scarcesCollectionsCurrent: [] },
      }),
    },
  }),
}));

import {
  clearPostAuthorProfileCache,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import { loadDiscoverCatalog } from '@/features/discover/discover-catalog-search';

function discoverRow(name: string): DiscoverProfileSummary {
  return {
    accountId: 'me.near',
    name,
    bio: null,
    avatarUrl: null,
    standingCount: 0,
    standingWithCount: 0,
    mutualStandingCount: 0,
    endorsementsReceivedCount: 0,
    endorsementsGivenCount: 0,
    moodId: 'protocol',
    viewerStanding: false,
    theyStandWithViewer: false,
    targetEndorsedViewer: false,
    viewerEndorsed: false,
  };
}

afterEach(() => {
  clearPostAuthorProfileCache();
  fetchDiscoverProfiles.mockReset();
});

describe('discover catalog search people and the shared profile entity', () => {
  it('keeps a saved name over a catalog page the indexer has not caught up with', async () => {
    seedPostAuthorProfile(
      { accountId: 'me.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    fetchDiscoverProfiles.mockResolvedValue({
      profiles: [discoverRow('Old')],
      hasMore: false,
    });
    const results = await loadDiscoverCatalog('me');
    expect(results.people[0]?.name).toBe('New');
    expect(results.people[0]?.standingCount).toBe(0);
    expect(results.people[0]?.moodId).toBe('protocol');
  });
});
