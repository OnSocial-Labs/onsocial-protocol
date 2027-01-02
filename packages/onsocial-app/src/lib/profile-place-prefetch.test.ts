import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  publicProfileFaceLayoutKnown,
  seedPublicProfileFace,
} from '@/lib/public-profile-face-seed';

const { fetchAuthorArticleWindowMock } = vi.hoisted(() => ({
  fetchAuthorArticleWindowMock: vi.fn(),
}));

vi.mock('@/lib/load-portfolio-writing', () => ({
  fetchAuthorArticleWindow: fetchAuthorArticleWindowMock,
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({}),
}));

vi.mock('@/lib/profile-face-decode', () => ({
  decodeProfileFaceAvatar: async () => undefined,
  decodeProfileHero: async () => undefined,
}));

import {
  clearProfileArticlePresenceCheckedForTests,
  prefetchProfilePlace,
  prefetchProfilePlacePins,
  resetProfilePlacePrefetchForTests,
} from '@/lib/profile-place-prefetch';

describe('profile-place-prefetch articlePresence cooldown', () => {
  afterEach(() => {
    clearPublicProfileFaceCacheForTests();
    clearProfileArticlePresenceCheckedForTests();
    resetProfilePlacePrefetchForTests();
    fetchAuthorArticleWindowMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('does not repeat fetchAuthorArticleWindow within 60s when hasMore leaves articlePresence null', async () => {
    seedPublicProfileFace({
      accountId: 'prolific.near',
      displayName: 'Prolific',
      moodId: 'protocol',
      avatarMode: 'standard',
      heroSource: 'none',
      pinsKnown: true,
      offers: [],
      offersKnown: true,
      photoCount: 0,
      articlePresence: null,
    });
    fetchAuthorArticleWindowMock.mockResolvedValue({
      articles: [],
      hasMore: true,
    });

    await prefetchProfilePlace('prolific.near');
    await prefetchProfilePlace('prolific.near');

    expect(fetchAuthorArticleWindowMock).toHaveBeenCalledTimes(1);
  });

  it('seeds mood, layout hints, and link metadata from page/main without skipping shell fill', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes('key=page%2Fmain')) {
          return new Response(
            JSON.stringify({
              value: JSON.stringify({
                mood: { id: 'moss' },
                face: { avatarMode: 'standard', heroSource: 'banner' },
                linkNotes: { 'https://x.com/alice': 'Notes' },
                linkLines: { 'https://x.com/alice': 'Daily updates' },
              }),
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/profile/shell')) {
          return new Response(
            JSON.stringify({
              displayName: 'Alice',
              bannerMedia: {
                kind: 'image',
                url: 'https://cdn.test/banner.png',
              },
              about: 'Builder',
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ offers: [] }), { status: 200 });
      })
    );
    fetchAuthorArticleWindowMock.mockResolvedValue({
      articles: [],
      hasMore: false,
    });

    await prefetchProfilePlacePins('alice.near');
    const afterPins = peekPublicProfileFace('alice.near')!;
    expect(afterPins).toMatchObject({
      moodId: 'moss',
      avatarMode: 'standard',
      heroSource: 'banner',
      linkNotes: { 'https://x.com/alice': 'Notes' },
      linkLines: { 'https://x.com/alice': 'Daily updates' },
      pinsKnown: true,
    });
    // Banner layout stays reserved until shell supplies bannerMedia (no false mood-only jump).
    expect(publicProfileFaceLayoutKnown(afterPins)).toBe(false);

    // Full prefetch still fetches shell and skips the duplicate page/main read while fresh.
    await prefetchProfilePlace('alice.near');
    expect(
      requestedUrls.filter((url) => url.includes('key=page%2Fmain'))
    ).toHaveLength(1);
    expect(
      requestedUrls.filter((url) => url.includes('/api/profile/shell'))
    ).toHaveLength(1);
    const afterShell = peekPublicProfileFace('alice.near')!;
    expect(afterShell.moodId).toBe('moss');
    expect(afterShell.bannerMedia?.url).toBe('https://cdn.test/banner.png');
    expect(publicProfileFaceLayoutKnown(afterShell)).toBe(true);
  });

  it('marks layoutKnown immediately for heroSource=none and ignores 5xx page/main failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('broken.near')) {
          return new Response('err', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            value: JSON.stringify({
              mood: { id: 'ember' },
              face: { avatarMode: 'standard', heroSource: 'none' },
            }),
          }),
          { status: 200 }
        );
      })
    );

    await prefetchProfilePlacePins('moodonly.near');
    const moodOnly = peekPublicProfileFace('moodonly.near')!;
    expect(moodOnly.moodId).toBe('ember');
    expect(publicProfileFaceLayoutKnown(moodOnly)).toBe(true);

    await prefetchProfilePlacePins('broken.near');
    expect(peekPublicProfileFace('broken.near')).toBeUndefined();
  });

  it('consumes pageConfig, offers, and articlePresence from /api/profile/shell?face=1 in one round trip', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes('/api/profile/shell')) {
          return new Response(
            JSON.stringify({
              displayName: 'Berry',
              avatarUrl: 'https://cdn.test/berry-avatar.png',
              avatarMedia: {
                kind: 'image',
                url: 'https://cdn.test/berry-avatar.png',
              },
              bannerMedia: null,
              about: 'Artist',
              pageConfig: {
                mood: { id: 'broadsheet' },
                face: { avatarMode: 'cover', heroSource: 'avatar' },
              },
              offers: [],
              offersKnown: true,
              articlePresence: false,
              signals: {
                standingCount: 5,
                standingWithCount: 3,
                mutualStandingCount: 2,
                endorsementsReceivedCount: 1,
                endorsementsGivenCount: 0,
                postCount: 12,
                reputation: null,
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    await prefetchProfilePlace('berry.near');

    expect(
      requestedUrls.filter((url) => url.includes('/api/profile/shell'))
    ).toHaveLength(1);
    expect(
      requestedUrls.filter((url) => url.includes('key=page%2Fmain'))
    ).toHaveLength(0);
    expect(
      requestedUrls.filter((url) => url.includes('/api/offers'))
    ).toHaveLength(0);
    expect(fetchAuthorArticleWindowMock).not.toHaveBeenCalled();

    const seed = peekPublicProfileFace('berry.near')!;
    expect(seed).toMatchObject({
      moodId: 'broadsheet',
      avatarMode: 'cover',
      heroSource: 'avatar',
      offersKnown: true,
      articlePresence: false,
      standingCount: 5,
      postCount: 12,
    });
    expect(publicProfileFaceLayoutKnown(seed)).toBe(true);
  });

  it('does not treat a shell response without pageConfig as a finished default layout', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes('/api/profile/shell')) {
          return new Response(
            JSON.stringify({
              displayName: 'Alice',
              avatarUrl: null,
              offers: [],
              offersKnown: true,
            }),
            { status: 200 }
          );
        }
        if (url.includes('key=page%2Fmain')) {
          return new Response(
            JSON.stringify({
              value: JSON.stringify({
                mood: { id: 'moss' },
                face: { avatarMode: 'cover', heroSource: 'banner' },
              }),
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    await prefetchProfilePlace('alice.near');

    expect(
      requestedUrls.filter((url) => url.includes('key=page%2Fmain'))
    ).toHaveLength(1);
    const seed = peekPublicProfileFace('alice.near')!;
    expect(seed.moodId).toBe('moss');
    expect(seed.avatarMode).toBe('cover');
    expect(seed.heroSource).toBe('banner');
    expect(seed.pinsKnown).toBe(true);
  });
});
