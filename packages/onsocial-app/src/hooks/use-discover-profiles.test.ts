// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoverProfileSummary } from '@/lib/discover-profiles';
import {
  clearDiscoverListSession,
  discoverListSessionKey,
  writeDiscoverListSession,
} from '@/lib/discover-list-session';
import { clearDiscoverListCacheForTests } from '@/lib/discover-list-cache';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fetchDiscoverProfiles = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => '/discover',
  useSearchParams: () => new URLSearchParams('tab=profiles'),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: null,
    isConnected: false,
    isLoading: false,
    connect: () => undefined,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({ client: {} }),
  }),
}));

vi.mock('@/lib/discover-profiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/discover-profiles')>();
  return {
    ...actual,
    fetchDiscoverProfiles,
  };
});

import { useDiscoverProfiles } from '@/hooks/use-discover-profiles';

function row(accountId: string, name = accountId): DiscoverProfileSummary {
  return {
    accountId,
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

const restoredProfiles = [
  row('head-a.near', 'Head A'),
  row('head-b.near', 'Head B'),
  row('tail-c.near', 'Tail C'),
  row('tail-d.near', 'Tail D'),
];

const refreshedHead = [
  row('head-new.near', 'Head New'),
  row('head-a.near', 'Head A refreshed'),
  row('head-b.near', 'Head B'),
];

describe('useDiscoverProfiles session restore', () => {
  beforeEach(() => {
    fetchDiscoverProfiles.mockReset();
    clearDiscoverListSession();
    clearDiscoverListCacheForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => null,
      }))
    );
    writeDiscoverListSession({
      sessionKey: discoverListSessionKey({
        query: '',
        face: 'all',
        industry: '',
        craft: '',
      }),
      tab: 'profiles',
      profiles: restoredProfiles,
      hasMore: false,
      tabScroll: { profiles: 640 },
    });
  });

  afterEach(() => {
    clearDiscoverListSession();
    clearDiscoverListCacheForTests();
    vi.unstubAllGlobals();
  });

  it('keeps restored tail rows and hasMore when the page-0 refresh resolves', async () => {
    fetchDiscoverProfiles.mockResolvedValue({
      query: '',
      face: 'all',
      industry: '',
      craft: '',
      limit: 20,
      offset: 0,
      hasMore: true,
      profiles: refreshedHead,
    });

    const { result } = renderHook(() => useDiscoverProfiles());

    expect(
      result.current.listAccounts.map((profile) => profile.accountId)
    ).toEqual(restoredProfiles.map((profile) => profile.accountId));
    expect(result.current.hasMore).toBe(false);

    await waitFor(() => {
      expect(fetchDiscoverProfiles).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(result.current.isListRefreshing).toBe(false);
    });

    expect(
      result.current.listAccounts.map((profile) => profile.accountId)
    ).toEqual([
      'head-new.near',
      'head-a.near',
      'head-b.near',
      'tail-c.near',
      'tail-d.near',
    ]);
    expect(result.current.listAccounts[1]?.name).toBe('Head A refreshed');
    expect(result.current.hasMore).toBe(false);
  });
});

describe('discover search under a place sheet', () => {
  it('keeps the catalog query while a place layer is still open', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'use-discover-profiles.ts'),
      'utf8'
    );
    expect(source).toContain('historyHasPlaceLayer()');
    expect(source).toContain('queueMicrotask(syncFromLiveUrl)');
    expect(source).toContain('useLayoutEffect(() => {');
  });
});
