import { createAppCache } from '@/lib/app-cache';
import {
  fetchProfileSocialStandings,
  type ProfileSocialStandingsResponse,
  type StanceDetailKind,
  type StandingAccountSummary,
} from '@/lib/profile-social-standings';
import {
  seedProfileEntityRows,
  withProfileEntityRow,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';

/**
 * Profile × kind (3) × settled search. Load-more rewrites the same key.
 * A heavy session is about 16 profiles with all three kinds, or ~30 opens
 * on the default kind plus a few searches. Each entry is the merged list,
 * so this is the recent back-stack.
 */
export const STANDING_LIST_CACHE_MAX = 48;

export interface StandingListCacheEntry {
  viewerAccountId: string | null;
  accounts: StandingAccountSummary[];
  listTotal: number;
  hasMore: boolean;
  counts?: { incoming: number; outgoing: number; mutual: number };
}

const standingListCache = createAppCache<StandingListCacheEntry>({
  name: 'standing-list',
  max: STANDING_LIST_CACHE_MAX,
  viewer: true,
});

export function standingListCacheKey(
  accountId: string,
  kind: StanceDetailKind,
  searchQuery: string,
  viewerAccountId: string | null
): string {
  const viewerKey = viewerAccountId ?? '__anon__';
  return `${accountId}:${kind}:${searchQuery || '__all__'}:${viewerKey}`;
}

/** Rows carry the shared profile entity, so an edit saved since still shows. */
export function readStandingListCache(
  key: string
): StandingListCacheEntry | undefined {
  const entry = standingListCache.get(key);
  if (!entry) return undefined;
  const accounts = withProfileEntityRows(entry.accounts, withProfileEntityRow);
  return accounts === entry.accounts ? entry : { ...entry, accounts };
}

export function writeStandingListCache(
  key: string,
  entry: StandingListCacheEntry
): void {
  standingListCache.set(key, entry);
}

/** A standing page, written into the shared profile entity and read back over it. */
export async function fetchStandingListPage(
  accountId: string,
  viewerAccountId: string | null,
  direction: StanceDetailKind,
  offset: number,
  q = ''
): Promise<ProfileSocialStandingsResponse> {
  const response = await fetchProfileSocialStandings(
    accountId,
    viewerAccountId,
    direction,
    offset,
    q
  );
  seedProfileEntityRows(response.accounts);
  return {
    ...response,
    accounts: withProfileEntityRows(response.accounts, withProfileEntityRow),
  };
}

export function clearStandingListCacheForTests(): void {
  standingListCache.clear();
}
