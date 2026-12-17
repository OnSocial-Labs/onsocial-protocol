import { describe, expect, it } from 'vitest';
import {
  mergePortfolioProfileWithSaveCommit,
  portfolioProfileSaveCommitActivates,
  portfolioProfileSaveCommitCaughtUp,
  type PortfolioProfileSaveCommitFields,
} from './portfolio-profile-save-commit';

const sampleCommit: PortfolioProfileSaveCommitFields = {
  name: 'Ada',
  location: 'NYC',
  industry: '',
  kind: 'person',
  bio: 'Builder',
  about: 'Longer essay',
  lead: 'Quiet lead',
  aboutAlign: 'left',
  avatarUrl: 'https://example.com/a.png',
  bannerUrl: 'https://example.com/b.png',
  bannerMedia: { kind: 'image', url: 'https://example.com/b.png' },
  tags: ['design'],
  photoCount: 2,
};

describe('portfolioProfileSaveCommitCaughtUp', () => {
  it('returns true when SSR shell matches the commit', () => {
    expect(
      portfolioProfileSaveCommitCaughtUp(sampleCommit, {
        name: 'Ada',
        location: 'NYC',
        kind: 'person',
        bio: 'Builder',
        about: 'Longer essay',
        lead: 'Quiet lead',
        avatarUrl: 'https://example.com/a.png',
        bannerUrl: 'https://example.com/b.png',
        tags: ['design'],
        photoCount: 2,
      })
    ).toBe(true);
  });

  it('returns false while the indexer still serves an empty shell', () => {
    expect(
      portfolioProfileSaveCommitCaughtUp(sampleCommit, {
        name: null,
        bio: null,
        avatarUrl: null,
      })
    ).toBe(false);
  });
});

describe('portfolioProfileSaveCommitActivates', () => {
  it('treats a named save as activated', () => {
    expect(portfolioProfileSaveCommitActivates(sampleCommit)).toBe(true);
  });
});

describe('mergePortfolioProfileWithSaveCommit', () => {
  it('overlays commit fields on SSR shell props', () => {
    expect(
      mergePortfolioProfileWithSaveCommit(
        { name: null, bio: null, photoCount: 0 },
        sampleCommit
      )
    ).toMatchObject({
      name: 'Ada',
      bio: 'Builder',
      photoCount: 2,
    });
  });
});