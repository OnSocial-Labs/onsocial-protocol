/**
 * Screens opened in this tab, oldest first.
 * Dock Back pops one. A later screen must not erase the place under it.
 */
export function reduceOsInAppTrail(
  hrefs: readonly string[],
  href: string,
  popping: boolean
): string[] {
  const next = href.trim();
  if (!next) return [...hrefs];
  if (popping) {
    const index = hrefs.lastIndexOf(next);
    return index >= 0 ? hrefs.slice(0, index + 1) : [next];
  }
  if (hrefs[hrefs.length - 1] === next) return [...hrefs];
  return [...hrefs, next];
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
    return Array.isArray(parsed)
      ? parsed.filter((href): href is string => typeof href === 'string')
      : [];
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
 */
export function restoreOsInAppTrail(
  saved: readonly string[],
  href: string
): string[] {
  const next = href.trim();
  if (!next) return [...saved];
  if (saved.length === 0) return [next];
  if (saved[saved.length - 1] === next) return [...saved];
  const index = saved.lastIndexOf(next);
  if (index >= 0) return saved.slice(0, index + 1);
  return reduceOsInAppTrail(saved, next, false);
}
