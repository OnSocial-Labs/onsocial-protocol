import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { homeFeedLensFromCookie } from './home-feed-lens';
import {
  shouldAdoptSpeculativeFeedPage,
  shouldRequestSpeculativeFeedPage,
  shouldSeedHomeFeedPage,
} from './home-feed-speculative';

const GLOBAL_HOT = 'global|hot||';
const ALICE_PULSE = 'pulse|hot||alice.near';

describe('shouldRequestSpeculativeFeedPage', () => {
  const base = {
    restoredSession: null,
    hasFocus: false,
    seededKey: null,
    expectedKey: ALICE_PULSE,
  };

  it('fires for a cold open and when the server seeded another feed', () => {
    expect(shouldRequestSpeculativeFeedPage(base)).toBe(true);
    expect(
      shouldRequestSpeculativeFeedPage({ ...base, seededKey: GLOBAL_HOT })
    ).toBe(true);
  });

  it('skips a saved list, a focus, and a matching server seed', () => {
    expect(
      shouldRequestSpeculativeFeedPage({
        ...base,
        restoredSession: { posts: [] },
      })
    ).toBe(false);
    expect(shouldRequestSpeculativeFeedPage({ ...base, hasFocus: true })).toBe(
      false
    );
    expect(
      shouldRequestSpeculativeFeedPage({
        ...base,
        seededKey: GLOBAL_HOT,
        expectedKey: GLOBAL_HOT,
      })
    ).toBe(false);
  });
});

describe('shouldAdoptSpeculativeFeedPage', () => {
  const base = {
    earlyKey: ALICE_PULSE,
    sessionKey: ALICE_PULSE,
    hasFocus: false,
  };

  it('reuses the early page for the same feed', () => {
    expect(shouldAdoptSpeculativeFeedPage(base)).toBe(true);
  });

  it('never reuses another account, lens, sort, or a focus', () => {
    for (const sessionKey of [
      'pulse|hot||bob.near',
      'pulse|recent||alice.near',
      'saved|hot||alice.near',
      GLOBAL_HOT,
    ]) {
      expect(shouldAdoptSpeculativeFeedPage({ ...base, sessionKey })).toBe(
        false
      );
    }
    expect(shouldAdoptSpeculativeFeedPage({ ...base, hasFocus: true })).toBe(
      false
    );
    expect(shouldAdoptSpeculativeFeedPage({ ...base, earlyKey: null })).toBe(
      false
    );
  });
});

describe('shouldSeedHomeFeedPage', () => {
  it('seeds a document load and a first in-app open', () => {
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: null,
        hasFocus: false,
        hasSavedList: false,
      })
    ).toBe(true);
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: null,
        hasFocus: false,
        hasSavedList: true,
      })
    ).toBe(true);
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: '1',
        hasFocus: false,
        hasSavedList: false,
      })
    ).toBe(true);
  });

  it('skips an in-app return that already has a saved list, and any focused URL', () => {
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: '1',
        hasFocus: false,
        hasSavedList: true,
      })
    ).toBe(false);
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: null,
        hasFocus: true,
        hasSavedList: false,
      })
    ).toBe(false);
    expect(
      shouldSeedHomeFeedPage({
        rscHeader: '1',
        hasFocus: true,
        hasSavedList: false,
      })
    ).toBe(false);
  });

  it('skips the public seed for a signed-in browser unless it chose Global', () => {
    const seeds = (cookie: string | undefined, hasWalletHint: boolean) =>
      shouldSeedHomeFeedPage({
        rscHeader: null,
        hasFocus: false,
        hasSavedList: false,
        lens: homeFeedLensFromCookie(cookie, hasWalletHint),
      });
    expect(seeds(undefined, false)).toBe(true);
    expect(seeds('saved', false)).toBe(true);
    expect(seeds(undefined, true)).toBe(false);
    expect(seeds('saved', true)).toBe(false);
    expect(seeds('global', true)).toBe(true);
  });
});

describe('speculative bootstrap wiring', () => {
  it('requests the expected feed before the wallet resolves and reuses it', () => {
    const homeSrc = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');

    expect(source).toContain('fetchHomeFeedPageClient');
    expect(source).toContain('shouldRequestSpeculativeFeedPage');
    expect(source).toContain('shouldAdoptSpeculativeFeedPage');
    expect(source).toContain('readStoredWalletAccountId()');
    expect(source).toContain('earlyFeed.request.catch(fetchHead)');
  });
});
