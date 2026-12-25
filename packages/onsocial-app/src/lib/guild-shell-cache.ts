/**
 * In-memory guild shell cache (Standing/Discover style).
 * Per-tab only — name / banner / badge for instant revisit chrome.
 */

import { createAppCache } from '@/lib/app-cache';

export interface GuildShellCacheEntry {
  name: string;
  bannerUrl: string | null;
  badgeUrl: string | null;
  accessGated: boolean;
  memberDriven: boolean;
  description: string;
  topics: string[];
}

/** Soft cap so a long guild-hopping session stays small. */
export const GUILD_SHELL_CACHE_MAX = 50;

const guildShellCache = createAppCache<GuildShellCacheEntry>({
  name: 'guild-shell',
  max: GUILD_SHELL_CACHE_MAX,
});

export function guildShellCacheKey(groupId: string): string {
  return groupId.trim();
}

export function readGuildShellCache(
  groupId: string
): GuildShellCacheEntry | undefined {
  const key = guildShellCacheKey(groupId);
  if (!key) return undefined;
  return guildShellCache.get(key);
}

export function writeGuildShellCache(
  groupId: string,
  entry: GuildShellCacheEntry
): void {
  const key = guildShellCacheKey(groupId);
  if (!key) return;
  guildShellCache.set(key, entry);
}

export function clearGuildShellCacheForTests(): void {
  guildShellCache.clear();
}
