/** @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscoverProfileSummary } from '@/lib/discover-profiles';

const fetchDiscoverProfiles = vi.hoisted(() => vi.fn());

vi.mock('@/lib/discover-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/discover-profiles')>()),
  fetchDiscoverProfiles,
}));

import {
  clearPostAuthorProfileCache,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import { ProfileAccountSearchPicks } from '@/components/profile/profile-account-search-picks';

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
  cleanup();
  clearPostAuthorProfileCache();
  fetchDiscoverProfiles.mockReset();
});

describe('account search picks and the shared profile entity', () => {
  it('keeps a saved name over a search page the indexer has not caught up with', async () => {
    seedPostAuthorProfile(
      { accountId: 'me.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    fetchDiscoverProfiles.mockResolvedValue({
      profiles: [discoverRow('Old')],
      hasMore: false,
    });
    render(
      <ProfileAccountSearchPicks query="me" enabled onPick={() => undefined} />
    );
    await waitFor(() => {
      expect(screen.getByText('New')).toBeTruthy();
    });
    expect(screen.queryByText('Old')).toBeNull();
  });
});
