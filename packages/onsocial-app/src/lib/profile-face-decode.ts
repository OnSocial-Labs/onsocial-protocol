import {
  decodeProfileAvatarUrl,
  decodeProfileBannerUrl,
  markProfileBannerSrcLoaded,
  profileAvatarRequestUrl,
  profileBannerRequestUrl,
} from '@onsocial/ui';
import type { ResolvedPageHero } from '@/lib/page-data';

/** Exact URL the hero band will paint, including a video poster. */
export function profileHeroDecodeUrl(
  hero: ResolvedPageHero | null | undefined
): string | null {
  if (!hero) return null;
  if (hero.kind === 'video') {
    const poster = hero.poster?.trim() || '';
    if (!poster) return null;
    return profileBannerRequestUrl(poster, 'hero') ?? poster;
  }
  const url = hero.url.trim();
  if (!url) return null;
  return profileBannerRequestUrl(url, 'hero') ?? url;
}

export async function decodeProfileHero(
  hero: ResolvedPageHero | null | undefined
): Promise<void> {
  const url = profileHeroDecodeUrl(hero);
  if (!url) return;
  await decodeProfileBannerUrl(url);
  markProfileBannerSrcLoaded(url);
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
  // Hold the reserved cover until it has learned the same layout as the
  // decoded server face. Swapping from unknown to a banner jumps the name.
  if (cover.getAttribute('data-hero-layout') === 'unknown') return false;
  return (
    profileFaceLayoutSignature(cover) === profileFaceLayoutSignature(server)
  );
}
