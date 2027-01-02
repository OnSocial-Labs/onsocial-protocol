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

/** Underlay captured when a place opens. Search is part of the page. */
export function captureUnderlayHref(pathname: string, search = ''): string {
  return appLocationHref(pathname, search);
}

/** Route identity. "Still on Market" ignores `?kind=` and sort. */
export function underlayRoutePath(
  href: string | null | undefined
): string | null {
  if (!href) return null;
  const path = hrefAppLocation(href).split('?')[0];
  return path || '/';
}

/**
 * URL to write when a place clears.
 * Off the underlay route (the drop's `/collection/…`): the captured href.
 * On that route with a live query: keep it (do not strip Discover `?q=`).
 * On that route with an empty query: put the captured filters back.
 */
export function underlayClearTarget(
  underlay: string,
  livePathname: string,
  liveSearch: string
): string {
  const stored = hrefAppLocation(underlay);
  const route = underlayRoutePath(stored);
  if (!route || livePathname !== route) return stored;
  if (normalizedSearch(liveSearch)) {
    return appLocationHref(livePathname, liveSearch);
  }
  return stored;
}

/**
 * When the last place sheet closes, write the underlay URL if the address bar
 * still shows the overlay path. Skip while a close `history.back()` is in
 * flight — that pop owns the restore; a racing replace can peel too far.
 */
export function shouldRepairUnderlayHrefOnSheetClosed(input: {
  liveHref: string;
  targetHref: string;
  closePopPending: boolean;
}): boolean {
  if (input.closePopPending) return false;
  return hrefAppLocation(input.liveHref) !== hrefAppLocation(input.targetHref);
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
 * Leave target is the page already under this place sheet.
 * Dismiss the stack (series→drop→same series, vault→vault). Do not park-hop
 * onto the underlay — that leaves a fixed sheet stealing scroll.
 */
export function placeLeaveIsUnderlay(opts: {
  underlay: string | null | undefined;
  pathname: string;
  search: string;
  href: string;
}): boolean {
  const underlay = opts.underlay?.trim();
  if (!underlay) return false;
  if (isSameAppLocation(opts.pathname, opts.search, opts.href)) return true;
  return hrefAppLocation(underlay) === hrefAppLocation(opts.href);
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
  const targetPath = target.split('?')[0] || '/';
  // A profile link can carry `?essay=` and the face can land without it.
  // That is still the hop. Market `?creator=` stays a query hop.
  if (/^\/@[^/]+$/.test(targetPath) && pathname === targetPath) return true;
  if (target.includes('?')) return false;
  return pathname === target;
}

export type ProfileHopPhase = {
  /** Exact pathname + search match. */
  landed: boolean;
  /** Park the place stack. */
  active: boolean;
  /** Search left the pre-hop value and never matched the target. */
  abandoned: boolean;
};

/**
 * `active` parks the place stack.
 * A query hop is in flight only while the pathname matches and the search is
 * still the value from hop start — the frame before Next publishes `?creator=`.
 * A different search that still is not the target abandons the hop.
 * After it has landed, the same pathname stays parked across later search
 * edits (sort, clear creator). Those are not a return to the underlay.
 */
export function profileHopPhase(
  pathname: string,
  search: string,
  profileHop: string | null,
  sawProfileHop: boolean,
  hopStartSearch = ''
): ProfileHopPhase {
  const landed = isProfileHopLocation(pathname, search, profileHop);
  if (!profileHop) return { landed: false, active: false, abandoned: false };
  const target = hrefAppLocation(profileHop);
  const hopPath = target.split('?')[0] || '/';
  const onHopPath = pathname === hopPath;
  const searchNow = normalizedSearch(search);
  const start = normalizedSearch(hopStartSearch);
  const queryHop = target.includes('?');
  const inFlight =
    !sawProfileHop && !landed && onHopPath && searchNow === start;
  const abandoned =
    !sawProfileHop && !landed && onHopPath && queryHop && searchNow !== start;
  const settledOnPath = sawProfileHop && onHopPath;
  return {
    landed,
    abandoned,
    active: landed || inFlight || settledOnPath,
  };
}

export type ProfileHopClear = 'abandon' | 'return' | null;

/**
 * `abandon` — the push never landed. Clear the hop and let the pending
 * restore put the place entry back.
 * `return` — Back landed on the underlay. Same clear.
 * A same-pathname search edit after landing is neither.
 */
export function profileHopClear(opts: {
  phase: ProfileHopPhase;
  sawProfileHop: boolean;
  pathname: string;
  underlayPath: string | null;
  profileHop: string | null;
  search: string;
  hopStartSearch: string;
  popped: boolean;
  timedOut: boolean;
}): ProfileHopClear {
  if (!opts.profileHop) return null;
  if (opts.phase.abandoned) return 'abandon';
  if (opts.timedOut && !opts.phase.landed && !opts.sawProfileHop) {
    return 'abandon';
  }
  if (!opts.sawProfileHop || opts.phase.landed) return null;
  const underlayRoute = underlayRoutePath(opts.underlayPath);
  if (underlayRoute == null || opts.pathname !== underlayRoute) return null;
  const hopPath = hrefAppLocation(opts.profileHop).split('?')[0] || '/';
  if (opts.pathname !== hopPath) return 'return';
  const backToStart =
    opts.popped &&
    normalizedSearch(opts.search) === normalizedSearch(opts.hopStartSearch);
  return backToStart ? 'return' : null;
}
