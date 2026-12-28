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

/** Internal segment that serves the solid Writing shelf past interception. */
export const SOLID_WRITING_SEGMENT = 'writing-shelf';

/**
 * Soft navigation from outside an account route would hit the Writing
 * intercept with the wrong segment. Serve the solid shelf under the same URL.
 */
export function solidWritingRewritePathname(
  pathname: string,
  nextUrl: string | null
): string | null {
  if (!nextUrl) return null;
  const match = pathname.match(/^\/(@[^/]+)\/writing\/?$/);
  if (!match?.[1]) return null;
  const from = nextUrl.split('/')[1] ?? '';
  if (from.startsWith('@') || from.toLowerCase().startsWith('%40')) return null;
  return `/${match[1]}/${SOLID_WRITING_SEGMENT}`;
}

/** The internal segment is never a public URL. */
export function solidWritingAliasRedirect(pathname: string): string | null {
  const match = pathname.match(
    new RegExp(`^/(@[^/]+)/${SOLID_WRITING_SEGMENT}/?$`)
  );
  return match?.[1] ? `/${match[1]}/writing` : null;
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
