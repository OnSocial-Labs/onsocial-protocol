import { ipfsImgOriginalUrl, ipfsImgVariantUrl } from './ipfs-img-variants.js';

/** List, row, nav, and chip faces. Covers a 40px slot at 3x. */
export const PROFILE_AVATAR_LIST_WIDTH = 128 as const;

/** Profile face, person peek, and network center. Covers ~104px at 3x. */
export const PROFILE_AVATAR_FACE_WIDTH = 384 as const;

export type ProfileAvatarRung = 'list' | 'face';

export type ProfileAvatarPriority = 'eager' | 'lazy';

/** First rows of a list sit in the opening viewport. */
export const PROFILE_AVATAR_EAGER_ROWS = 8;

/**
 * `@onsocial/ui` cannot import the app's `createAppCache`. Same shape:
 * named cap, oldest unused URL leaves first.
 */
export const PROFILE_AVATAR_CACHE_MAX = 400;

const loadedUrls = new Map<string, true>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function rememberLoadedUrl(key: string): boolean {
  const known = loadedUrls.has(key);
  if (known) loadedUrls.delete(key);
  loadedUrls.set(key, true);
  if (loadedUrls.size <= PROFILE_AVATAR_CACHE_MAX) return !known;
  const oldest = loadedUrls.keys().next().value;
  if (oldest !== undefined) loadedUrls.delete(oldest);
  return !known;
}

function rungWidthFromUrl(src: string): 128 | 384 | null {
  const widthMatch = /\/img\/(128|384)(?:\/(?:avif|webp))?\/ipfs\//.exec(src);
  if (widthMatch?.[1] === '384') return 384;
  if (widthMatch?.[1] === '128') return 128;
  return null;
}

/** Exact painted URL plus the canonical rung of that same width. */
function exactLoadedKeys(src: string): string[] {
  const original = ipfsImgOriginalUrl(src) ?? src;
  const width = rungWidthFromUrl(src);
  const rung =
    width === 384
      ? ipfsImgVariantUrl(original, PROFILE_AVATAR_FACE_WIDTH)
      : width === 128
        ? ipfsImgVariantUrl(original, PROFILE_AVATAR_LIST_WIDTH)
        : null;
  return [src, rung].filter(
    (key, index, all): key is string =>
      Boolean(key) && all.indexOf(key) === index
  );
}

export function markProfileAvatarSrcLoaded(
  src: string | null | undefined
): void {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return;
  let changed = false;
  for (const key of exactLoadedKeys(trimmed)) {
    if (rememberLoadedUrl(key)) changed = true;
  }
  if (changed) emit();
}

/** True only when this exact URL, or its same-width rung, has loaded. */
export function profileAvatarUrlIsLoaded(
  url: string | null | undefined
): boolean {
  const trimmed = url?.trim() ?? '';
  if (!trimmed) return false;
  return exactLoadedKeys(trimmed).some((key) => loadedUrls.has(key));
}

export function profileAvatarRequestIsLoaded(
  src: string | null | undefined,
  rung: ProfileAvatarRung
): boolean {
  return profileAvatarUrlIsLoaded(profileAvatarRequestUrl(src, rung));
}

export function profileAvatarSrcIsLoaded(
  src: string | null | undefined
): boolean {
  return profileAvatarUrlIsLoaded(src);
}

export function profileAvatarListSrcIsLoaded(
  src: string | null | undefined
): boolean {
  return profileAvatarRequestIsLoaded(src, 'list');
}

export function subscribeProfileAvatarCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Server and the hydrating client both start empty so the HTML matches. */
export function profileAvatarCacheServerSnapshot(): boolean {
  return false;
}

export function profileAvatarRequestUrl(
  src: string | null | undefined,
  rung: ProfileAvatarRung
): string | null {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return null;
  const width =
    rung === 'face' ? PROFILE_AVATAR_FACE_WIDTH : PROFILE_AVATAR_LIST_WIDTH;
  return ipfsImgVariantUrl(trimmed, width) ?? trimmed;
}

export function profileAvatarPriorityForIndex(
  index: number
): ProfileAvatarPriority {
  return index < PROFILE_AVATAR_EAGER_ROWS ? 'eager' : 'lazy';
}

/** Center and the first ring sit in the opening map. Farther rings stay lazy. */
export function profileAvatarPriorityForOrbitRing(
  ring: 'center' | 'inner' | 'mid' | 'outer'
): ProfileAvatarPriority {
  return ring === 'mid' || ring === 'outer' ? 'lazy' : 'eager';
}

export function profileAvatarCacheSizeForTests(): number {
  return loadedUrls.size;
}

export function clearProfileAvatarCacheForTests(): void {
  loadedUrls.clear();
  emit();
}
