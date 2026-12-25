/**
 * Account-keyed guild membership hint cache (Standing-style).
 * Per-tab session cache — never store isMember on the public shell cache.
 */

import { createAppCache } from '@/lib/app-cache';

export interface GuildMembershipCacheEntry {
  isMember: boolean;
  joinPending: boolean;
}

/** Soft cap so a long guild-hopping session stays small. */
export const GUILD_MEMBERSHIP_CACHE_MAX = 100;

const guildMembershipCache = createAppCache<GuildMembershipCacheEntry>({
  name: 'guild-membership',
  max: GUILD_MEMBERSHIP_CACHE_MAX,
  viewer: true,
});

export function guildMembershipCacheKey(
  accountId: string,
  groupId: string
): string {
  return `${accountId.trim()}\n${groupId.trim()}`;
}

export function readGuildMembershipCache(
  accountId: string,
  groupId: string
): GuildMembershipCacheEntry | undefined {
  if (!accountId.trim() || !groupId.trim()) return undefined;
  return guildMembershipCache.get(guildMembershipCacheKey(accountId, groupId));
}

export function writeGuildMembershipCache(
  accountId: string,
  groupId: string,
  entry: GuildMembershipCacheEntry
): void {
  if (!accountId.trim() || !groupId.trim()) return;
  guildMembershipCache.set(guildMembershipCacheKey(accountId, groupId), entry);
}

export function clearGuildMembershipCacheForTests(): void {
  guildMembershipCache.clear();
}
