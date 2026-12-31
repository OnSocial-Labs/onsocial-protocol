import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileAvatar } from './profile-avatar.js';
import {
  PROFILE_AVATAR_FACE_WIDTH,
  PROFILE_AVATAR_LIST_WIDTH,
  clearProfileAvatarCacheForTests,
  markProfileAvatarSrcLoaded,
  profileAvatarListSrcIsLoaded,
  profileAvatarPriorityForIndex,
  profileAvatarRequestUrl,
  profileAvatarSrcIsLoaded,
} from './profile-avatar-cache.js';

const CDN = 'https://cdn.testnet.onsocial.id';
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const ORIGINAL = `${CDN}/ipfs/${CID}`;

afterEach(() => {
  clearProfileAvatarCacheForTests();
});

describe('profile avatar cache', () => {
  it('locks list and face request URLs', () => {
    expect(PROFILE_AVATAR_LIST_WIDTH).toBe(128);
    expect(PROFILE_AVATAR_FACE_WIDTH).toBe(384);
    expect(profileAvatarRequestUrl(ORIGINAL, 'list')).toBe(
      `${CDN}/img/128/ipfs/${CID}`
    );
    expect(profileAvatarRequestUrl(ORIGINAL, 'face')).toBe(
      `${CDN}/img/384/ipfs/${CID}`
    );
  });

  it('treats a list paint as loaded for the same photo', () => {
    expect(profileAvatarSrcIsLoaded(ORIGINAL)).toBe(false);
    markProfileAvatarSrcLoaded(`${CDN}/img/128/avif/ipfs/${CID}`);
    expect(profileAvatarSrcIsLoaded(ORIGINAL)).toBe(true);
    expect(profileAvatarListSrcIsLoaded(ORIGINAL)).toBe(true);
    clearProfileAvatarCacheForTests();
    markProfileAvatarSrcLoaded(`${CDN}/img/384/ipfs/${CID}`);
    expect(profileAvatarSrcIsLoaded(ORIGINAL)).toBe(true);
    expect(profileAvatarListSrcIsLoaded(ORIGINAL)).toBe(false);
  });

  it('eagers the opening rows and leaves later rows lazy', () => {
    expect(profileAvatarPriorityForIndex(0)).toBe('eager');
    expect(profileAvatarPriorityForIndex(7)).toBe('eager');
    expect(profileAvatarPriorityForIndex(8)).toBe('lazy');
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
    expect(html).toContain(`src="${CDN}/img/128/ipfs/${CID}"`);
    expect(html).toContain('profile-avatar__shimmer');
    expect(html).toContain('loading="lazy"');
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
    expect(html).toContain(`src="${CDN}/img/384/ipfs/${CID}"`);
    expect(html).toContain('loading="eager"');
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
});
