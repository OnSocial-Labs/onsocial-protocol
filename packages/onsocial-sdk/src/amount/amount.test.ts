import { describe, expect, it } from 'vitest';
import {
  formatNearCompact,
  formatSocialBoard,
  formatSocialCompact,
  yoctoToNear,
  yoctoToSocial,
} from './index.js';

const SOCIAL = 10n ** 18n;
const NEAR = 10n ** 24n;

describe('exact token amounts', () => {
  it('keeps the SOCIAL decimal exact', () => {
    expect(yoctoToSocial('0')).toBe('0');
    expect(yoctoToSocial(0n)).toBe('0');
    expect(yoctoToSocial('1000000000000000000')).toBe('1');
    expect(yoctoToSocial(1_000_000_000_000_000_000n)).toBe('1');
    expect(yoctoToSocial('1500000000000000000')).toBe('1.5');
    expect(yoctoToSocial(5_000)).toBe('0.000000000000005');
    expect(yoctoToSocial(null)).toBe('0');
    expect(yoctoToSocial(undefined)).toBe('0');
    expect(yoctoToSocial('')).toBe('0');
    expect(yoctoToSocial('not-a-number')).toBe('0');
  });

  it('rounds half-up from the digit string, not from a float', () => {
    // 1.004999999999999999 SOCIAL. parseFloat makes this 1.005 → 1.01.
    expect(formatSocialCompact('1004999999999999999')).toBe('1.00');
    expect(formatSocialCompact('1005000000000000000')).toBe('1.01');
    expect(formatSocialCompact(SOCIAL)).toBe('1.00');
    expect(formatSocialCompact(12n * SOCIAL)).toBe('12.00');
    expect(formatSocialCompact((108n * SOCIAL) / 10n)).toBe('10.80');

    // 1.00004 NEAR stays 1; 1.00005 half-up becomes 1.0001.
    expect(formatNearCompact((100004n * NEAR) / 100000n)).toBe('1');
    expect(formatNearCompact((100005n * NEAR) / 100000n)).toBe('1.0001');
    expect(formatNearCompact(NEAR)).toBe('1');
    expect(formatNearCompact((98n * NEAR) / 1000n)).toBe('0.098');
  });

  it('hides an amount that prints as zero', () => {
    expect(formatSocialCompact(0)).toBeNull();
    expect(formatSocialCompact(0n)).toBeNull();
    expect(formatSocialCompact('0')).toBeNull();
    expect(formatSocialCompact(5_000)).toBeNull();
    expect(formatSocialCompact('4999999999999999')).toBeNull();
    expect(formatSocialCompact(Number.NaN)).toBeNull();
    expect(formatNearCompact(0n)).toBeNull();
    expect(formatNearCompact('1')).toBeNull();
    expect(formatNearCompact((4n * NEAR) / 100000n)).toBeNull();
  });

  it('formats huge values that do not fit in a Number', () => {
    expect(formatSocialCompact(1_234n * SOCIAL)).toBe('1,234');
    expect(formatSocialCompact(1_500_000n * SOCIAL)).toBe('1.5M');
    expect(formatSocialCompact(12_500n * SOCIAL)).toBe('12.5K');
    expect(formatSocialCompact(10n ** 40n)).toBe('10000000000000000.0M');
    expect(formatNearCompact(1_500n * NEAR)).toBe('1,500');
    expect(formatNearCompact(1_000_000n * NEAR)).toBe('1.00M');
    expect(formatNearCompact(25_500n * NEAR)).toBe('25.50K');
    expect(formatNearCompact(10n ** 50n)).toBe('100000000000000000000.00M');
  });

  it('keeps a stringified yocto numeric exact', () => {
    const earned = JSON.parse(
      '{"totalEarned":"12400000000000000000000000"}'
    ) as { totalEarned: string };
    expect(earned.totalEarned).toBe('12400000000000000000000000');
    expect(yoctoToSocial(earned.totalEarned)).toBe('12400000');
    expect(formatSocialBoard(earned.totalEarned)).toBe('12.4M');
    expect(formatNearCompact(earned.totalEarned)).toBe('12.4');
  });

  it('accepts Hasura JSON numbers and rejects NaN and Infinity', () => {
    const earned = JSON.parse('{"totalEarned":1.24e25}') as {
      totalEarned: number;
    };
    const boost = JSON.parse('{"effectiveBoost":1.24e25}') as {
      effectiveBoost: number;
    };
    expect(typeof earned.totalEarned).toBe('number');
    expect(yoctoToSocial(1e18)).toBe('1');
    expect(yoctoToSocial(1_000_000_000_000_000_000)).toBe('1');
    expect(formatSocialCompact(1e18)).toBe('1.00');
    expect(formatSocialBoard(earned.totalEarned)).toBe('12.4M');
    expect(formatSocialBoard(boost.effectiveBoost)).toBe('12.4M');
    expect(formatSocialBoard(12e18)).toBe('12');
    expect(formatSocialBoard(2.2e20)).toBe('220');
    expect(formatSocialBoard(8.85e19)).toBe('88.5');
    expect(yoctoToSocial(Number.NaN)).toBe('0');
    expect(yoctoToSocial(Number.POSITIVE_INFINITY)).toBe('0');
    expect(formatSocialCompact(Number.POSITIVE_INFINITY)).toBeNull();
    expect(yoctoToNear('1000000000000000000000000')).toBe('1');
  });
});
