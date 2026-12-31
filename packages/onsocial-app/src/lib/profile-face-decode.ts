import {
  decodeProfileAvatarUrl,
  ipfsImgVariantUrl,
  profileAvatarRequestUrl,
} from '@onsocial/ui';
import type { ResolvedPageHero } from '@/lib/page-data';

const HERO_PHONE_WIDTH = 1080;

function decodeImageUrl(url: string): Promise<void> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  if (typeof image.decode === 'function') return image.decode();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('hero decode failed'));
  });
}

/** Exact URL the hero band will paint, including a video poster. */
export function profileHeroDecodeUrl(
  hero: ResolvedPageHero | null | undefined
): string | null {
  if (!hero) return null;
  if (hero.kind === 'video') {
    const poster = hero.poster?.trim() || '';
    if (!poster) return null;
    return ipfsImgVariantUrl(poster, HERO_PHONE_WIDTH) ?? poster;
  }
  const url = hero.url.trim();
  if (!url) return null;
  return ipfsImgVariantUrl(url, HERO_PHONE_WIDTH) ?? url;
}

export async function decodeProfileHero(
  hero: ResolvedPageHero | null | undefined
): Promise<void> {
  const url = profileHeroDecodeUrl(hero);
  if (!url) return;
  await decodeImageUrl(url);
}

export async function decodeProfileFaceAvatar(
  avatarUrl: string | null | undefined
): Promise<void> {
  const src = avatarUrl?.trim() ?? '';
  if (!src) return;
  const face = profileAvatarRequestUrl(src, 'face') ?? src;
  await decodeProfileAvatarUrl(face);
}

export function profileFaceMediaDecoded(frame: ParentNode): boolean {
  const avatar = frame.querySelector('.portfolio-avatar');
  if (avatar) {
    const img = avatar.querySelector('img');
    const fallback = avatar.querySelector(
      '.profile-avatar__fallback, .portfolio-avatar-fallback'
    );
    const loaded =
      avatar.classList.contains('is-loaded') ||
      avatar.classList.contains('is-cached') ||
      Boolean(fallback) ||
      Boolean(img && 'complete' in img && img.complete);
    if (img && !loaded) return false;
  }
  const hero = frame.querySelector<HTMLImageElement | HTMLVideoElement>(
    '.portfolio-profile-banner, .portfolio-avatar-cover, .portfolio-hero-video'
  );
  if (!hero) return true;
  if ('readyState' in hero && typeof hero.readyState === 'number') {
    if (hero.poster) {
      return hero.readyState >= 1 || Boolean(hero.poster);
    }
    return hero.readyState >= 2;
  }
  return Boolean((hero as HTMLImageElement).complete);
}

export function profileFaceLayoutSignature(frame: Element): string {
  return [
    frame.getAttribute('data-avatar-mode') ?? '',
    frame.getAttribute('data-avatar-cover') ?? '',
    frame.getAttribute('data-has-banner') ?? '',
    frame.getAttribute('data-mood-only') ?? '',
    frame.getAttribute('data-hero-layout') ?? '',
    frame.getAttribute('data-mood') ?? '',
  ].join('|');
}

export function profileFaceLayoutsMatch(
  cover: Element | null,
  server: Element | null
): boolean {
  if (!cover || !server) return false;
  if (server.getAttribute('data-hero-layout') === 'unknown') return false;
  // A thin cover has not learned layout yet. The decoded server face is the
  // complete screen; holding for a match that cannot happen leaves two faces.
  if (cover.getAttribute('data-hero-layout') === 'unknown') return true;
  return profileFaceLayoutSignature(cover) === profileFaceLayoutSignature(server);
}
