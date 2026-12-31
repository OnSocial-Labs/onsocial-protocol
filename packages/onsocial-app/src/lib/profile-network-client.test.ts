import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPostAuthorProfileCache,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import * as profileNetworkApi from './profile-network-client';
import { fetchNetworkOrbit } from './profile-network-client';

/** Matches PROFILE_NETWORK_CACHE_MAX — a graph walk plus a few searches. */
const PROFILE_NETWORK_CACHE_MAX = 48;

function resetNetworkCache(): void {
  const clear = (
    profileNetworkApi as { clearProfileNetworkCacheForTests?: () => void }
  ).clearProfileNetworkCacheForTests;
  clear?.();
}

function orbitResponse(): Response {
  return new Response(
    JSON.stringify({
      accounts: [],
      counts: { incoming: 1, outgoing: 0, mutual: 0 },
      centerMood: null,
      viewerKnownCount: 0,
      subjectEndorsedCount: 0,
      search: null,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

describe('profile network cache bound', () => {
  afterEach(() => {
    resetNetworkCache();
    vi.unstubAllGlobals();
  });

  it('evicts the oldest orbit past the cap', async () => {
    const published = (
      profileNetworkApi as { PROFILE_NETWORK_CACHE_MAX?: number }
    ).PROFILE_NETWORK_CACHE_MAX;
    if (published !== undefined) {
      expect(published).toBe(PROFILE_NETWORK_CACHE_MAX);
    }
    const fetchMock = vi.fn(() => Promise.resolve(orbitResponse()));
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < PROFILE_NETWORK_CACHE_MAX + 1; i += 1) {
      await fetchNetworkOrbit({
        accountId: `p${i}.near`,
        viewerAccountId: null,
      });
    }
    await fetchNetworkOrbit({ accountId: 'p0.near', viewerAccountId: null });
    expect(fetchMock).toHaveBeenCalledTimes(PROFILE_NETWORK_CACHE_MAX + 2);
    await fetchNetworkOrbit({
      accountId: `p${PROFILE_NETWORK_CACHE_MAX}.near`,
      viewerAccountId: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(PROFILE_NETWORK_CACHE_MAX + 2);
  });

  it('does not refresh recency on read — the oldest write is evicted', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(orbitResponse()));
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < PROFILE_NETWORK_CACHE_MAX; i += 1) {
      await fetchNetworkOrbit({
        accountId: `q${i}.near`,
        viewerAccountId: null,
      });
    }
    await fetchNetworkOrbit({ accountId: 'q0.near', viewerAccountId: null });
    expect(fetchMock).toHaveBeenCalledTimes(PROFILE_NETWORK_CACHE_MAX);
    await fetchNetworkOrbit({
      accountId: `q${PROFILE_NETWORK_CACHE_MAX}.near`,
      viewerAccountId: null,
    });
    await fetchNetworkOrbit({ accountId: 'q1.near', viewerAccountId: null });
    expect(fetchMock).toHaveBeenCalledTimes(PROFILE_NETWORK_CACHE_MAX + 1);
    await fetchNetworkOrbit({ accountId: 'q0.near', viewerAccountId: null });
    expect(fetchMock).toHaveBeenCalledTimes(PROFILE_NETWORK_CACHE_MAX + 2);
  });
});

describe('orbit faces and the shared profile entity', () => {
  afterEach(() => {
    resetNetworkCache();
    clearPostAuthorProfileCache();
    vi.unstubAllGlobals();
  });

  it('shows a name saved after the orbit was cached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              accounts: [
                {
                  accountId: 'me.near',
                  name: 'Old',
                  avatarUrl: null,
                  kind: 'mutual',
                },
              ],
              counts: { incoming: 0, outgoing: 0, mutual: 1 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
      )
    );
    const options = { accountId: 'center.near', viewerAccountId: null };
    await fetchNetworkOrbit(options);
    seedPostAuthorProfile(
      { accountId: 'me.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    const cached = await fetchNetworkOrbit(options);
    expect(cached.accounts[0]).toEqual(
      expect.objectContaining({ name: 'New', kind: 'mutual' })
    );
  });
});

describe('profile network stale-while-revalidate', () => {
  afterEach(() => {
    resetNetworkCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('paints the stale orbit at once and refreshes it once in the background', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => Promise.resolve(orbitResponse()));
    vi.stubGlobal('fetch', fetchMock);
    const options = { accountId: 'swr.near', viewerAccountId: null };

    const first = await fetchNetworkOrbit(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await fetchNetworkOrbit(options);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(46_000);
    const onRevalidate = vi.fn();
    // Start both stale reads before the background refresh can replace the cache.
    const stalePaint = fetchNetworkOrbit(options, { onRevalidate });
    const staleAgain = fetchNetworkOrbit(options, { onRevalidate });
    await expect(stalePaint).resolves.toBe(first);
    await expect(staleAgain).resolves.toBe(first);
    await vi.runAllTimersAsync();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onRevalidate).toHaveBeenCalledTimes(2);
  });

  it('aborts a cold fetch once its only caller leaves', async () => {
    let seen: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo, init?: RequestInit) => {
        seen = init?.signal ?? undefined;
        return new Promise<Response>(() => undefined);
      })
    );
    const controller = new AbortController();
    const pending = fetchNetworkOrbit(
      { accountId: 'leave.near', viewerAccountId: null },
      { signal: controller.signal }
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen?.aborted).toBe(true);
  });
});
