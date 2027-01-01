import { APP_HOME_PATH } from '@/lib/app-routes';
import { portfolioPath } from '@/lib/overlay-routes';

/**
 * Canonical cold-open parent for daily indexes (Guilds, Hubs, DAOs, Drops, …).
 * Never the gate (`/`).
 * Inventory of current parents: `os-leave-map.ts`.
 */
export const OS_INDEX_LEAVE_HREF = APP_HOME_PATH;

/**
 * OS leave — unified dock Back model:
 * In this tab, dock Back pops one screen via `router.back()` (`useOsDockBack`).
 * On a cold deep-link (empty trail), it navigates to `fallbackHref`.
 * Stack panes (e.g. Messages thread, Discover tab history) pass custom `onBack`.
 */
export function resolveOsLeave({
  onBack,
  fallbackHref,
}: {
  onBack?: () => void;
  fallbackHref: string;
}): { kind: 'callback' } | { kind: 'parent'; href: string } {
  if (onBack) return { kind: 'callback' };
  return { kind: 'parent', href: fallbackHref };
}

/** Standing / Endorsements / Reputation / About — cold-open parent is the face. */
export function portfolioFaceOverlayLeaveHref(accountId: string): string {
  return portfolioPath(accountId);
}
