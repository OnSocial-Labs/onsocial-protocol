/**
 * In-memory DAO branding cache — same family as guild / series shell caches.
 */

import type { DaoBranding } from '@/features/protocol/dao-branding';
import { createAppCache } from '@/lib/app-cache';

/**
 * One branding record per DAO visited. Same family as the guild shell (50).
 * A heavy directory pass is the two protocol DAOs plus a few dozen community
 * faces.
 */
export const DAO_SHELL_CACHE_MAX = 40;

const cache = createAppCache<DaoBranding | null>({
  name: 'dao-shell',
  max: DAO_SHELL_CACHE_MAX,
});

export function seedDaoBrandingCache(
  daoAccountId: string,
  branding: DaoBranding | null
): void {
  const id = daoAccountId.trim().toLowerCase();
  if (!id) return;
  cache.set(id, branding);
}

export function readDaoBrandingCache(
  daoAccountId: string
): DaoBranding | null | undefined {
  const id = daoAccountId.trim().toLowerCase();
  if (!id) return undefined;
  return cache.get(id);
}

export function invalidateDaoBrandingCache(daoAccountId: string): void {
  cache.delete(daoAccountId.trim().toLowerCase());
}

export function clearDaoBrandingCacheForTests(): void {
  cache.clear();
}
