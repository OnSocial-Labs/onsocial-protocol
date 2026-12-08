import {
  APP_HOME_PATH,
  isAppRoutePath,
  parseInAppDropLayerHref,
} from '@/lib/app-routes';
import { parseInAppPostLayerHref } from '@/lib/post-routes';

/** Path + query only — ignore hash. Relative hrefs resolve against a dummy origin. */
export function appHrefPathAndQuery(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed, 'http://local.invalid');
    return `${url.pathname}${url.search}`;
  } catch {
    return trimmed.split('#')[0] ?? trimmed;
  }
}

export function sameAppHref(a: string, b: string): boolean {
  return appHrefPathAndQuery(a) === appHrefPathAndQuery(b);
}

/**
 * Chrome / catalog underlays opened from a place sheet (Market, Hub, Drops…).
 * Not drop or post place URLs — those stay on the place stack.
 */
export function isPlaceShellLeavePath(pathname: string): boolean {
  const path = (pathname.split(/[?#]/)[0] ?? pathname).trim();
  if (!path.startsWith('/')) return false;
  // Feed underlay — not a catalog shell you dismiss a place sheet onto.
  if (path === APP_HOME_PATH || path.startsWith(`${APP_HOME_PATH}/`)) {
    return false;
  }
  if (parseInAppDropLayerHref(path)) return false;
  if (parseInAppPostLayerHref(path)) return false;
  return isAppRoutePath(path);
}
