import { describe, expect, it } from 'vitest';
import {
  formatScarceBuyNearAsk,
  formatScarceBuyPrice,
  scarceBuyCommitActionLabel,
  scarceBuyDealParts,
  scarceBuyDisplayDollarLabel,
  scarceBuyPriceLine,
  scarceBuySupplyPart,
} from './scarce-buy-deal';

describe('formatScarceBuyPrice', () => {
  it('speaks a unit ask in NEAR', () => {
    expect(formatScarceBuyPrice('1')).toBe('1 NEAR');
    expect(formatScarceBuyPrice('2.5')).toBe('2.5 NEAR');
  });

  it('stays quiet when there is no ask', () => {
    expect(formatScarceBuyPrice(undefined)).toBe('');
    expect(formatScarceBuyPrice('')).toBe('');
  });
});

describe('scarceBuySupplyPart', () => {
  it('matches New drop when the edition is still full', () => {
    expect(
      scarceBuySupplyPart({ copies: 25, remaining: 25, unit: 'editions' })
    ).toBe('25 editions');
    expect(
      scarceBuySupplyPart({ copies: 100, remaining: 100, unit: 'copies' })
    ).toBe('100 copies');
  });

  it('says what is left once some are gone', () => {
    expect(
      scarceBuySupplyPart({ copies: 10, remaining: 8, unit: 'editions' })
    ).toBe('8 of 10 left');
  });

  it('hides supply on a 1/1', () => {
    expect(
      scarceBuySupplyPart({ copies: 1, remaining: 1, unit: 'editions' })
    ).toBeNull();
  });
});

describe('formatScarceBuyNearAsk', () => {
  it('keeps dust NEAR decimals and hides a true zero', () => {
    expect(formatScarceBuyNearAsk('0.000000000000000000000001')).toBe(
      '0.000000000000000000000001 NEAR'
    );
    expect(formatScarceBuyNearAsk('1.5')).toBe('1.5 NEAR');
    expect(formatScarceBuyNearAsk('0')).toBe('');
  });
});

describe('scarceBuyDisplayDollarLabel', () => {
  it('keeps indexed dollars while pending or after a failed lookup', () => {
    expect(
      scarceBuyDisplayDollarLabel({
        lookupSettled: false,
        knownDollarLabel: '$1',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        liveDollarLabel: '$1',
        lookupSettled: true,
        knownDollarLabel: '$2',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        lookupSettled: true,
        lookupFailed: true,
        knownDollarLabel: '$1',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        lookupSettled: true,
        lookupFailed: false,
        knownDollarLabel: '$1',
      })
    ).toBeNull();
  });
});

describe('scarceBuyPriceLine', () => {
  it('prefers a dollar sticker over the NEAR ask', () => {
    expect(scarceBuyPriceLine({ priceLabel: '$5', priceNear: '1.06' })).toBe(
      '$5'
    );
    expect(scarceBuyPriceLine({ priceNear: '3' })).toBe('3 NEAR');
    expect(scarceBuyPriceLine({ priceNear: '0' })).toBe('');
    expect(scarceBuyPriceLine({})).toBe('');
  });
});

describe('scarceBuyCommitActionLabel', () => {
  it('keeps a dollar ask on the commit CTA when NEAR would round to zero', () => {
    expect(
      scarceBuyCommitActionLabel({
        verb: 'Mint',
        priceLabel: '$0.05',
        priceNear: '0',
      })
    ).toBe('Mint · $0.05');
    expect(
      scarceBuyCommitActionLabel({
        verb: 'Buy',
        priceLabel: '$1.25',
        priceNear: '0.0001',
      })
    ).toBe('Buy · $1.25');
  });

  it('speaks a paid NEAR ask and stays verb-only when free', () => {
    expect(scarceBuyCommitActionLabel({ verb: 'Mint', priceNear: '2.5' })).toBe(
      'Mint · 2.5 NEAR'
    );
    expect(scarceBuyCommitActionLabel({ verb: 'Mint', priceNear: '0' })).toBe(
      'Mint'
    );
  });
});

describe('scarceBuyDealParts', () => {
  it('keeps supply under the price on a primary mint', () => {
    expect(
      scarceBuyDealParts({
        isPrimaryMint: true,
        copies: 25,
        remaining: 25,
        unit: 'editions',
      })
    ).toEqual(['25 editions']);
  });

  it('says what is left once some are gone', () => {
    expect(
      scarceBuyDealParts({
        isPrimaryMint: true,
        copies: 10,
        remaining: 8,
        unit: 'editions',
      })
    ).toEqual(['8 of 10 left']);
  });

  it('keeps one clock on a resale', () => {
    expect(
      scarceBuyDealParts({
        isPrimaryMint: false,
        listedLabel: 'Listed 2d ago',
      })
    ).toEqual(['Listed 2d ago']);
  });

  it('stays quiet on a 1/1 with no clock', () => {
    expect(
      scarceBuyDealParts({
        isPrimaryMint: true,
        copies: 1,
        remaining: 1,
        unit: 'editions',
      })
    ).toEqual([]);
    expect(scarceBuyDealParts({ isPrimaryMint: false })).toEqual([]);
  });
});
