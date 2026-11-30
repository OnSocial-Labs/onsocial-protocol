import { accountIdsEqual } from '@/lib/account-match';
import {
  APP_COLLECTIBLES_PATH,
  APP_COLLECTIBLES_PLAY_PATH,
  parseInAppDropLayerHref,
} from '@/lib/app-routes';
import {
  normalizeOsLeaveHref,
  portfolioAccountFromHref,
} from '@/lib/os-face-leave';
import { parseInAppPostLayerHref } from '@/lib/post-routes';
import { portfolioPath } from '@/lib/overlay-routes';

/** Collectibles drawer on this face. Cold-open vault leave lands here. */
export function portfolioCollectionDrawerPath(accountId: string): string {
  return `${portfolioPath(accountId)}?tab=collection`;
}

/** True when href is this vault (query ignored). */
export function isPortfolioVaultHref(
  vaultAccountId: string | null | undefined,
  href: string | null | undefined
): boolean {
  const account = vaultAccountId?.trim() || '';
  const normalized = normalizeOsLeaveHref(href);
  if (!account || !normalized) return false;
  const path = normalized.split('?')[0] ?? normalized;
  if (!/^\/@[^/]+\/collectibles\/?$/.test(path)) return false;
  const fromHref = portfolioAccountFromHref(normalized);
  return Boolean(fromHref && accountIdsEqual(fromHref, account));
}

/**
 * OS `/collectibles` entry — Launch replaces it to `/@you/collectibles`.
 * Leaving to it bounces straight back into the vault. Not play.
 */
export function isOsCollectiblesEntryHref(
  href: string | null | undefined
): boolean {
  const normalized = normalizeOsLeaveHref(href);
  if (!normalized) return false;
  const path = normalized.split('?')[0] ?? normalized;
  if (path === APP_COLLECTIBLES_PLAY_PATH) return false;
  if (path.startsWith(`${APP_COLLECTIBLES_PLAY_PATH}/`)) return false;
  return (
    path === APP_COLLECTIBLES_PATH || path === `${APP_COLLECTIBLES_PATH}/`
  );
}

/**
 * Place overlays sit on the trail while a drop/post is open over the vault.
 * Dock Back must skip them to reach the screen that opened the vault.
 */
function isPlaceOverlayHref(href: string): boolean {
  return (
    parseInAppDropLayerHref(href) != null ||
    parseInAppPostLayerHref(href) != null
  );
}

/**
 * Vault dock Back target from this tab’s in-app trail.
 * Walks under the vault, skipping the vault itself, OS `/collectibles`, and
 * place overlays. Cold open / launcher-only trail → fallback (drawer or Home).
 * Another face that opened the vault stays the leave.
 */
export function portfolioVaultLeaveHref(
  vaultAccountId: string | null | undefined,
  trail: readonly string[],
  fallbackHref: string
): string {
  const fallback = fallbackHref.trim();
  for (let i = trail.length - 1; i >= 0; i -= 1) {
    const href = normalizeOsLeaveHref(trail[i]);
    if (!href) continue;
    if (isPortfolioVaultHref(vaultAccountId, href)) continue;
    if (isOsCollectiblesEntryHref(href)) continue;
    if (isPlaceOverlayHref(href)) continue;
    return href;
  }
  return fallback;
}
