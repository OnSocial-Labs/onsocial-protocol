/**
 * Room titles keyed by guild + channel. Guild feeds fill this when structure
 * is known; pointerdown / open warms the rest so the chip keeps one line seat
 * and usually paints the real title on first frame.
 */

import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  guildSpaceFeedChannel,
  parseGuildStructure,
} from '@/features/guilds/guild-structure';
import { createAppCache } from '@/lib/app-cache';
import { loadGuildThreadConfig } from '@/lib/guild-config-cache';

/**
 * One title map per guild (space ids and feed channels). Same count as the
 * guild page cache, so a guild whose page is cached keeps its room titles.
 */
export const GUILD_CHANNEL_TITLE_GUILD_LIMIT = 50;

const titlesByGuild = createAppCache<Record<string, string>>({
  name: 'guild-channel-titles',
  max: GUILD_CHANNEL_TITLE_GUILD_LIMIT,
});

/** Store room titles for a guild (from structure / All feed). */
export function seedGuildChannelTitles(
  groupId: string,
  titles: Record<string, string>
): void {
  const guild = groupId.trim();
  if (!guild) return;
  const next = { ...titlesByGuild.peek(guild) };
  let changed = false;
  for (const [channel, title] of Object.entries(titles)) {
    const id = channel.trim();
    const label = title.trim();
    if (!id || !label) continue;
    next[id] = label;
    changed = true;
  }
  if (changed) titlesByGuild.set(guild, next);
}

/** Title already known for this guild room — no fetch. */
export function peekGuildChannelTitle(
  groupId: string,
  channel: string
): string | undefined {
  const guild = groupId.trim();
  const id = channel.trim();
  if (!guild || !id) return undefined;
  return titlesByGuild.get(guild)?.[id];
}

/** All cached titles for a guild — merge under live structure maps. */
export function guildChannelTitlesForGroup(
  groupId: string
): Record<string, string> {
  const guild = groupId.trim();
  if (!guild) return {};
  return { ...titlesByGuild.peek(guild) };
}

/**
 * Prefetch room titles for a guild (pointerdown / open). Skips when the
 * cache already has rooms for that guild.
 */
export function warmGuildChannelTitles(groupId: string): void {
  const guild = groupId.trim();
  if (!guild || titlesByGuild.has(guild)) return;
  titlesByGuild
    .load(guild, async () => {
      const raw = await loadGuildThreadConfig(
        createReadOnlyOnSocialClient(),
        guild
      );
      if (!raw) throw new Error('guild config missing');
      const structure = parseGuildStructure(raw);
      const titles: Record<string, string> = {};
      for (const space of structure.spaces) {
        const label = space.title.trim();
        if (!label) continue;
        for (const channel of [space.id, guildSpaceFeedChannel(space)]) {
          const id = channel.trim();
          if (id) titles[id] = label;
        }
      }
      if (Object.keys(titles).length === 0) {
        throw new Error('guild has no titled rooms');
      }
      return titles;
    })
    // Panel load still fills titles; the channel seat stays reserved.
    .catch(() => undefined);
}

/** Test helper — drop every cached room title. */
export function clearGuildChannelTitles(): void {
  titlesByGuild.clear();
}
