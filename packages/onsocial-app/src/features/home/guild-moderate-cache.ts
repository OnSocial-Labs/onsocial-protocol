import { createAppCache } from '@/lib/app-cache';

const moderateCache = createAppCache<boolean>({
  name: 'guild-moderate',
  max: 64,
  ttlMs: 30_000,
  viewer: true,
});

export function guildModerateCacheKey(
  viewerAccountId: string,
  groupId: string
): string {
  return `${viewerAccountId}:${groupId}`;
}

export function peekGuildModerate(
  viewerAccountId: string,
  groupId: string
): boolean | undefined {
  return moderateCache.peek(guildModerateCacheKey(viewerAccountId, groupId));
}

export async function loadGuildModerate(
  viewerAccountId: string,
  groupId: string,
  fetcher: () => Promise<boolean>
): Promise<boolean> {
  return moderateCache.load(
    guildModerateCacheKey(viewerAccountId, groupId),
    fetcher
  );
}
