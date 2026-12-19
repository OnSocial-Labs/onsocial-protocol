import { describe, expect, it } from 'vitest';
import {
  compactPortfolioFaceLine,
  portfolioFaceSignalsCaption,
  profileSignalsHaveFaceMetrics,
  shownPortfolioPostCount,
  visiblePortfolioFaceSignals,
} from './profile-signals';

describe('profileSignalsHaveFaceMetrics', () => {
  const empty = {
    standingCount: 0,
    standingWithCount: 0,
    mutualStandingCount: 0,
    endorsementsReceivedCount: 0,
    endorsementsGivenCount: 0,
    postCount: 0,
    reputation: null,
  };

  it('hides all-zero dormant faces', () => {
    expect(profileSignalsHaveFaceMetrics(empty)).toBe(false);
  });

  it('shows when any social count is non-zero', () => {
    expect(profileSignalsHaveFaceMetrics({ ...empty, standingCount: 1 })).toBe(
      true
    );
    expect(
      profileSignalsHaveFaceMetrics({ ...empty, endorsementsGivenCount: 2 })
    ).toBe(true);
  });

  it('shows when reputation is positive', () => {
    expect(
      profileSignalsHaveFaceMetrics({
        ...empty,
        reputation: {
          reputation: 12,
          rank: 3,
          socialScore: 0,
          commitmentScore: 0,
          qualityScore: 0,
          consistencyScore: 0,
          scarcesScore: 0,
          confidenceScore: 0,
          totalPosts: 0,
          paidSupportSpenders: 0,
          uniqueInboundPeers: 0,
          uniqueScarceFans: 0,
          amplifyEvents: 0,
          lockMonths: 0,
        },
      })
    ).toBe(true);
  });

  it('ignores endorsements and reputation on DAO faces', () => {
    expect(
      profileSignalsHaveFaceMetrics(
        {
          ...empty,
          endorsementsGivenCount: 2,
          reputation: {
            reputation: 12,
            rank: 0,
            socialScore: 0,
            commitmentScore: 0,
            qualityScore: 0,
            consistencyScore: 0,
            scarcesScore: 0,
            confidenceScore: 0,
            totalPosts: 0,
            paidSupportSpenders: 0,
            uniqueInboundPeers: 0,
            uniqueScarceFans: 0,
            amplifyEvents: 0,
            lockMonths: 0,
          },
        },
        { isDao: true }
      )
    ).toBe(false);
    expect(
      profileSignalsHaveFaceMetrics(
        { ...empty, standingCount: 2 },
        { isDao: true }
      )
    ).toBe(true);
  });

  it('does not treat posts alone as a full signals row', () => {
    expect(profileSignalsHaveFaceMetrics({ ...empty, postCount: 4 })).toBe(
      false
    );
  });
});

describe('compactPortfolioFaceLine', () => {
  it('omits zero counts', () => {
    expect(compactPortfolioFaceLine({ standingCount: 0, postCount: 0 })).toBe(
      null
    );
    expect(compactPortfolioFaceLine({ standingCount: 0, postCount: 1 })).toBe(
      '1 post'
    );
    expect(compactPortfolioFaceLine({ standingCount: 0, postCount: 12 })).toBe(
      '12 posts'
    );
    expect(compactPortfolioFaceLine({ standingCount: 3, postCount: 0 })).toBe(
      '3 standing'
    );
    expect(compactPortfolioFaceLine({ standingCount: 3, postCount: 12 })).toBe(
      '3 standing · 12 posts'
    );
  });
});

describe('visiblePortfolioFaceSignals', () => {
  const empty = {
    standingCount: 0,
    standingWithCount: 0,
    mutualStandingCount: 0,
    endorsementsReceivedCount: 0,
    endorsementsGivenCount: 0,
    postCount: 0,
    reputation: null,
  };

  it('hides every zero count and keeps reputation when that is the only metric', () => {
    expect(
      visiblePortfolioFaceSignals({
        ...empty,
        reputation: {
          reputation: 1,
          rank: 27,
          socialScore: 0,
          commitmentScore: 0,
          qualityScore: 0,
          consistencyScore: 0,
          scarcesScore: 0,
          confidenceScore: 0,
          totalPosts: 0,
          paidSupportSpenders: 0,
          uniqueInboundPeers: 0,
          uniqueScarceFans: 0,
          amplifyEvents: 0,
          lockMonths: 0,
        },
      })
    ).toEqual({
      standingIn: false,
      standingOut: false,
      mutual: false,
      endorseIn: false,
      endorseOut: false,
      reputation: true,
    });
    expect(
      portfolioFaceSignalsCaption({
        ...empty,
        reputation: {
          reputation: 1,
          rank: 27,
          socialScore: 0,
          commitmentScore: 0,
          qualityScore: 0,
          consistencyScore: 0,
          scarcesScore: 0,
          confidenceScore: 0,
          totalPosts: 0,
          paidSupportSpenders: 0,
          uniqueInboundPeers: 0,
          uniqueScarceFans: 0,
          amplifyEvents: 0,
          lockMonths: 0,
        },
      })
    ).toBe('REPUTATION');
  });

  it('keeps a mixed row to the counts that are above zero', () => {
    expect(
      visiblePortfolioFaceSignals({
        ...empty,
        standingCount: 4,
        endorsementsGivenCount: 2,
      })
    ).toEqual({
      standingIn: true,
      standingOut: false,
      mutual: false,
      endorseIn: false,
      endorseOut: true,
      reputation: false,
    });
    expect(
      portfolioFaceSignalsCaption({
        ...empty,
        standingCount: 4,
        endorsementsGivenCount: 2,
      })
    ).toBe('STANDING·ENDORSEMENTS');
  });
});

describe('shownPortfolioPostCount', () => {
  it('keeps the indexed total until loaded posts prove more', () => {
    expect(shownPortfolioPostCount({ indexedCount: 4 })).toBe(4);
    expect(
      shownPortfolioPostCount({
        indexedCount: 0,
        loadedCount: 2,
        loadedKnown: true,
      })
    ).toBe(2);
    expect(
      shownPortfolioPostCount({
        indexedCount: 20,
        loadedCount: 2,
        loadedKnown: true,
      })
    ).toBe(20);
    expect(
      shownPortfolioPostCount({
        indexedCount: 8,
        loadedCount: 0,
        loadedKnown: true,
      })
    ).toBe(8);
  });
});
