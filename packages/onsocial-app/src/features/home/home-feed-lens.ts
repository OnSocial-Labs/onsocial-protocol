import { APP_DISCOVER_PATH } from '@/lib/app-routes';

export type HomeFeedLens = 'pulse' | 'circle' | 'global' | 'saved';

export type HomeFeedLensEmptyAction = {
  label: string;
  href: string;
};

export const HOME_FEED_LENS_STORAGE_KEY = 'onsocial.home.feed-lens';
/** Lets the server seed Global for a signed-in browser that chose it. */
export const HOME_FEED_LENS_COOKIE = 'os-home-lens';

/** All supported lenses (including hidden ones). */
export const HOME_FEED_LENSES: readonly HomeFeedLens[] = [
  'pulse',
  'circle',
  'global',
  'saved',
] as const;

/** Flip to `true` to show the Circle chip beside Pulse on Home. */
export const HOME_FEED_CIRCLE_LENS_ENABLED = false;

/** Chip rail — Circle omitted while `HOME_FEED_CIRCLE_LENS_ENABLED` is false. */
export function homeFeedVisibleLenses(
  socialAvailable: boolean
): readonly HomeFeedLens[] {
  if (!socialAvailable) return ['global'];
  return HOME_FEED_CIRCLE_LENS_ENABLED
    ? ['pulse', 'circle', 'global', 'saved']
    : ['pulse', 'global', 'saved'];
}

export function homeFeedLensLabel(lens: HomeFeedLens): string {
  switch (lens) {
    case 'pulse':
      return 'Pulse';
    case 'circle':
      return 'Circle';
    case 'global':
      return 'Global';
    case 'saved':
      return 'Saved';
  }
}

export function homeFeedLensEmptyCopy(lens: HomeFeedLens): string {
  switch (lens) {
    case 'pulse':
      return 'Nothing in your pulse yet.';
    case 'circle':
      return 'No posts from your circle yet.';
    case 'global':
      return 'No posts yet.';
    case 'saved':
      return 'No saved posts yet.';
  }
}

export function homeFeedLensEmptySecondary(_lens: HomeFeedLens): string | null {
  return null;
}

export function homeFeedLensEmptyAction(
  lens: HomeFeedLens
): HomeFeedLensEmptyAction | null {
  switch (lens) {
    case 'pulse':
    case 'circle':
      return { label: 'Discover', href: APP_DISCOVER_PATH };
    default:
      return null;
  }
}

function normalizeStoredHomeFeedLens(
  value: string | null
): HomeFeedLens | null {
  if (value === 'standing') return 'pulse';
  if (value === 'pulse' || value === 'global' || value === 'saved') {
    return value;
  }
  if (value === 'circle') {
    return HOME_FEED_CIRCLE_LENS_ENABLED ? 'circle' : 'pulse';
  }
  return null;
}

/** Connected default Pulse; guests stay on Global. Saved requires wallet. */
export function resolveHomeFeedLens(
  requested: HomeFeedLens,
  isConnected: boolean
): HomeFeedLens {
  if (!isConnected) return 'global';
  if (requested === 'circle' && !HOME_FEED_CIRCLE_LENS_ENABLED) {
    return 'pulse';
  }
  return requested;
}

export function readStoredHomeFeedLens(isConnected: boolean): HomeFeedLens {
  if (!isConnected || typeof window === 'undefined') return 'global';
  try {
    const value = window.sessionStorage.getItem(HOME_FEED_LENS_STORAGE_KEY);
    const normalized = normalizeStoredHomeFeedLens(value);
    if (normalized) return normalized;
  } catch {
    /* private mode / denied */
  }
  return 'pulse';
}

/** Lens the server expects for this browser. */
export function homeFeedLensFromCookie(
  value: string | null | undefined,
  hasWalletHint: boolean
): HomeFeedLens {
  if (!hasWalletHint) return 'global';
  return normalizeStoredHomeFeedLens(value ?? null) ?? 'pulse';
}

export function syncHomeFeedLensCookie(lens: HomeFeedLens): void {
  if (typeof document === 'undefined') return;
  document.cookie =
    lens === 'pulse'
      ? `${HOME_FEED_LENS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
      : `${HOME_FEED_LENS_COOKIE}=${lens}; Path=/; SameSite=Lax`;
}

export function writeStoredHomeFeedLens(lens: HomeFeedLens): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(HOME_FEED_LENS_STORAGE_KEY, lens);
  } catch {
    /* private mode / denied */
  }
  syncHomeFeedLensCookie(lens);
}
