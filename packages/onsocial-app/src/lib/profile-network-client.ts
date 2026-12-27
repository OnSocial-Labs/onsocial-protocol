import { createAppCache } from '@/lib/app-cache';
import {
  seedProfileEntityFaces,
  withProfileEntityFace,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';
import {
  isProfileSearchQuery,
  normalizeProfileSearchQuery,
} from '@/lib/profile-account-search';
import type {
  NetworkFilterKind,
  NetworkOrbitPayload,
  NetworkOrbitSearchMeta,
  NetworkStandingCounts,
} from '@/lib/profile-network';

export type NetworkOrbitResult = {
  accounts: NetworkOrbitPayload['accounts'];
  counts: NetworkStandingCounts;
  centerMood: NetworkOrbitPayload['centerMood'] | null;
  viewerKnownCount: number;
  subjectEndorsedCount: number;
  search: NetworkOrbitSearchMeta | null;
};

const FRESH_MS = 45_000;
const STALE_MS = 5 * 60_000;
/**
 * Subject × viewer × filter × search. Orbit loads skip the read and still
 * write. A heavy graph walk is about 40 tapped faces plus a few searches.
 * Each value is a full ring sample. Reads do not refresh recency.
 */
export const PROFILE_NETWORK_CACHE_MAX = 48;

const memoryCache = createAppCache<NetworkOrbitResult>({
  name: 'profile-network',
  max: PROFILE_NETWORK_CACHE_MAX,
  staleMs: FRESH_MS,
  ttlMs: STALE_MS,
  viewer: true,
});

export function clearProfileNetworkCacheForTests(): void {
  memoryCache.clear();
}

function buildRequestKey(options: {
  accountId: string;
  viewerAccountId: string | null;
  searchQuery?: string;
  filter?: NetworkFilterKind;
}): string {
  return [
    options.accountId,
    options.viewerAccountId ?? '',
    options.filter ?? 'all',
    normalizeProfileSearchQuery(options.searchQuery),
  ].join('|');
}

function buildRequestUrl(options: {
  accountId: string;
  viewerAccountId: string | null;
  searchQuery?: string;
  filter?: NetworkFilterKind;
}): string {
  const search = new URLSearchParams({ accountId: options.accountId });
  if (options.viewerAccountId) {
    search.set('viewerAccountId', options.viewerAccountId);
  }
  const normalizedQuery = normalizeProfileSearchQuery(options.searchQuery);
  if (isProfileSearchQuery(normalizedQuery)) {
    search.set('q', normalizedQuery);
  }
  if (options.filter && options.filter !== 'all') {
    search.set('filter', options.filter);
  }
  return `/api/profile/network?${search.toString()}`;
}

async function fetchNetworkOrbitFresh(
  options: {
    accountId: string;
    viewerAccountId: string | null;
    searchQuery?: string;
    filter?: NetworkFilterKind;
  },
  signal?: AbortSignal
): Promise<NetworkOrbitResult> {
  const res = await fetch(buildRequestUrl(options), {
    cache: 'no-store',
    signal,
  });
  if (!res.ok) {
    throw new Error('Network orbit request failed');
  }

  const body = (await res.json()) as Partial<NetworkOrbitPayload>;
  const accounts = body.accounts ?? [];
  seedProfileEntityFaces(accounts);
  return {
    accounts,
    counts: {
      incoming: Number(body.counts?.incoming ?? 0),
      outgoing: Number(body.counts?.outgoing ?? 0),
      mutual: Number(body.counts?.mutual ?? 0),
    },
    centerMood: body.centerMood ?? null,
    viewerKnownCount: Number(body.viewerKnownCount ?? 0),
    subjectEndorsedCount: Number(body.subjectEndorsedCount ?? 0),
    search: body.search ?? null,
  };
}

/** Faces carry the shared profile entity, so an edit saved since still shows. */
function withProfileEntityFaces(
  result: NetworkOrbitResult
): NetworkOrbitResult {
  const accounts = withProfileEntityRows(
    result.accounts,
    withProfileEntityFace
  );
  return accounts === result.accounts ? result : { ...result, accounts };
}

/**
 * In-memory stale-while-revalidate for repeat orbit/search requests
 * in-session. The server route is the source of truth on first load. A cold
 * fetch is shared and aborts only when every caller's signal has.
 */
export async function fetchNetworkOrbit(
  options: {
    accountId: string;
    viewerAccountId: string | null;
    searchQuery?: string;
    filter?: NetworkFilterKind;
  },
  fetchOptions?: {
    signal?: AbortSignal;
    onRevalidate?: (result: NetworkOrbitResult) => void;
    skipMemoryCache?: boolean;
  }
): Promise<NetworkOrbitResult> {
  const key = buildRequestKey(options);
  const load = (signal: AbortSignal) => fetchNetworkOrbitFresh(options, signal);

  if (!fetchOptions?.skipMemoryCache) {
    const cached = memoryCache.peek(key);
    if (cached) {
      if (memoryCache.stale(key)) {
        memoryCache.load(key, load).then(
          (data) => fetchOptions?.onRevalidate?.(withProfileEntityFaces(data)),
          () => undefined
        );
      }
      return withProfileEntityFaces(cached);
    }
  }

  return withProfileEntityFaces(
    await memoryCache.load(key, load, { signal: fetchOptions?.signal })
  );
}
