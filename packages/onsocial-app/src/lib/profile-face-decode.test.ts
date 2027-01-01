import { describe, expect, it } from 'vitest';
import {
  profileFaceLayoutsMatch,
  profileFaceMediaDecoded,
  profileHeroDecodeUrl,
} from '@/lib/profile-face-decode';

describe('profile face decode gate', () => {
  it('decodes the same hero URL the layout paints, including a video poster', () => {
    expect(
      profileHeroDecodeUrl({
        kind: 'image',
        url: 'https://cdn.test/banner.png',
      })
    ).toBe('https://cdn.test/banner.png');
    expect(
      profileHeroDecodeUrl({
        kind: 'video',
        url: 'https://cdn.test/banner.mp4',
        poster: 'https://cdn.test/poster.png',
      })
    ).toBe('https://cdn.test/poster.png');
  });

  it('does not treat a blank hero or avatar as decoded', () => {
    const frame = {
      querySelector(selector: string) {
        if (selector === '.portfolio-avatar') {
          return {
            classList: { contains: () => false },
            querySelector: (inner: string) => (inner === 'img' ? {} : null),
          };
        }
        if (selector.includes('portfolio-profile-banner')) {
          return { complete: false, naturalWidth: 0 };
        }
        return null;
      },
    } as unknown as ParentNode;
    expect(profileFaceMediaDecoded(frame)).toBe(false);
  });

  it('lets a known server face replace an unknown-layout cover immediately', () => {
    const cover = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout' ? 'unknown' : null,
    } as unknown as Element;
    const server = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout' ? 'known' : 'standard',
    } as unknown as Element;
    expect(profileFaceLayoutsMatch(cover, server)).toBe(true);

    const unknownServer = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout' ? 'unknown' : null,
    } as unknown as Element;
    expect(profileFaceLayoutsMatch(cover, unknownServer)).toBe(false);
  });

  it('refuses a layout swap when a known cover does not match the server', () => {
    const cover = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout'
          ? 'known'
          : name === 'data-avatar-mode'
            ? 'standard'
            : null,
    } as unknown as Element;
    const server = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout'
          ? 'known'
          : name === 'data-avatar-mode'
            ? 'cover'
            : null,
    } as unknown as Element;
    expect(profileFaceLayoutsMatch(cover, server)).toBe(false);
  });
});
