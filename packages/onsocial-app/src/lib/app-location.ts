/**
 * App Router location is pathname + search. Place layers rewrite
 * `window.location` with native history, so Next's pathname stays on the
 * underlay — `/market` and `/market?creator=` share that pathname.
 */

function compareParam(left: [string, string], right: [string, string]): number {
  if (left[0] < right[0]) return -1;
  if (left[0] > right[0]) return 1;
  if (left[1] < right[1]) return -1;
  if (left[1] > right[1]) return 1;
  return 0;
}

/** Query string without `?`, params in name order so order does not matter. */
function normalizedSearch(search: string): string {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) return '';
  const entries = [...new URLSearchParams(raw).entries()].sort(compareParam);
  return new URLSearchParams(entries).toString();
}

/** Pathname + search. Hash is not part of the location. */
export function hrefAppLocation(href: string): string {
  const bare = (href.split('#')[0] ?? href).trim();
  const q = bare.indexOf('?');
  const path = (q === -1 ? bare : bare.slice(0, q)) || '/';
  const query = normalizedSearch(q === -1 ? '' : bare.slice(q + 1));
  return query ? `${path}?${query}` : path;
}

/** Next pathname + `useSearchParams` search, as one location. */
export function appLocationHref(pathname: string, search = ''): string {
  const path = pathname || '/';
  const query = normalizedSearch(search);
  return query ? `${path}?${query}` : path;
}

/**
 * True when `href` is already the App Router location.
 * `/market` is not `/market?creator=`. An exact match must not push again.
 */
export function isSameAppLocation(
  pathname: string,
  search: string,
  href: string
): boolean {
  return appLocationHref(pathname, search) === hrefAppLocation(href);
}

/**
 * True once a place-layer leave has landed.
 * A path-only hop (`/@id/collectibles`) arrives on that pathname.
 * A query hop (`/market?creator=`) arrives only when the search matches.
 */
export function isProfileHopLocation(
  pathname: string,
  search: string,
  profileHop: string | null
): boolean {
  if (!profileHop) return false;
  const current = appLocationHref(pathname, search);
  const target = hrefAppLocation(profileHop);
  if (current === target) return true;
  if (target.includes('?')) return false;
  return pathname === target;
}

/**
 * `active` parks the place stack. A query hop (`/market?creator=`) is active
 * as soon as the pathname matches, before Next search state catches up —
 * otherwise that frame looks like a foreign route and unmounts the drop.
 * After the hop has landed, only a full location match stays active, so
 * Back from `/market?creator=` to `/market` unparks.
 */
export function profileHopPhase(
  pathname: string,
  search: string,
  profileHop: string | null,
  sawProfileHop: boolean
): { landed: boolean; active: boolean } {
  const landed = isProfileHopLocation(pathname, search, profileHop);
  if (!profileHop) return { landed: false, active: false };
  const hopPath = hrefAppLocation(profileHop).split('?')[0] || '/';
  const inFlight = !sawProfileHop && pathname === hopPath;
  return { landed, active: landed || inFlight };
}
