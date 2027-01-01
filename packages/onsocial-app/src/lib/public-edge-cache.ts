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
