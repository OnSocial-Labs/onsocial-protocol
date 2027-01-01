import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicProfileFaceCacheForTests,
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
} from '@/lib/profile-place-prefetch';

describe('profile-place-prefetch articlePresence cooldown', () => {
  afterEach(() => {
    clearPublicProfileFaceCacheForTests();
    clearProfileArticlePresenceCheckedForTests();
    fetchAuthorArticleWindowMock.mockReset();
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
});
