import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileAvatar } from './profile-avatar.js';
import {
  PROFILE_AVATAR_CACHE_MAX,
  PROFILE_AVATAR_FACE_WIDTH,
  PROFILE_AVATAR_LIST_WIDTH,
  clearProfileAvatarCacheForTests,
  markProfileAvatarSrcLoaded,
  profileAvatarCacheSizeForTests,
  profileAvatarListSrcIsLoaded,
  profileAvatarPriorityForIndex,
  profileAvatarPriorityForOrbitRing,
  profileAvatarRequestIsLoaded,
  profileAvatarRequestUrl,
  profileAvatarSrcIsLoaded,
  profileAvatarUrlIsLoaded,
} from './profile-avatar-cache.js';

const CDN = 'https://cdn.testnet.onsocial.id';
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const ORIGINAL = `${CDN}/ipfs/${CID}`;
const LIST = `${CDN}/img/128/ipfs/${CID}`;
const FACE = `${CDN}/img/384/ipfs/${CID}`;

afterEach(() => {
  clearProfileAvatarCacheForTests();
});

describe('profile avatar cache', () => {
  it('locks list and face request URLs', () => {
    expect(PROFILE_AVATAR_LIST_WIDTH).toBe(128);
    expect(PROFILE_AVATAR_FACE_WIDTH).toBe(384);
    expect(profileAvatarRequestUrl(ORIGINAL, 'list')).toBe(LIST);
    expect(profileAvatarRequestUrl(ORIGINAL, 'face')).toBe(FACE);
  });

  it('treats a seat as cached only when that exact rung URL loaded', () => {
    expect(profileAvatarUrlIsLoaded(LIST)).toBe(false);
    markProfileAvatarSrcLoaded(`${CDN}/img/128/avif/ipfs/${CID}`);
    expect(profileAvatarUrlIsLoaded(LIST)).toBe(true);
    expect(profileAvatarRequestIsLoaded(ORIGINAL, 'list')).toBe(true);
    expect(profileAvatarRequestIsLoaded(ORIGINAL, 'face')).toBe(false);
    expect(profileAvatarListSrcIsLoaded(ORIGINAL)).toBe(true);
    expect(profileAvatarSrcIsLoaded(ORIGINAL)).toBe(false);

    clearProfileAvatarCacheForTests();
    markProfileAvatarSrcLoaded(`${CDN}/img/384/ipfs/${CID}`);
    expect(profileAvatarUrlIsLoaded(FACE)).toBe(true);
    expect(profileAvatarRequestIsLoaded(ORIGINAL, 'face')).toBe(true);
    expect(profileAvatarRequestIsLoaded(ORIGINAL, 'list')).toBe(false);
    expect(profileAvatarListSrcIsLoaded(ORIGINAL)).toBe(false);
    expect(profileAvatarSrcIsLoaded(FACE)).toBe(true);
    expect(profileAvatarSrcIsLoaded(LIST)).toBe(false);
  });

  it('eagers the opening rows and leaves later rows lazy', () => {
    expect(profileAvatarPriorityForIndex(0)).toBe('eager');
    expect(profileAvatarPriorityForIndex(7)).toBe('eager');
    expect(profileAvatarPriorityForIndex(8)).toBe('lazy');
  });

  it('eagers the orbit center and first ring only', () => {
    expect(profileAvatarPriorityForOrbitRing('center')).toBe('eager');
    expect(profileAvatarPriorityForOrbitRing('inner')).toBe('eager');
    expect(profileAvatarPriorityForOrbitRing('mid')).toBe('lazy');
    expect(profileAvatarPriorityForOrbitRing('outer')).toBe('lazy');
  });

  it('drops the oldest URL once the cache is full', () => {
    for (let i = 0; i < PROFILE_AVATAR_CACHE_MAX; i += 1) {
      markProfileAvatarSrcLoaded(`https://example.test/avatar/${i}`);
    }
    expect(profileAvatarCacheSizeForTests()).toBe(PROFILE_AVATAR_CACHE_MAX);
    expect(profileAvatarUrlIsLoaded('https://example.test/avatar/0')).toBe(
      true
    );
    markProfileAvatarSrcLoaded('https://example.test/avatar/overflow');
    expect(profileAvatarCacheSizeForTests()).toBe(PROFILE_AVATAR_CACHE_MAX);
    expect(profileAvatarUrlIsLoaded('https://example.test/avatar/0')).toBe(
      false
    );
    expect(
      profileAvatarUrlIsLoaded('https://example.test/avatar/overflow')
    ).toBe(true);
  });
});

describe('ProfileAvatar markup', () => {
  it('requests the list rung, shimmers, and stays lazy by default', () => {
    const html = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        src: ORIGINAL,
        fallbackInitial: 'Ada',
      })
    );
    expect(html).toContain(`src="${LIST}"`);
    expect(html).toContain('profile-avatar__shimmer');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('fetchPriority="low"');
    expect(html).toContain('data-avatar-rung="list"');
    expect(html).not.toContain('/img/384/');
    expect(html).not.toContain('ipfs-blur-preview');
  });

  it('requests the face rung and eager priority when asked', () => {
    const html = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        src: ORIGINAL,
        fallbackInitial: 'Ada',
        size: 'face',
        rung: 'face',
        priority: 'eager',
      })
    );
    expect(html).toContain(`src="${FACE}"`);
    expect(html).toContain('loading="eager"');
    expect(html).toContain('fetchPriority="high"');
    expect(html).toContain('data-avatar-rung="face"');
    expect(html).toContain('profile-avatar--face');
  });

  it('falls back to one initial when there is no image', () => {
    const html = renderToStaticMarkup(
      createElement(ProfileAvatar, { fallbackInitial: 'Ada' })
    );
    expect(html).toContain('profile-avatar__initial');
    expect(html).toContain('>A<');
    expect(html).not.toContain('profile-avatar__img');
  });

  it('lets a host seat own the frame and fallback mark', () => {
    const html = renderToStaticMarkup(
      createElement(ProfileAvatar, {
        fallbackInitial: 'Green Ghost',
        fallbackText: 'GG',
        seat: 'host',
      })
    );
    expect(html).toContain('profile-avatar--seat-host');
    expect(html).toContain('>GG<');
  });
});
