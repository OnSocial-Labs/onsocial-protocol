import type { OnSocial } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';

export type GuildConfig = NonNullable<
  Awaited<ReturnType<OnSocial['groups']['getConfig']>>
>;

const configs = createAppCache<GuildConfig>({
  name: 'guild-thread-config',
  max: 30,
  ttlMs: 60_000,
});

class MissingGuildConfig extends Error {}

/** Group settings shared by room titles and every post opened from that group. */
export function loadGuildThreadConfig(
  client: OnSocial,
  groupId: string,
  fresh = false
): Promise<GuildConfig | null> {
  const hit = fresh ? undefined : configs.get(groupId);
  if (hit) return Promise.resolve(hit);
  if (fresh) configs.delete(groupId);
  return configs
    .load(groupId, async () => {
      const raw = await client.groups.getConfig(groupId);
      if (!raw) throw new MissingGuildConfig();
      return raw;
    })
    .catch((error: unknown) => {
      if (error instanceof MissingGuildConfig) return null;
      throw error;
    });
}

/** Group settings already read this minute. */
export function peekGuildThreadConfig(groupId: string): GuildConfig | null {
  return configs.get(groupId) ?? null;
}
