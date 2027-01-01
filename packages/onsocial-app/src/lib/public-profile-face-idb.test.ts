import { afterEach, describe, expect, it } from 'vitest';
import {
  queuePublicProfileFacePersist,
  readPersistedPublicProfileFaces,
  resetPublicProfileFaceIdbForTests,
  sanitizePersistedFace,
} from '@/lib/public-profile-face-idb';
import { emptyPublicProfileFace } from '@/lib/public-profile-face-seed';

afterEach(() => {
  resetPublicProfileFaceIdbForTests();
});

describe('public-profile-face-idb', () => {
  it('degrades cleanly to a no-op when IndexedDB is unavailable', async () => {
    queuePublicProfileFacePersist({
      ...emptyPublicProfileFace('alice.testnet'),
      displayName: 'Alice',
      moodId: 'broadsheet',
    });
    const rows = await readPersistedPublicProfileFaces();
    expect(rows).toEqual([]);
  });

  it('persists only the lean frame-0 layout shell and strips mutable depth/viewer fields', () => {
    const persisted = sanitizePersistedFace({
      ...emptyPublicProfileFace('berry.testnet'),
      displayName: 'Berry',
      moodId: 'broadsheet',
      avatarMode: 'cover',
      heroSource: 'avatar',
      avatarMedia: { kind: 'image', url: 'https://cdn.test/berry.png' },
      countsKnown: true,
      standingCount: 14,
      about: 'Long essay text that should not sit on disk',
      aboutKnown: true,
      links: { website: 'https://berry.test' },
      linksKnown: true,
      offers: [{ id: '1', title: 'Consulting' } as never],
      offersKnown: true,
      photos: [{ url: 'https://cdn.test/photo.png' } as never],
      songHoldsCopy: true,
      bookHoldsCopy: true,
    });

    expect(persisted).toMatchObject({
      accountId: 'berry.testnet',
      displayName: 'Berry',
      moodId: 'broadsheet',
      avatarMode: 'cover',
      heroSource: 'avatar',
      countsKnown: true,
      standingCount: 14,
      about: null,
      aboutKnown: false,
      links: null,
      linksKnown: false,
      offers: null,
      offersKnown: false,
      photos: null,
      songHoldsCopy: null,
      bookHoldsCopy: null,
    });
  });
});
