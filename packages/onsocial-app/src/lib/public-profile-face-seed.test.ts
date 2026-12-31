import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  profileSignalsFromFaceSeed,
  seedPublicProfileFace,
  seedPublicProfileFaceFromListAccount,
} from '@/lib/public-profile-face-seed';
import {
  clearViewerRelationshipCacheForTests,
  readViewerRelationship,
} from '@/lib/viewer-relationship-cache';
import type { ProfileListAccount } from '@/lib/profile-list-account';

afterEach(() => {
  clearPublicProfileFaceCacheForTests();
  clearViewerRelationshipCacheForTests();
});

describe('public profile face seed', () => {
  it('keeps a richer seed when a later row only has a name', () => {
    seedPublicProfileFace({
      accountId: 'Alice.Testnet',
      displayName: 'Alice',
      avatarUrl: 'https://cdn.test/a.png',
      bio: 'Hello',
      standingCount: 4,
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
});
