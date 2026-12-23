import { describe, expect, it } from 'vitest';
import {
  buildRoyaltyMap,
  defaultRoyaltyShares,
  equalizeRoyaltyShares,
  hubRoyaltyMergeError,
  scarceRoyaltyHint,
  setRoyaltySharePercent,
  validateRoyaltyShares,
} from '@/features/scarces/scarce-royalty';

describe('scarce royalty split helpers', () => {
  it('defaults to 100% for the primary account', () => {
    expect(defaultRoyaltyShares('alice.near')).toEqual([
      { accountId: 'alice.near', percent: 100 },
    ]);
    expect(defaultRoyaltyShares('')).toEqual([]);
  });

  it('equalizes shares across recipients', () => {
    expect(equalizeRoyaltyShares(['a.near', 'b.near'])).toEqual([
      { accountId: 'a.near', percent: 50 },
      { accountId: 'b.near', percent: 50 },
    ]);
    expect(equalizeRoyaltyShares(['a.near', 'b.near', 'c.near'])).toEqual([
      { accountId: 'a.near', percent: 34 },
      { accountId: 'b.near', percent: 33 },
      { accountId: 'c.near', percent: 33 },
    ]);
  });

  it('validates share totals and recipient caps', () => {
    expect(
      validateRoyaltyShares([
        { accountId: 'a.near', percent: 70 },
        { accountId: 'b.near', percent: 30 },
      ])
    ).toBeNull();
    expect(
      validateRoyaltyShares([{ accountId: 'a.near', percent: 80 }])
    ).toMatch(/100%/);
    expect(
      validateRoyaltyShares([
        { accountId: 'a.near', percent: 50 },
        { accountId: 'a.near', percent: 50 },
      ])
    ).toMatch(/Duplicate/);
  });

  it('rebalances when one share changes', () => {
    const next = setRoyaltySharePercent(
      [
        { accountId: 'a.near', percent: 50 },
        { accountId: 'b.near', percent: 50 },
      ],
      'a.near',
      70
    );
    expect(validateRoyaltyShares(next)).toBeNull();
    expect(next.find((row) => row.accountId === 'a.near')?.percent).toBe(70);
    expect(next.find((row) => row.accountId === 'b.near')?.percent).toBe(30);
  });

  it('builds an on-chain royalty map that sums to total bps', () => {
    const map = buildRoyaltyMap(1000, [
      { accountId: 'a.near', percent: 70 },
      { accountId: 'b.near', percent: 30 },
    ]);
    expect(map).toEqual({ 'a.near': 700, 'b.near': 300 });

    const rounded = buildRoyaltyMap(1000, [
      { accountId: 'a.near', percent: 34 },
      { accountId: 'b.near', percent: 33 },
      { accountId: 'c.near', percent: 33 },
    ]);
    expect(rounded).toBeTruthy();
    const sum = Object.values(rounded!).reduce((acc, bps) => acc + bps, 0);
    expect(sum).toBe(1000);
  });

  it('returns undefined for zero total or invalid shares', () => {
    expect(
      buildRoyaltyMap(0, [{ accountId: 'a.near', percent: 100 }])
    ).toBeUndefined();
    expect(
      buildRoyaltyMap(1000, [{ accountId: 'a.near', percent: 40 }])
    ).toBeUndefined();
  });
});

describe('scarceRoyaltyHint', () => {
  it('names the marketplace fee and the maker’s resale cut', () => {
    expect(
      scarceRoyaltyHint({ royaltyBps: 1000, isSplit: false, splitCount: 1 })
    ).toBe(
      'You keep first sales after the 2% marketplace fee. You earn 10% on resales.'
    );
    expect(
      scarceRoyaltyHint({ royaltyBps: 0, isSplit: false, splitCount: 0 })
    ).toBe('You keep first sales after the 2% marketplace fee. No resale cut.');
    expect(
      scarceRoyaltyHint({
        royaltyBps: 1000,
        isSplit: true,
        splitCount: 2,
        hubCommission: true,
      })
    ).toBe(
      'You keep first sales after the 2% marketplace fee. A hub commission may also apply. 10% on resales · split 2 accounts.'
    );
    expect(
      scarceRoyaltyHint({
        royaltyBps: 1000,
        isSplit: false,
        splitCount: 1,
        hubRoyaltyBps: 500,
      })
    ).toBe(
      'You keep first sales after the 2% marketplace fee. You earn 10% on resales. The hub adds 5%.'
    );
  });
});

describe('hubRoyaltyMergeError', () => {
  it('passes when the hub adds nothing or the merged map fits', () => {
    expect(hubRoyaltyMergeError(null, { 'alice.near': 4000 })).toBeNull();
    expect(
      hubRoyaltyMergeError({ 'hub.near': 500 }, { 'alice.near': 4500 })
    ).toBeNull();
    expect(hubRoyaltyMergeError({ 'hub.near': 500 }, undefined)).toBeNull();
  });

  it('blocks a merged total over 50%', () => {
    expect(
      hubRoyaltyMergeError({ 'hub.near': 500 }, { 'alice.near': 4600 })
    ).toBe('The hub adds 5%. Keep the total at 50% or less.');
  });

  it('blocks more than 10 merged recipients', () => {
    const creator = Object.fromEntries(
      Array.from({ length: 10 }, (_, index) => [`fan-${index}.near`, 100])
    );
    expect(hubRoyaltyMergeError({ 'hub.near': 100 }, creator)).toBe(
      "With the hub, that's 11 recipients. Keep it to 10."
    );
    expect(hubRoyaltyMergeError({ 'fan-0.near': 100 }, creator)).toBeNull();
  });
});
