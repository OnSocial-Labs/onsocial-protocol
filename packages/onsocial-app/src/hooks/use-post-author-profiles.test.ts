import { afterEach, describe, expect, it, vi } from 'vitest';

const statsForAccounts = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: { profiles: { statsForAccounts } },
    profiles: { getMany: vi.fn() },
  }),
}));

import {
  POST_AUTHOR_PROFILE_CACHE_LIMIT,
  arePostAuthorProfilesResolved,
  clearPostAuthorProfileCache,
  postAuthorProfileCacheSize,
  prefetchPostAuthorProfiles,
  prefetchPublicProfileFaceSummaries,
  seedPostAuthorProfile,
  seedPostAuthorProfilesFromFeed,
  selectPostAuthorProfiles,
  subscribePostAuthorProfiles,
} from './use-post-author-profiles';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  publicProfileFaceLayoutKnown,
} from '@/lib/public-profile-face-seed';

afterEach(() => {
  clearPostAuthorProfileCache();
  clearPublicProfileFaceCacheForTests();
  statsForAccounts.mockReset();
});

describe('post author profile batch fetch', () => {
  it('shares in-flight authors across overlapping batches and settles misses', async () => {
    statsForAccounts.mockImplementation(async (ids: string[]) =>
      ids
        .filter((id) => id !== 'ghost.testnet')
        .map((id) => ({ accountId: id, name: id.split('.')[0] }))
    );
    const listener = vi.fn();
    const unsubscribe = subscribePostAuthorProfiles(listener);

    await Promise.all([
      prefetchPostAuthorProfiles(['ann.testnet', 'ghost.testnet']),
      prefetchPostAuthorProfiles(['ann.testnet', 'bob.testnet']),
    ]);

    expect(statsForAccounts).toHaveBeenCalledTimes(2);
    expect(statsForAccounts.mock.calls[0]?.[0]).toEqual([
      'ann.testnet',
      'ghost.testnet',
    ]);
    expect(statsForAccounts.mock.calls[1]?.[0]).toEqual(['bob.testnet']);
    expect(
      arePostAuthorProfilesResolved([
        'ann.testnet',
        'bob.testnet',
        'ghost.testnet',
      ])
    ).toBe(true);
    expect(
      selectPostAuthorProfiles(['ann.testnet', 'ghost.testnet'], true)
    ).toEqual({
      'ann.testnet': expect.objectContaining({ displayName: 'ann' }),
    });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});

describe('post author profile seeding', () => {
  it('evicts the oldest profiles once the LRU cap is hit', () => {
    const limit = POST_AUTHOR_PROFILE_CACHE_LIMIT;
    for (let i = 0; i < limit + 5; i += 1) {
      seedPostAuthorProfile({
        accountId: `lru-${i}.testnet`,
        displayName: `L${i}`,
        avatarUrl: null,
      });
    }
    expect(postAuthorProfileCacheSize()).toBe(limit);
    expect(
      selectPostAuthorProfiles(['lru-0.testnet'], true)['lru-0.testnet']
    ).toBeUndefined();
    expect(
      selectPostAuthorProfiles([`lru-${limit + 4}.testnet`], true)[
        `lru-${limit + 4}.testnet`
      ]?.displayName
    ).toBe(`L${limit + 4}`);
  });

  it('notifies subscribers only when asked and only on change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePostAuthorProfiles(listener);

    // Render-phase contract: writes without notify stay silent — snapshot
    // reads in the same render pass pick them up instead.
    seedPostAuthorProfile({
      accountId: 'seed-one.testnet',
      displayName: 'One',
      avatarUrl: null,
    });
    expect(listener).not.toHaveBeenCalled();

    // Unchanged reseed is a no-op even with notify — subscribers must not
    // wake for identity-preserving writes.
    seedPostAuthorProfile(
      { accountId: 'seed-one.testnet', displayName: 'One', avatarUrl: null },
      { notify: true }
    );
    expect(listener).not.toHaveBeenCalled();

    seedPostAuthorProfile(
      { accountId: 'seed-one.testnet', displayName: 'Oneder', avatarUrl: null },
      { notify: true }
    );
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    seedPostAuthorProfile(
      {
        accountId: 'seed-one.testnet',
        displayName: 'Onederful',
        avatarUrl: null,
      },
      { notify: true }
    );
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('seeds feed authors and quoted ref authors with one notification', () => {
    const listener = vi.fn();
    const unsubscribe = subscribePostAuthorProfiles(listener);

    seedPostAuthorProfilesFromFeed(
      [
        {
          accountId: 'seed-two.testnet',
          authorName: 'Two',
          refAuthor: 'seed-three.testnet',
          refAuthorName: 'Three',
        },
      ],
      { notify: true }
    );
    expect(listener).toHaveBeenCalledTimes(1);
    expect(
      selectPostAuthorProfiles(['seed-two.testnet', 'seed-three.testnet'], true)
    ).toEqual({
      'seed-two.testnet': expect.objectContaining({ displayName: 'Two' }),
      'seed-three.testnet': expect.objectContaining({ displayName: 'Three' }),
    });

    unsubscribe();
  });

  it('keeps cached bio, kind, and industry on a feed author seed', () => {
    seedPostAuthorProfile({
      accountId: 'seed-two.testnet',
      displayName: 'Old',
      avatarUrl: null,
      bio: 'Cached bio',
      kind: 'person',
      industry: 'Music',
    });

    seedPostAuthorProfilesFromFeed(
      [
        {
          accountId: 'seed-two.testnet',
          authorName: 'Two',
          authorAvatar: null,
        },
      ],
      { notify: true }
    );

    expect(
      selectPostAuthorProfiles(['seed-two.testnet'], true)['seed-two.testnet']
    ).toEqual(
      expect.objectContaining({
        displayName: 'Two',
        bio: 'Cached bio',
        kind: 'person',
        industry: 'Music',
      })
    );
  });

  it('stores a resolved CDN avatar when the seed still has an ipfs ref', () => {
    seedPostAuthorProfile({
      accountId: 'ipfs-author.testnet',
      displayName: 'Ipfs Author',
      avatarUrl: 'ipfs://bafyAuthorAvatar',
    });
    expect(
      selectPostAuthorProfiles(['ipfs-author.testnet'], true)[
        'ipfs-author.testnet'
      ]?.avatarUrl
    ).toBe('https://cdn.testnet.onsocial.id/ipfs/bafyAuthorAvatar');
  });

  it('keeps a warm process cache off the server snapshot', () => {
    seedPostAuthorProfile({
      accountId: 'warm-author.testnet',
      displayName: 'Warm Author',
      avatarUrl: 'https://cdn.example/warm.png',
    });

    expect(selectPostAuthorProfiles(['warm-author.testnet'], false)).toEqual(
      {}
    );
    expect(
      selectPostAuthorProfiles(['warm-author.testnet'], true)[
        'warm-author.testnet'
      ]?.displayName
    ).toBe('Warm Author');
  });

  it('lets a saved edit replace an older fetch, cleared fields included', () => {
    const fetched = {
      'owner.testnet': {
        accountId: 'owner.testnet',
        displayName: 'Old Name',
        avatarUrl: 'https://cdn.example/old.png',
        bio: 'Old bio',
      },
    };
    seedPostAuthorProfile(fetched['owner.testnet']);
    seedPostAuthorProfile(
      {
        accountId: 'owner.testnet',
        displayName: 'New Name',
        avatarUrl: null,
        bio: '',
      },
      { notify: true, replace: true }
    );

    const profile = selectPostAuthorProfiles(['owner.testnet'], true, fetched)[
      'owner.testnet'
    ];
    expect(profile).toEqual(
      expect.objectContaining({
        displayName: 'New Name',
        avatarUrl: null,
        bio: null,
      })
    );
  });

  it('warms public face seed (banner, mood, avatarMode, heroSource, signals) via prefetchPublicProfileFaceSummaries', async () => {
    seedPostAuthorProfilesFromFeed([
      {
        accountId: 'berry.testnet',
        authorName: 'Berry',
        authorAvatar: 'https://cdn.example/berry.png',
      },
    ]);
    statsForAccounts.mockResolvedValueOnce([
      {
        accountId: 'berry.testnet',
        name: 'Berry',
        bio: 'Maker',
        avatar: 'https://cdn.example/berry.png',
        banner: 'https://cdn.example/berry-banner.png',
        standingCount: 9,
        standingWithCount: 4,
        mutualStandingCount: 2,
        endorsementsReceivedCount: 1,
        endorsementsGivenCount: 0,
        reputation: 42,
        pageConfig: {
          mood: { id: 'broadsheet' },
          face: { avatarMode: 'cover', heroSource: 'avatar' },
        },
      },
    ]);

    await prefetchPublicProfileFaceSummaries(['berry.testnet']);

    const face = peekPublicProfileFace('berry.testnet')!;
    expect(face).toMatchObject({
      moodId: 'broadsheet',
      avatarMode: 'cover',
      heroSource: 'avatar',
      bannerUrl: 'https://cdn.example/berry-banner.png',
      standingCount: 9,
      reputation: 42,
      pinsKnown: true,
    });
    expect(publicProfileFaceLayoutKnown(face)).toBe(true);
  });
});
