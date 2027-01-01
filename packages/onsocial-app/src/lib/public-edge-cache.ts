/**
 * Shared public-only Edge CDN cache headers and profile tag helpers.
 *
 * Rules:
 * - Browser `max-age=0` ensures phones always validate against the nearby edge
 *   instead of trapping stale data in local browser HTTP cache.
 * - `s-maxage=15, stale-while-revalidate=60` absorbs traffic spikes at Vercel
 *   Edge while capping worst-case public lag to ≤15s (and ~1–2s after
 *   `revalidateProfileEdgeCache`).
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

/**
 * Best-effort background purge after an owner commits a public profile, mood,
 * face layout, or offer change so visitors see the update immediately.
 */
export function revalidateProfileEdgeCache(accountId: string): void {
  const id = accountId.trim().toLowerCase();
  if (!id || typeof window === 'undefined' || typeof fetch !== 'function') {
    return;
  }
  void fetch('/api/revalidate/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: id }),
    keepalive: true,
  }).catch(() => undefined);
}
