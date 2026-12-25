import { afterEach, describe, expect, it, vi } from 'vitest';

const statsForAccounts = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: { profiles: { statsForAccounts }, graphql: vi.fn() },
  }),
}));

import {
  clearPostAuthorProfileCache,
  peekPostAuthorProfile,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import {
  clearProfileListAccountsCache,
  loadProfileListAccounts,
  peekProfileListAccounts,
  profileListAccountsCacheKey,
} from '@/lib/load-profile-list-accounts';

afterEach(() => {
  clearProfileListAccountsCache();
  clearPostAuthorProfileCache();
  statsForAccounts.mockReset();
});

describe('profileListAccountsCacheKey', () => {
  it('sorts ids so order does not fork the cache', () => {
    expect(profileListAccountsCacheKey(['b.near', 'a.near'], 'me.near')).toBe(
      profileListAccountsCacheKey(['a.near', 'b.near'], 'me.near')
    );
  });

  it('scopes by viewer', () => {
    expect(profileListAccountsCacheKey(['a.near'], 'me.near')).not.toBe(
      profileListAccountsCacheKey(['a.near'], 'you.near')
    );
  });

  it('starts with an empty peek before any warm load', () => {
    expect(peekProfileListAccounts(['a.near'], 'me.near')).toBeNull();
  });
});

describe('profile list rows and the shared profile entity', () => {
  it('seeds every profile field without an account id stand-in name', async () => {
    statsForAccounts.mockResolvedValue([
      { accountId: 'a.near', name: '', bio: 'Builder', industry: 'Music' },
    ]);
    await loadProfileListAccounts(['a.near'], null);
    expect(peekPostAuthorProfile('a.near')).toEqual(
      expect.objectContaining({
        displayName: '',
        bio: 'Builder',
        industry: 'Music',
      })
    );
  });

  it('shows an edit saved after the roster loaded', async () => {
    statsForAccounts.mockResolvedValue([
      { accountId: 'a.near', name: 'Old', avatar: null },
    ]);
    await loadProfileListAccounts(['a.near'], null);
    seedPostAuthorProfile(
      { accountId: 'a.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    expect(peekProfileListAccounts(['a.near'], null)?.[0]?.name).toBe('New');
    expect((await loadProfileListAccounts(['a.near'], null))[0]?.name).toBe(
      'New'
    );
    expect(statsForAccounts).toHaveBeenCalledTimes(1);
  });
});
