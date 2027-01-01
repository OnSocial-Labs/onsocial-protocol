import { APP_HOME_PATH } from '@/lib/app-routes';

export const OS_IN_APP_TRAIL_MAX = 40;

/** Same-app path + query only. Never the gate (`/`) or `/api`. */
export function normalizeOsTrailHref(
  raw: string | null | undefined
): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  const noHash = trimmed.split('#')[0] ?? '';
  if (!noHash.startsWith('/') || noHash.startsWith('//')) return null;
  if (noHash === '/') return null;
  if (noHash === '/api' || noHash.startsWith('/api/')) return null;
  const [path, query] = noHash.split('?');
  if (!path || path === '/') return null;
  return query ? `${path}?${query}` : path;
}

/** Daily root — Home has no dock Back and resets the in-tab trail. */
export function isRootOsTrailHref(href: string | null | undefined): boolean {
  return normalizeOsTrailHref(href) === APP_HOME_PATH;
}

export type OsInAppTrailMode = 'push' | 'replace' | 'pop';

/**
 * Screens opened in this tab, oldest first.
 * Dock Back pops one. A later screen must not erase the place under it.
 * `replace` updates the current entry without inflating history depth (so
 * query/tab `replaceState` on a cold deep-link still falls back on Back).
 * Landing on plain `/home` resets the trail to the daily root.
 */
export function reduceOsInAppTrail(
  hrefs: readonly string[],
  href: string,
  mode: OsInAppTrailMode = 'push'
): string[] {
  const next = normalizeOsTrailHref(href);
  if (!next) return [...hrefs];
  if (next === APP_HOME_PATH) return [APP_HOME_PATH];
  if (mode === 'pop') {
    const index = hrefs.lastIndexOf(next);
    return index >= 0 ? hrefs.slice(0, index + 1) : [next];
  }
  if (mode === 'replace') {
    if (hrefs.length === 0) return [next];
    if (hrefs[hrefs.length - 1] === next) return [...hrefs];
    return [...hrefs.slice(0, -1), next];
  }
  if (hrefs[hrefs.length - 1] === next) return [...hrefs];
  const combined = [...hrefs, next];
  return combined.length > OS_IN_APP_TRAIL_MAX
    ? combined.slice(-OS_IN_APP_TRAIL_MAX)
    : combined;
}

/** The screen under the current one, if this tab opened it. */
export function previousOsInAppHref(hrefs: readonly string[]): string | null {
  if (hrefs.length < 2) return null;
  return hrefs[hrefs.length - 2] ?? null;
}

const TRAIL_KEY = 'onsocial.os.in-app-trail';

/** Trail from the last screen this tab painted, if session storage still has it. */
export function loadOsInAppTrail(): string[] {
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(TRAIL_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    const normalized: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const clean = normalizeOsTrailHref(item);
      if (clean) normalized.push(clean);
    }
    return normalized.slice(-OS_IN_APP_TRAIL_MAX);
  } catch {
    return [];
  }
}

export function persistOsInAppTrail(hrefs: readonly string[]): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(hrefs));
  } catch {
    /* private mode */
  }
}

/**
 * A remount keeps the screens this tab already opened. The current href is
 * the top when it is already there, otherwise the next screen on that trail.
 * Landing on plain `/home` resets the trail to the daily root.
 */
export function restoreOsInAppTrail(
  saved: readonly string[],
  href: string
): string[] {
  const next = normalizeOsTrailHref(href);
  if (!next) return [...saved];
  if (next === APP_HOME_PATH) return [APP_HOME_PATH];
  if (saved.length === 0) return [next];
  if (saved[saved.length - 1] === next) return [...saved];
  const index = saved.lastIndexOf(next);
  if (index >= 0) return saved.slice(0, index + 1);
  return reduceOsInAppTrail(saved, next, 'push');
}
