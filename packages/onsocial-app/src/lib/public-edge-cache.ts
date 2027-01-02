/**
 * Shared public-only Edge CDN cache headers and profile tag helpers.
 *
 * Rules:
 * - Browser `max-age=0` ensures phones always validate against the nearby edge
 *   instead of trapping stale data in local browser HTTP cache.
 * - `s-maxage=15, stale-while-revalidate=60` absorbs traffic spikes at the edge.
 *   A public copy can stay fresh for 15s, then be served stale for up to 60s
 *   while the edge revalidates. There is no public purge endpoint: CDN copies
 *   are not cleared by Next `revalidateTag`, and an unauthenticated purge
 *   would let anyone force origin reads.
 * - Viewer-specific or financial routes MUST use `PRIVATE_NO_STORE_HEADER`.
 */
export const PUBLIC_EDGE_CACHE_HEADER =
  'public, max-age=0, s-maxage=15, stale-while-revalidate=60';

export const PRIVATE_NO_STORE_HEADER = 'private, no-store';

export const PROFILE_EDGE_REVALIDATE_SECONDS = 15;

export function profileFaceCacheTag(accountId: string): string {
  return `profile-face:${accountId.trim().toLowerCase()}`;
}

export function publicEdgeCacheHeaders(options?: {
  bypass?: boolean;
}): Record<string, string> {
  return {
    'Cache-Control': options?.bypass
      ? PRIVATE_NO_STORE_HEADER
      : PUBLIC_EDGE_CACHE_HEADER,
  };
}

export const CACHE_TTL = {
  default: { sMaxAge: 15, swr: 60 },
  medium: { sMaxAge: 30, swr: 60 },
  long: { sMaxAge: 60, swr: 120 },
  rallyShort: { sMaxAge: 15, swr: 45 },
} as const;

export type CachePolicy = {
  known: boolean;
  viewer?: boolean;
  failed?: boolean;
  fresh?: boolean;
  ttl?: keyof typeof CACHE_TTL;
};

export function cachePolicyHeaders(
  policy: CachePolicy
): Record<string, string> {
  if (
    policy.known !== true ||
    policy.viewer === true ||
    policy.failed === true ||
    policy.fresh === true
  ) {
    return { 'Cache-Control': PRIVATE_NO_STORE_HEADER };
  }
  const ttlName = policy.ttl ?? 'default';
  const ttl = CACHE_TTL[ttlName];
  if (!ttl) {
    return { 'Cache-Control': PRIVATE_NO_STORE_HEADER };
  }
  return {
    'Cache-Control': `public, max-age=0, s-maxage=${ttl.sMaxAge}, stale-while-revalidate=${ttl.swr}`,
  };
}
