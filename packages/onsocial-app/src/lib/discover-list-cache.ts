import type { DiscoverFaceFilter } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import {
  fetchDiscoverProfiles,
  type DiscoverProfileFilters,
  type DiscoverProfileSummary,
  type DiscoverProfilesResponse,
} from '@/lib/discover-profiles';
import {
  seedProfileEntityRows,
  withProfileEntityRow,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';

/**
 * Query × 6 faces × industry × craft. A heavy session is one pass over the
 * face rail, a handful of industries on the faces that show them, a few
 * crafts, and some searches — not the 37×12 catalog. Each entry is a page
 * of profiles.
 */
export const DISCOVER_LIST_CACHE_MAX = 36;

export interface DiscoverListCacheEntry {
  viewerAccountId: string | null;
  profiles: DiscoverProfileSummary[];
  hasMore: boolean;
}

const discoverListCache = createAppCache<DiscoverListCacheEntry>({
  name: 'discover-list',
  max: DISCOVER_LIST_CACHE_MAX,
  viewer: true,
});

export function discoverListCacheKey(
  searchQuery: string,
  viewerAccountId: string | null,
  face: DiscoverFaceFilter = 'all',
  industry = '',
  craft = ''
): string {
  const viewerKey = viewerAccountId ?? '__anon__';
  const industryKey = industry.trim() || '__any__';
  const craftKey = craft.trim() || '__any__';
  return `discover:${searchQuery || '__all__'}:${viewerKey}:${face}:${industryKey}:${craftKey}`;
}

/** Rows carry the shared profile entity, so an edit saved since still shows. */
export function readDiscoverListCache(
  key: string
): DiscoverListCacheEntry | undefined {
  const entry = discoverListCache.get(key);
  if (!entry) return undefined;
  const profiles = withProfileEntityRows(entry.profiles, withProfileEntityRow);
  return profiles === entry.profiles ? entry : { ...entry, profiles };
}

export function writeDiscoverListCache(
  key: string,
  entry: DiscoverListCacheEntry
): void {
  discoverListCache.set(key, entry);
}

/** A Discover page, written into the shared profile entity and read back over it. */
export async function fetchDiscoverListPage(
  query: string,
  viewerAccountId: string | null,
  offset: number,
  signal: AbortSignal | undefined,
  filters: DiscoverProfileFilters
): Promise<DiscoverProfilesResponse> {
  const response = await fetchDiscoverProfiles(
    query,
    viewerAccountId,
    offset,
    signal,
    filters
  );
  seedProfileEntityRows(response.profiles);
  return {
    ...response,
    profiles: withProfileEntityRows(response.profiles, withProfileEntityRow),
  };
}

export function clearDiscoverListCacheForTests(): void {
  discoverListCache.clear();
}
