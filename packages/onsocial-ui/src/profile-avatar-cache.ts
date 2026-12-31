import { ipfsImgOriginalUrl, ipfsImgVariantUrl } from './ipfs-img-variants.js';

/** List, row, nav, and chip faces. Covers a 40px slot at 3x. */
export const PROFILE_AVATAR_LIST_WIDTH = 128 as const;

/** Profile face, person peek, and network center. Covers ~104px at 3x. */
export const PROFILE_AVATAR_FACE_WIDTH = 384 as const;

export type ProfileAvatarRung = 'list' | 'face';

export type ProfileAvatarPriority = 'eager' | 'lazy';

/** First rows of a list sit in the opening viewport. */
export const PROFILE_AVATAR_EAGER_ROWS = 8;

const loadedKeys = new Set<string>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Original plus both locked avatar rungs, so a list paint counts on the face. */
export function profileAvatarCacheKeys(
  src: string | null | undefined
): string[] {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return [];
  const original = ipfsImgOriginalUrl(trimmed) ?? trimmed;
  const list = ipfsImgVariantUrl(original, PROFILE_AVATAR_LIST_WIDTH);
  const face = ipfsImgVariantUrl(original, PROFILE_AVATAR_FACE_WIDTH);
  return [trimmed, original, list, face].filter(
    (key, index, all): key is string =>
      Boolean(key) && all.indexOf(key) === index
  );
}

function canonicalLoadedKeys(src: string): string[] {
  const original = ipfsImgOriginalUrl(src) ?? src;
  const widthMatch = /\/img\/(128|384)(?:\/(?:avif|webp))?\/ipfs\//.exec(src);
  const rung =
    widthMatch?.[1] === '384'
      ? ipfsImgVariantUrl(original, PROFILE_AVATAR_FACE_WIDTH)
      : widthMatch?.[1] === '128'
        ? ipfsImgVariantUrl(original, PROFILE_AVATAR_LIST_WIDTH)
        : null;
  return [src, original, rung].filter(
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
  for (const key of canonicalLoadedKeys(trimmed)) {
    if (loadedKeys.has(key)) continue;
    loadedKeys.add(key);
    changed = true;
  }
  if (changed) emit();
}

export function profileAvatarSrcIsLoaded(
  src: string | null | undefined
): boolean {
  return profileAvatarCacheKeys(src).some((key) => loadedKeys.has(key));
}

export function profileAvatarListSrcIsLoaded(
  src: string | null | undefined
): boolean {
  const list = profileAvatarRequestUrl(src, 'list');
  return Boolean(list && loadedKeys.has(list));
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

export function clearProfileAvatarCacheForTests(): void {
  loadedKeys.clear();
  emit();
}
