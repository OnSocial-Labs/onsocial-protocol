import { describe, expect, it } from 'vitest';
import {
  nextPortfolioOwnerGettingStartedStep,
  portfolioOwnerGettingStartedFaceVisible,
  portfolioOwnerGettingStartedComplete,
  portfolioOwnerGettingStartedStepPressable,
  resolvePortfolioOwnerGettingStartedProgress,
} from './portfolio-owner-getting-started';

describe('resolvePortfolioOwnerGettingStartedProgress', () => {
  it('starts with every step open for a fresh owner', () => {
    expect(
      resolvePortfolioOwnerGettingStartedProgress({
        hasSocialSession: false,
        pageActivated: false,
        postCount: 0,
        outgoingStandingCount: 0,
      })
    ).toEqual({
      session: false,
      name: false,
      post: false,
      stand: false,
    });
  });

  it('marks steps done from live signals', () => {
    expect(
      resolvePortfolioOwnerGettingStartedProgress({
        hasSocialSession: true,
        pageActivated: true,
        postCount: 2,
        outgoingStandingCount: 1,
      })
    ).toEqual({
      session: true,
      name: true,
      post: true,
      stand: true,
    });
  });
});

describe('nextPortfolioOwnerGettingStartedStep', () => {
  it('returns the first open step in order', () => {
    expect(
      nextPortfolioOwnerGettingStartedStep({
        session: false,
        name: false,
        post: false,
        stand: false,
      })
    ).toBe('session');
    expect(
      nextPortfolioOwnerGettingStartedStep({
        session: true,
        name: false,
        post: false,
        stand: false,
      })
    ).toBe('name');
  });
});

describe('portfolioOwnerGettingStartedFaceVisible', () => {
  it('hides after dismiss or when every step is complete', () => {
    const inProgress = resolvePortfolioOwnerGettingStartedProgress({
      hasSocialSession: true,
      pageActivated: true,
      postCount: 0,
      outgoingStandingCount: 0,
    });
    expect(
      portfolioOwnerGettingStartedFaceVisible({
        dismissed: false,
        progress: inProgress,
      })
    ).toBe(true);
    const complete = resolvePortfolioOwnerGettingStartedProgress({
      hasSocialSession: true,
      pageActivated: true,
      postCount: 1,
      outgoingStandingCount: 1,
    });
    expect(
      portfolioOwnerGettingStartedFaceVisible({
        dismissed: false,
        progress: complete,
      })
    ).toBe(false);
    expect(
      portfolioOwnerGettingStartedFaceVisible({
        dismissed: true,
        progress: inProgress,
      })
    ).toBe(false);
  });
});

describe('portfolioOwnerGettingStartedStepPressable', () => {
  it('keeps Name page pressable while Allow access is still the next step', () => {
    const fresh = resolvePortfolioOwnerGettingStartedProgress({
      hasSocialSession: false,
      pageActivated: false,
      postCount: 0,
      outgoingStandingCount: 0,
    });
    expect(
      portfolioOwnerGettingStartedStepPressable({
        step: 'session',
        progress: fresh,
        pageActivated: false,
      })
    ).toBe(true);
    expect(
      portfolioOwnerGettingStartedStepPressable({
        step: 'name',
        progress: fresh,
        pageActivated: false,
      })
    ).toBe(true);
    expect(
      portfolioOwnerGettingStartedStepPressable({
        step: 'name',
        progress: { ...fresh, name: true },
        pageActivated: true,
      })
    ).toBe(false);
  });
});

describe('portfolioOwnerGettingStartedComplete', () => {
  it('requires all four steps', () => {
    expect(
      portfolioOwnerGettingStartedComplete({
        session: true,
        name: true,
        post: true,
        stand: false,
      })
    ).toBe(false);
    expect(
      portfolioOwnerGettingStartedComplete({
        session: true,
        name: true,
        post: true,
        stand: true,
      })
    ).toBe(true);
  });
});