import { describe, expect, it } from 'vitest';
import {
  buildCollectionId,
  dropIdStemFromTitle,
  isDropIdTakenError,
  randomDropIdSuffix,
  slugifyDropStem,
} from './drop-collection-id';

describe('isDropIdTakenError', () => {
  it('spots the contract clash in a wallet or chain message', () => {
    expect(
      isDropIdTakenError(
        'Smart contract panicked: InvalidState: Collection ID already exists'
      )
    ).toBe(true);
    expect(isDropIdTakenError('Not enough storage deposit')).toBe(false);
  });
});

describe('buildCollectionId', () => {
  it('joins slug and suffix', () => {
    expect(buildCollectionId('genesis-prints', 'a1b2c3')).toBe(
      'genesis-prints-a1b2c3'
    );
  });
});

describe('randomDropIdSuffix', () => {
  it('returns a lowercase alphanumeric token of the requested length', () => {
    const suffix = randomDropIdSuffix(6);
    expect(suffix).toMatch(/^[0-9a-z]{6}$/);
  });

  it('differs across calls with overwhelming likelihood', () => {
    const a = randomDropIdSuffix(8);
    const b = randomDropIdSuffix(8);
    expect(a).not.toBe(b);
  });
});

describe('slugifyDropStem', () => {
  it('builds a lowercase stem from the title', () => {
    expect(slugifyDropStem('Ink Studies')).toBe('ink-studies');
  });

  it('folds accents into plain letters', () => {
    expect(slugifyDropStem('Café Noir')).toBe('cafe-noir');
    expect(slugifyDropStem('Straße')).toBe('strasse');
  });

  it('caps the stem and drops a hyphen left by the cut', () => {
    expect(
      slugifyDropStem('The Quiet Hours — Volume Two, Special Edition')
    ).toBe('the-quiet-hours-volume-two-speci');
    expect(slugifyDropStem('abcdefghijklmnopqrstuvwxyzabcdef extra')).toBe(
      'abcdefghijklmnopqrstuvwxyzabcdef'
    );
  });
});

describe('dropIdStemFromTitle', () => {
  it('locks the stem to the title', () => {
    expect(dropIdStemFromTitle('Ink Studies')).toBe('ink-studies');
    expect(dropIdStemFromTitle('Café Noir')).toBe('cafe-noir');
  });

  it('uses drop when the title cannot make a stem', () => {
    expect(dropIdStemFromTitle('AI')).toBe('drop');
    expect(dropIdStemFromTitle('夜の記録')).toBe('drop');
    expect(dropIdStemFromTitle('!!!')).toBe('drop');
  });

  it('stays empty until there is a title', () => {
    expect(dropIdStemFromTitle('')).toBe('');
    expect(dropIdStemFromTitle('   ')).toBe('');
  });
});
