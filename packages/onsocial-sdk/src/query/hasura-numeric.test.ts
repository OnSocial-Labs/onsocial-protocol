import { describe, expect, it } from 'vitest';
import { formatNearCompact, yoctoToSocial } from '../amount/index.js';
import { pctOfLeader } from '../leaderboard.js';
import {
  coerceHasuraResponse,
  compareHasuraInt,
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

  it('does not turn a JSON number above 2^53 back into the original integer', () => {
    const lossy = JSON.parse(`{"totalEarned":${YOCTO}}`) as {
      totalEarned: number;
    };
    expect(hasuraIntegerString(lossy.totalEarned)).toBeNull();
    expect(yoctoToSocial(lossy.totalEarned)).not.toBe('12400000');
  });

  it('orders nanosecond strings that collapse to the same float', () => {
    const earlier = '1700000000000000123';
    const later = '1700000000000000124';
    expect(Number(earlier) === Number(later)).toBe(true);
    expect(compareHasuraInt(later, earlier)).toBe(1);
    expect(indexerTimestampMs(earlier)).toBe(1700000000000);
    expect(indexerTimestampMs(later)).toBe(1700000000000);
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
