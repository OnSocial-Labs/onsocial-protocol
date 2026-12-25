/**
 * In-memory guild page + per-room feed cache (same tab).
 * Lets client guild hops and room flips paint instantly instead of blanking.
 */

import type { GroupMemberRow, GroupStats, PostRow } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import type { GuildConfigSnapshot } from '@/features/guilds/guild-config';
import type { GuildSpace } from '@/features/guilds/guild-structure';
import { guildSpaceMatchesPostChannel } from '@/features/guilds/guild-structure';
import type { GuildShellCacheEntry } from '@/lib/guild-shell-cache';

export interface GuildPageCacheEntry {
  config: GuildConfigSnapshot;
  shell: GuildShellCacheEntry;
  stats: GroupStats | null;
  indexedMemberCount: number | null;
  members: GroupMemberRow[];
  postCount: number | null;
  structureResolved: boolean;
}

export interface GuildFeedCacheEntry {
  posts: PostRow[];
  hasMore: boolean;
  /** Descending keyset edge — prefer over offset for load-more. */
  nextBeforeBlockHeight?: number;
  /** Content-path tie-break — pair with `nextBeforeBlockHeight`. */
  nextBeforeEventKey?: string;
}

/** Soft cap so a long guild-hopping session stays small. */
export const GUILD_PAGE_CACHE_MAX = 50;
export const GUILD_FEED_CACHE_MAX = 80;

const pageCache = createAppCache<GuildPageCacheEntry>({
  name: 'guild-page',
  max: GUILD_PAGE_CACHE_MAX,
});
const feedCache = createAppCache<GuildFeedCacheEntry>({
  name: 'guild-feed',
  max: GUILD_FEED_CACHE_MAX,
});

export function guildPageCacheKey(groupId: string): string {
  return groupId.trim();
}

export function guildFeedCacheKey(
  groupId: string,
  filterId: string = 'all'
): string {
  const id = groupId.trim();
  const filter = filterId.trim() || 'all';
  return id ? `${id}::${filter}` : '';
}

export function readGuildPageCache(
  groupId: string
): GuildPageCacheEntry | undefined {
  const key = guildPageCacheKey(groupId);
  if (!key) return undefined;
  return pageCache.get(key);
}

export function writeGuildPageCache(
  groupId: string,
  entry: GuildPageCacheEntry
): void {
  const key = guildPageCacheKey(groupId);
  if (!key) return;
  pageCache.set(key, entry);
}

export function readGuildFeedCache(
  groupId: string,
  filterId: string = 'all'
): GuildFeedCacheEntry | undefined {
  const key = guildFeedCacheKey(groupId, filterId);
  if (!key) return undefined;
  return feedCache.get(key);
}

export function writeGuildFeedCache(
  groupId: string,
  filterId: string,
  entry: GuildFeedCacheEntry
): void {
  const key = guildFeedCacheKey(groupId, filterId);
  if (!key) return;
  feedCache.set(key, entry);
}

export function clearGuildPageCacheForTests(): void {
  pageCache.clear();
  feedCache.clear();
}

/** Instant room paint from the already-fetched "all" feed while the indexer query runs. */
export function filterGuildPostsForSpace(
  posts: readonly PostRow[],
  space: GuildSpace | null
): PostRow[] {
  if (!space) return [...posts];
  return posts.filter((post) =>
    guildSpaceMatchesPostChannel(space, post.channel)
  );
}
