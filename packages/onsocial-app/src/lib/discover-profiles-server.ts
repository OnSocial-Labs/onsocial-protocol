import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import type { DiscoverFaceFilter } from '@onsocial/sdk';
import type {
  DiscoverProfileFilters,
  DiscoverProfilesResponse,
} from '@/lib/discover-profiles';
import { discoverSearchOptionsFromFilters } from '@/lib/discover-profiles';
import { ACTIVE_API_URL, ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { e2eGraphStubsAllowed } from '@/lib/e2e-graph-stubs';
import { loadHiringDiscoverPage } from '@/lib/discover-hiring';
import { loadOffersDiscoverPage } from '@/lib/discover-offers';
import {
  loadDiscoverFaceTitles,
  withDiscoverFaceLines,
} from '@/lib/discover-face-line';
import { mapDiscoverPageToResponse } from '@/lib/discover-profiles-server-map';
import { PROFILE_EDGE_REVALIDATE_SECONDS } from '@/lib/public-edge-cache';

const DEFAULT_LIMIT = 24;

export const DISCOVER_PROFILES_CACHE_KEY = 'discover-profiles-v1';

/** First anonymous page only: 6 faces × offset 0 × limit 24. */
export const DISCOVER_PROFILES_SHARED_LIMIT = 24;
export const DISCOVER_PROFILES_SHARED_OFFSET = 0;

export type LoadDiscoverProfilesPageOptions = {
  fresh?: boolean;
};

function profilesCacheBypass(
  options?: LoadDiscoverProfilesPageOptions
): boolean {
  return (
    options?.fresh === true ||
    process.env.E2E_GRAPH_STUBS === '1' ||
    e2eGraphStubsAllowed()
  );
}

/**
 * Shared cache holds only the bounded anonymous first page. Free-text query,
 * industry, craft, viewer, and later pages stay live.
 */
export function canShareDiscoverProfilesCache(
  query: string,
  viewerAccountId: string | null,
  offset: number,
  limit: number,
  filters: DiscoverProfileFilters = {}
): boolean {
  return (
    viewerAccountId == null &&
    query.trim() === '' &&
    (filters.industry ?? '').trim() === '' &&
    (filters.craft ?? '').trim() === '' &&
    offset === DISCOVER_PROFILES_SHARED_OFFSET &&
    limit === DISCOVER_PROFILES_SHARED_LIMIT
  );
}

async function loadDiscoverProfilesPageUncached(
  query: string,
  viewerAccountId: string | null,
  offset = 0,
  limit = DEFAULT_LIMIT,
  filters: DiscoverProfileFilters = {}
): Promise<DiscoverProfilesResponse> {
  const os = createServerOnSocialClient();
  const face = filters.face ?? 'all';
  const industry = filters.industry?.trim() ?? '';
  const craft = filters.craft?.trim() ?? '';
  const needle = query.trim();

  if (face === 'offers' && needle) {
    try {
      const offers = await loadOffersDiscoverPage(os, {
        query: needle,
        viewerAccountId,
        offset,
        limit,
      });
      const mapped = await mapDiscoverPageToResponse(
        os,
        offers,
        query,
        limit,
        offset
      );
      return {
        ...mapped,
        face,
        industry,
        craft,
        hasMore: offers.hasMore,
        profiles: withDiscoverFaceLines(
          mapped.profiles,
          offers.leadTitles,
          'offers'
        ),
      };
    } catch {
      // Fall through to profile discover if the offers index is unavailable.
    }
  }

  if (face === 'hiring' && needle) {
    try {
      const hiring = await loadHiringDiscoverPage(os, {
        query: needle,
        industry,
        viewerAccountId,
        offset,
        limit,
      });
      const mapped = await mapDiscoverPageToResponse(
        os,
        hiring,
        query,
        limit,
        offset
      );
      return {
        ...mapped,
        face,
        industry,
        craft,
        hasMore: hiring.hasMore,
        profiles: withDiscoverFaceLines(
          mapped.profiles,
          hiring.leadTitles,
          'hiring'
        ),
      };
    } catch {
      // Fall through to profile discover if the jobs index is unavailable.
    }
  }

  const page = await os.query.profiles.discoverPage({
    query: needle || undefined,
    limit,
    offset,
    viewerAccountId: viewerAccountId ?? undefined,
    ...discoverSearchOptionsFromFilters(filters),
  });

  const mapped = await mapDiscoverPageToResponse(
    os,
    page,
    query,
    limit,
    offset
  );
  if (face === 'offers' || face === 'hiring') {
    try {
      const titles = await loadDiscoverFaceTitles(
        os,
        mapped.profiles.map((profile) => profile.accountId),
        face
      );
      return {
        ...mapped,
        face,
        industry,
        craft,
        profiles: withDiscoverFaceLines(mapped.profiles, titles, face),
      };
    } catch {
      // A missing title keeps the count line. The directory still lists.
    }
  }
  return { ...mapped, face, industry, craft };
}

async function readSharedDiscoverProfilesPage(
  face: DiscoverFaceFilter
): Promise<DiscoverProfilesResponse> {
  try {
    const cachedRead = unstable_cache(
      async () =>
        loadDiscoverProfilesPageUncached(
          '',
          null,
          DISCOVER_PROFILES_SHARED_OFFSET,
          DISCOVER_PROFILES_SHARED_LIMIT,
          { face }
        ),
      [
        DISCOVER_PROFILES_CACHE_KEY,
        ACTIVE_NEAR_NETWORK,
        ACTIVE_API_URL,
        face,
        String(DISCOVER_PROFILES_SHARED_OFFSET),
        String(DISCOVER_PROFILES_SHARED_LIMIT),
      ],
      { revalidate: PROFILE_EDGE_REVALIDATE_SECONDS }
    );
    return await cachedRead();
  } catch {
    // Thrown reads are never stored. Outside Next's cache, read live.
    return loadDiscoverProfilesPageUncached(
      '',
      null,
      DISCOVER_PROFILES_SHARED_OFFSET,
      DISCOVER_PROFILES_SHARED_LIMIT,
      { face }
    );
  }
}

const loadDiscoverProfilesPageCached = cache(
  async (face: DiscoverFaceFilter): Promise<DiscoverProfilesResponse> => {
    if (profilesCacheBypass()) {
      return loadDiscoverProfilesPageUncached(
        '',
        null,
        DISCOVER_PROFILES_SHARED_OFFSET,
        DISCOVER_PROFILES_SHARED_LIMIT,
        { face }
      );
    }
    return readSharedDiscoverProfilesPage(face);
  }
);

export async function loadDiscoverProfilesPage(
  query: string,
  viewerAccountId: string | null,
  offset = 0,
  limit = DEFAULT_LIMIT,
  filters: DiscoverProfileFilters = {},
  options?: LoadDiscoverProfilesPageOptions
): Promise<DiscoverProfilesResponse> {
  if (
    !profilesCacheBypass(options) &&
    canShareDiscoverProfilesCache(
      query,
      viewerAccountId,
      offset,
      limit,
      filters
    )
  ) {
    return loadDiscoverProfilesPageCached(filters.face ?? 'all');
  }
  return loadDiscoverProfilesPageUncached(
    query,
    viewerAccountId,
    offset,
    limit,
    filters
  );
}
