import { afterEach, describe, expect, it } from 'vitest';
import {
  PROFILE_BANNER_CACHE_MAX,
  PROFILE_BANNER_HERO_WIDTH,
  PROFILE_BANNER_WASH_WIDTH,
  clearProfileBannerCacheForTests,
  markProfileBannerSrcLoaded,
  profileBannerCacheSizeForTests,
  profileBannerRequestIsLoaded,
  profileBannerRequestUrl,
  profileBannerUrlIsLoaded,
} from './profile-banner-cache.js';

const CDN = 'https://cdn.testnet.onsocial.id';
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
const ORIGINAL = `${CDN}/ipfs/${CID}`;
const WASH = `${CDN}/img/128/ipfs/${CID}`;
const HERO = `${CDN}/img/1080/ipfs/${CID}`;

afterEach(() => {
  clearProfileBannerCacheForTests();
});

describe('profile banner cache', () => {
  it('locks wash and hero request URLs', () => {
    expect(PROFILE_BANNER_WASH_WIDTH).toBe(128);
    expect(PROFILE_BANNER_HERO_WIDTH).toBe(1080);
    expect(profileBannerRequestUrl(ORIGINAL, 'wash')).toBe(WASH);
    expect(profileBannerRequestUrl(ORIGINAL, 'hero')).toBe(HERO);
  });

  it('treats a banner as cached only when that exact rung URL loaded', () => {
    expect(profileBannerUrlIsLoaded(HERO)).toBe(false);
    markProfileBannerSrcLoaded(`${CDN}/img/1080/avif/ipfs/${CID}`);
    expect(profileBannerUrlIsLoaded(HERO)).toBe(true);
    expect(profileBannerRequestIsLoaded(ORIGINAL, 'hero')).toBe(true);
    expect(profileBannerRequestIsLoaded(ORIGINAL, 'wash')).toBe(false);
  });

  it('drops the oldest URL once the cache is full', () => {
    for (let i = 0; i < PROFILE_BANNER_CACHE_MAX; i += 1) {
      markProfileBannerSrcLoaded(`https://example.test/banner/${i}`);
    }
    expect(profileBannerCacheSizeForTests()).toBe(PROFILE_BANNER_CACHE_MAX);
    markProfileBannerSrcLoaded('https://example.test/banner/overflow');
    expect(profileBannerCacheSizeForTests()).toBe(PROFILE_BANNER_CACHE_MAX);
    expect(profileBannerUrlIsLoaded('https://example.test/banner/0')).toBe(
      false
    );
    expect(
      profileBannerUrlIsLoaded('https://example.test/banner/overflow')
    ).toBe(true);
  });
});
