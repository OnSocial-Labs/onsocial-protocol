const ACCOUNT_ROUTE_PREFIX = '@';

/**
 * Account id from an `@…` route segment, or null when the segment is not an
 * account route. NEAR account ids are case-insensitive; the canonical form is
 * lowercase (same as bare-path rescue in `resolveAccountId`).
 */
export function normalizeAccountRoute(segment: string): string | null {
  const decodedSegment = decodeURIComponent(segment).trim();

  if (!decodedSegment.startsWith(ACCOUNT_ROUTE_PREFIX)) {
    return null;
  }

  const accountId = decodedSegment.slice(1).trim().toLowerCase();

  if (!accountId) {
    return null;
  }

  return accountId;
}

/**
 * When `/@MixedCase…` (optional suffix) is not already canonical, return the
 * lowercase pathname. Query is left to the caller. Null when no redirect.
 */
export function canonicalAtAccountPathname(pathname: string): string | null {
  const path = pathname.trim();
  if (!path.startsWith('/')) return null;
  const match = path.match(/^\/(@[^/]+)(\/.*)?$/);
  if (!match?.[1]) return null;
  const head = match[1];
  const rest = match[2] ?? '';
  let decodedHead: string;
  try {
    decodedHead = decodeURIComponent(head);
  } catch {
    decodedHead = head;
  }
  const lowerHead = decodedHead.toLowerCase();
  if (decodedHead === lowerHead) return null;
  return `/${lowerHead}${rest}`;
}
