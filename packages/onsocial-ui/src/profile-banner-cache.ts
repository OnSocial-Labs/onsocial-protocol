import { createDecodedUrlCache } from './decoded-url-cache.js';
import { ipfsImgOriginalUrl, ipfsImgVariantUrl } from './ipfs-img-variants.js';

/** Blur wash and peek. Same small rung the blur preview already requests. */
export const PROFILE_BANNER_WASH_WIDTH = 128 as const;

/** Profile hero, cover, and avatar-as-banner. */
export const PROFILE_BANNER_HERO_WIDTH = 1080 as const;

export type ProfileBannerRung = 'wash' | 'hero';

/** A session of profile visits, smaller than the avatar list cache. */
export const PROFILE_BANNER_CACHE_MAX = 80;

const cache = createDecodedUrlCache(PROFILE_BANNER_CACHE_MAX);

function rungWidthFromUrl(src: string): 128 | 1080 | null {
  const widthMatch = /\/img\/(128|1080)(?:\/(?:avif|webp))?\/ipfs\//.exec(src);
  if (widthMatch?.[1] === '1080') return 1080;
  if (widthMatch?.[1] === '128') return 128;
  return null;
}

function exactLoadedKeys(src: string): string[] {
  const original = ipfsImgOriginalUrl(src) ?? src;
  const width = rungWidthFromUrl(src);
  const rung =
    width === 1080
      ? ipfsImgVariantUrl(original, PROFILE_BANNER_HERO_WIDTH)
      : width === 128
        ? ipfsImgVariantUrl(original, PROFILE_BANNER_WASH_WIDTH)
        : null;
  return [src, rung].filter(
    (key, index, all): key is string =>
      Boolean(key) && all.indexOf(key) === index
  );
}

export function markProfileBannerSrcLoaded(
  src: string | null | undefined
): void {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return;
  let changed = false;
  for (const key of exactLoadedKeys(trimmed)) {
    if (cache.remember(key)) changed = true;
  }
  if (changed) cache.emit();
}

export function profileBannerUrlIsLoaded(
  url: string | null | undefined
): boolean {
  const trimmed = url?.trim() ?? '';
  if (!trimmed) return false;
  return exactLoadedKeys(trimmed).some((key) => cache.has(key));
}

export function profileBannerRequestUrl(
  src: string | null | undefined,
  rung: ProfileBannerRung
): string | null {
  const trimmed = src?.trim() ?? '';
  if (!trimmed) return null;
  const width =
    rung === 'hero' ? PROFILE_BANNER_HERO_WIDTH : PROFILE_BANNER_WASH_WIDTH;
  return ipfsImgVariantUrl(trimmed, width) ?? trimmed;
}

export function profileBannerRequestIsLoaded(
  src: string | null | undefined,
  rung: ProfileBannerRung
): boolean {
  return profileBannerUrlIsLoaded(profileBannerRequestUrl(src, rung));
}

export function subscribeProfileBannerCache(listener: () => void): () => void {
  return cache.subscribe(listener);
}

export function profileBannerCacheServerSnapshot(): boolean {
  return false;
}

function decodeImageUrl(url: string): Promise<void> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  if (typeof image.decode === 'function') return image.decode();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('banner decode failed'));
  });
}

/** Decode the hero rung, preferring the avif the picture asks for. */
export async function decodeProfileBannerUrl(url: string): Promise<string> {
  const original = ipfsImgOriginalUrl(url);
  const widthMatch = /\/img\/(128|1080)(?:\/(?:avif|webp))?\/ipfs\//.exec(url);
  const width =
    widthMatch?.[1] === '1080' ? 1080 : widthMatch?.[1] === '128' ? 128 : null;
  const candidates = [
    original && width
      ? ipfsImgVariantUrl(original, width, undefined, 'avif')
      : null,
    original && width
      ? ipfsImgVariantUrl(original, width, undefined, 'webp')
      : null,
    url,
  ].filter(
    (candidate, index, all): candidate is string =>
      Boolean(candidate) && all.indexOf(candidate) === index
  );
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      await decodeImageUrl(candidate);
      markProfileBannerSrcLoaded(candidate);
      markProfileBannerSrcLoaded(url);
      return candidate;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('banner decode failed');
}

export function profileBannerCacheSizeForTests(): number {
  return cache.size();
}

export function clearProfileBannerCacheForTests(): void {
  cache.clear();
}
