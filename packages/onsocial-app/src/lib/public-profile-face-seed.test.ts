import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  profileSignalsFromFaceSeed,
  publicProfileFaceLayoutKnown,
  seedPublicProfileFace,
  seedPublicProfileFaceFromListAccount,
} from '@/lib/public-profile-face-seed';
import {
  clearViewerRelationshipCacheForTests,
  readViewerRelationship,
} from '@/lib/viewer-relationship-cache';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

afterEach(() => {
  clearPublicProfileFaceCacheForTests();
  clearViewerRelationshipCacheForTests();
});

const knownCounts = {
  standingCount: 4,
  standingWithCount: 1,
  mutualStandingCount: 1,
  endorsementsReceivedCount: 2,
  endorsementsGivenCount: 0,
  postCount: 3,
};

describe('public profile face seed', () => {
  it('keeps a richer seed when a later row only has a name', () => {
    seedPublicProfileFace({
      accountId: 'Alice.Testnet',
      displayName: 'Alice',
      avatarUrl: 'https://cdn.test/a.png',
      bio: 'Hello',
      ...knownCounts,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice A.',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      displayName: 'Alice A.',
      avatarUrl: 'https://cdn.test/a.png',
      bio: 'Hello',
      standingCount: 4,
      countsKnown: true,
    });
  });

  it('does not let a later shorter name replace a richer seed', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice Anderson',
      bio: 'Builder of quiet tools',
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
      bio: 'Builder',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      displayName: 'Alice Anderson',
      bio: 'Builder of quiet tools',
    });
  });

  it('does not treat a missing standing stat as a known zero', () => {
    seedPublicProfileFace({
      accountId: 'bob.testnet',
      displayName: 'Bob',
      standingCount: 2,
    });
    const seed = peekPublicProfileFace('bob.testnet')!;
    expect(seed.countsKnown).toBe(false);
    expect(seed.standingWithCount).toBeNull();
    expect(profileSignalsFromFaceSeed(seed)).toBeNull();
  });

  it('does not seed defaulted list zeros when the row is still thin', () => {
    const account = {
      accountId: 'cara.testnet',
      name: 'Cara',
      bio: 'Builder',
      avatarUrl: 'https://cdn.test/c.png',
      standingCount: 0,
      standingWithCount: 0,
      mutualStandingCount: 0,
      endorsementsReceivedCount: 0,
      endorsementsGivenCount: 0,
      rowHydrated: false,
      viewerStanding: false,
      theyStandWithViewer: false,
      targetEndorsedViewer: false,
      viewerEndorsed: false,
    } as ProfileListAccount;
    seedPublicProfileFaceFromListAccount(account, 'alice.testnet');
    const seed = peekPublicProfileFace('cara.testnet')!;
    expect(seed.countsKnown).toBe(false);
    expect(seed.standingCount).toBeNull();
  });

  it('seeds list counts and the viewer relationship without DM content', () => {
    const account = {
      accountId: 'bob.testnet',
      name: 'Bob',
      bio: 'Builder',
      avatarUrl: 'https://cdn.test/b.png',
      standingCount: 2,
      standingWithCount: 3,
      mutualStandingCount: 1,
      endorsementsReceivedCount: 5,
      endorsementsGivenCount: 1,
      viewerStanding: true,
      theyStandWithViewer: false,
      targetEndorsedViewer: false,
      viewerEndorsed: true,
    } as ProfileListAccount;
    seedPublicProfileFaceFromListAccount(account, 'alice.testnet');
    expect(peekPublicProfileFace('bob.testnet')?.countsKnown).toBe(true);
    expect(
      profileSignalsFromFaceSeed(peekPublicProfileFace('bob.testnet')!)
    ).toMatchObject({
      standingCount: 2,
      endorsementsReceivedCount: 5,
    });
    seedPublicProfileFace({ accountId: 'bob.testnet', postCount: 4 });
    expect(peekPublicProfileFace('bob.testnet')?.bio).toBe('Builder');
    expect(
      profileSignalsFromFaceSeed(peekPublicProfileFace('bob.testnet')!)
    ).toMatchObject({
      standingCount: 2,
      endorsementsReceivedCount: 5,
    });
    expect(
      readViewerRelationship('alice.testnet', 'bob.testnet')
    ).toMatchObject({
      viewerStanding: true,
      viewerEndorsed: true,
    });
  });

  it('keeps avatarMode and heroSource unknown until a writer stores them', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
    });
    const seed = peekPublicProfileFace('alice.testnet')!;
    expect(seed.avatarMode).toBeNull();
    expect(seed.heroSource).toBeNull();
    expect(publicProfileFaceLayoutKnown(seed)).toBe(false);
  });

  it('keeps About photos when a later row only has a name', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
      about: 'More about Alice',
      lead: 'Hello',
      aboutAlign: 'left',
      photos: [{ ref: 'p1', url: 'https://cdn.test/p1.png' }],
      aboutKnown: true,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice A.',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      about: 'More about Alice',
      lead: 'Hello',
      photos: [{ ref: 'p1', url: 'https://cdn.test/p1.png' }],
      photoCount: 1,
      aboutKnown: true,
    });
  });

  it('keeps song and book pins unknown until a writer stores them', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
    });
    const thin = peekPublicProfileFace('alice.testnet')!;
    expect(thin.pinsKnown).toBe(false);
    expect(thin.songId).toBeNull();
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      songId: 'midnight-ep',
      bookId: 'field-notes',
      pinsKnown: true,
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      songId: 'midnight-ep',
      bookId: 'field-notes',
      pinsKnown: true,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice A.',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      songId: 'midnight-ep',
      bookId: 'field-notes',
      pinsKnown: true,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      songHoldsCopy: true,
      bookHoldsCopy: false,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice B.',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      songHoldsCopy: true,
      bookHoldsCopy: false,
    });
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      songId: 'other-ep',
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      songId: 'other-ep',
      songHoldsCopy: null,
      bookHoldsCopy: false,
    });
  });

  it('writes avatarMode and rank from a settled visit', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
      avatarMode: 'cover',
      heroSource: 'avatar',
      reputation: 12,
      reputationRank: 7,
    });
    expect(peekPublicProfileFace('alice.testnet')).toMatchObject({
      avatarMode: 'cover',
      heroSource: 'avatar',
      reputation: 12,
      reputationRank: 7,
    });
  });
});

describe('one face seed writer', () => {
  it('is the shared writer for list rows, authors, and the settled face', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const files = [
      'lib/profile-row-entity.ts',
      'hooks/use-post-author-profiles.ts',
      'contexts/portfolio-profile-seed-context.tsx',
      'components/profile/person-peek-sheet.tsx',
      'features/messages/messages-panel.tsx',
    ];
    for (const file of files) {
      const src = readFileSync(join(root, file), 'utf8');
      expect(src).toMatch(/seedPublicProfileFace/);
    }
    const cover = readFileSync(
      join(root, 'components/portfolio/profile-place-face.tsx'),
      'utf8'
    );
    expect(cover).not.toContain('committedAvatarMode="standard"');
    expect(cover).toContain('layoutKnown={layoutKnown}');
    expect(cover).toContain('moodKnown={moodKnown}');
  });
});
