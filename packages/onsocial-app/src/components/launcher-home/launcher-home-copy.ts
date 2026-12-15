/** Visible peek rows on Guilds / Hubs / DAOs launcher homes. */
export const LAUNCHER_PEEK_DISPLAY_LIMIT = 8;

export type LauncherMinePlace = 'guild' | 'hub' | 'dao';

export type LauncherPeekSeeAllDestination = 'home' | 'discover';

/** Logged-out mine rail — one short line. Search stays in the header. */
export function launcherMineEmptyLoggedOut(place: LauncherMinePlace): string {
  switch (place) {
    case 'guild':
      return 'Connect to see your guilds.';
    case 'hub':
      return 'Connect to see your hubs.';
    case 'dao':
      return 'Connect to see your DAOs.';
  }
}

/** Connected empty mine rail — search / create stay in the header. */
export function launcherMineEmptyNone(place: LauncherMinePlace): string {
  switch (place) {
    case 'guild':
      return 'No guilds yet. Search or start one.';
    case 'hub':
      return 'No hubs yet. Search or start one.';
    case 'dao':
      return 'No DAOs yet. Search or start one.';
  }
}

/** True when Latest peeks overflow the visible cap. */
export function launcherPeekHasOverflow(
  total: number,
  limit = LAUNCHER_PEEK_DISPLAY_LIMIT
): boolean {
  return total > limit;
}

/**
 * Navigate off a capped peek list — See all / See all in Home.
 * No counts: peek remainder is not the destination list length.
 */
export function launcherPeekSeeAllLabel(
  destination: LauncherPeekSeeAllDestination
): string {
  return destination === 'home' ? 'See all in Home' : 'See all';
}
