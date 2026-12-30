import { describe, expect, it } from 'vitest';
import { formatNearCompact, yoctoToSocial } from '../amount/index.js';
import { pctOfLeader } from '../leaderboard.js';
import {
  coerceHasuraResponse,
  compareHasuraInt,
  hasuraFloat,
  hasuraIntegerString,
  indexerTimestampMs,
  stringifyHasuraScalars,
} from './hasura-numeric.js';

const YOCTO = '12400000000000000000000000';

describe('Hasura stringify numeric types', () => {
  it('keeps a yocto numeric above 2^53 as the exact digit string', () => {
    const row = coerceHasuraResponse({
      totalEarned: YOCTO,
      salesVolume: YOCTO,
      priceNumeric: YOCTO,
      amount: '1000000000000000000',
      replyCount: '4',
      blockHeight: '180000000',
      blockTimestamp: '1700000000000000123',
      amplifyHeat: '1.5',
      bidCount: 2,
    });

    expect(row.totalEarned).toBe(YOCTO);
    expect(row.salesVolume).toBe(YOCTO);
    expect(row.priceNumeric).toBe(YOCTO);
    expect(hasuraIntegerString(row.totalEarned)).toBe(YOCTO);
    expect(yoctoToSocial(row.totalEarned)).toBe('12400000');
    expect(formatNearCompact(row.salesVolume)).toBe('12.4');
    expect(row.amount).toBe('1000000000000000000');
    expect(row.replyCount).toBe(4);
    expect(row.blockHeight).toBe(180000000);
    expect(row.blockTimestamp).toBe('1700000000000000123');
    expect(row.amplifyHeat).toBe(1.5);
    expect(row.bidCount).toBe(2);
    expect(pctOfLeader(YOCTO, '24800000000000000000000000')).toBe(50);
  });

  it('labels a flag-off JSON number above 2^53 without calling it zero', () => {
    const parsed = JSON.parse('{"salesVolume":1.24e25}') as {
      salesVolume: number;
    };
    const digits = hasuraIntegerString(parsed.salesVolume);
    expect(digits).not.toBe('0');
    expect(digits).not.toBe(YOCTO);
    expect(formatNearCompact(digits)).toBe('12.4');
    const exact = coerceHasuraResponse({ salesVolume: YOCTO });
    expect(hasuraIntegerString(exact.salesVolume)).toBe(YOCTO);
    expect(formatNearCompact(exact.salesVolume)).toBe('12.4');
  });

  it('parses a fractional numeric from a JSON number and a decimal string', () => {
    expect(hasuraFloat(1.2345)).toBe(1.2345);
    expect(hasuraFloat('1.2345')).toBe(1.2345);
    const off = coerceHasuraResponse({ scarcesRevenueNear: 1.2345 });
    const on = coerceHasuraResponse({ scarcesRevenueNear: '1.2345' });
    expect(off.scarcesRevenueNear).toBe(1.2345);
    expect(on.scarcesRevenueNear).toBe(1.2345);
  });

  it('parses a rate from a JSON number and a decimal string', () => {
    const off = coerceHasuraResponse({ confidenceScore: 0.87 });
    const on = coerceHasuraResponse({ confidenceScore: '0.87' });
    expect(off.confidenceScore).toBeCloseTo(0.87);
    expect(on.confidenceScore).toBeCloseTo(0.87);
  });

  it('keeps usdE6 millionths as a digit string', () => {
    const row = coerceHasuraResponse({ usdE6: '1234500' });
    expect(row.usdE6).toBe('1234500');
    expect(typeof row.usdE6).toBe('string');
  });

  it('keeps creator earnings yocto totals as digit strings', () => {
    const row = coerceHasuraResponse({
      totalYocto: YOCTO,
      salesYocto: YOCTO,
      royaltiesYocto: '2',
      paymentYocto: YOCTO,
    });
    expect(row.totalYocto).toBe(YOCTO);
    expect(row.salesYocto).toBe(YOCTO);
    expect(row.royaltiesYocto).toBe('2');
    expect(row.paymentYocto).toBe(YOCTO);
  });

  it('keeps a digit-string clock inside quotedPost and recovers a JSON number', () => {
    const exact = coerceHasuraResponse({
      quotedPost: {
        blockTimestamp: '1700000000000000123',
        replyCount: '4',
      },
    });
    expect(exact.quotedPost.blockTimestamp).toBe('1700000000000000123');
    expect(exact.quotedPost.replyCount).toBe(4);
    const lossy = JSON.parse(
      '{"quotedPost":{"blockTimestamp":1.7e18,"replyCount":4}}'
    ) as {
      quotedPost: { blockTimestamp: number; replyCount: number };
    };
    const row = coerceHasuraResponse(lossy);
    expect(typeof row.quotedPost.blockTimestamp).toBe('string');
    expect(row.quotedPost.blockTimestamp).not.toBe('0');
    expect(
      indexerTimestampMs(row.quotedPost.blockTimestamp as string)
    ).toBeGreaterThan(0);
  });

  it('orders fractional numbers that are not integers', () => {
    expect(compareHasuraInt(1.2, 1.8)).toBe(-1);
  });

  it('orders fractional digit strings that are not integers', () => {
    expect(compareHasuraInt('2.5', '1.5')).toBe(1);
  });

  it('orders nanosecond strings that collapse to the same float', () => {
    const earlier = '1700000000000000123';
    const later = '1700000000000000124';
    expect(Number(earlier) === Number(later)).toBe(true);
    expect(compareHasuraInt(later, earlier)).toBe(1);
    expect(indexerTimestampMs(earlier)).toBe(1700000000000);
    expect(indexerTimestampMs(later)).toBe(1700000000000);
    expect(indexerTimestampMs(Number.NaN)).toBe(0);
    expect(indexerTimestampMs('')).toBe(0);
  });

  it('round-trips safe integers and leaves integer columns as numbers', () => {
    const wire = stringifyHasuraScalars({
      replyCount: 4,
      blockHeight: 12,
      amplifyHeat: 1.25,
      bidCount: 3,
      totalEarned: 0,
    });
    expect(wire).toEqual({
      replyCount: '4',
      blockHeight: '12',
      amplifyHeat: '1.25',
      bidCount: 3,
      totalEarned: '0',
    });
    expect(coerceHasuraResponse(wire)).toEqual({
      replyCount: 4,
      blockHeight: 12,
      amplifyHeat: 1.25,
      bidCount: 3,
      totalEarned: '0',
    });
  });
});
