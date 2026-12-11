import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REFUND_CLAIM_DAYS,
  MIN_REFUND_CLAIM_DAYS,
  dropCancelApplyQuotedNear,
  dropCancelHasDollarAsk,
  dropCancelNearInputFromYocto,
  dropCancelNearSeedFromAsk,
  hasUnclaimedRefundPool,
  isRefundClaimWindowClosed,
  refundClaimDaysToNs,
  refundPoolDepositNearLabel,
  refundPoolDepositYocto,
  refundableTokenCount,
} from './drop-refund';

describe('refundableTokenCount', () => {
  it('subtracts fully redeemed from minted', () => {
    expect(refundableTokenCount(10, 3)).toBe(7);
    expect(refundableTokenCount(2, 5)).toBe(0);
    expect(refundableTokenCount(0, 0)).toBe(0);
  });
});

describe('refundClaimDaysToNs', () => {
  it('clamps to the contract minimum', () => {
    expect(refundClaimDaysToNs(1)).toBe(MIN_REFUND_CLAIM_DAYS * 86_400_000_000_000);
    expect(refundClaimDaysToNs(DEFAULT_REFUND_CLAIM_DAYS)).toBe(
      DEFAULT_REFUND_CLAIM_DAYS * 86_400_000_000_000
    );
  });
});

describe('refundPoolDepositYocto', () => {
  it('multiplies NEAR per token by refundable count', () => {
    expect(refundPoolDepositYocto('0.5', 2)).toBe(
      '1000000000000000000000000'
    );
    expect(refundPoolDepositYocto('1', 0)).toBe('0');
  });
});

describe('refundPoolDepositNearLabel', () => {
  it('formats the pool total for confirm copy', () => {
    expect(refundPoolDepositNearLabel('0.5', 2)).toBe('1');
  });
});

describe('refund window helpers', () => {
  it('detects closed windows and leftover pool', () => {
    expect(isRefundClaimWindowClosed(1_000, 2_000)).toBe(true);
    expect(isRefundClaimWindowClosed(3_000, 2_000)).toBe(false);
    expect(hasUnclaimedRefundPool('1')).toBe(true);
    expect(hasUnclaimedRefundPool('0')).toBe(false);
  });
});

describe('drop cancel NEAR seed', () => {
  it('seeds dollar asks at 0 so cancel-without-pool stays available', () => {
    expect(dropCancelHasDollarAsk('2500000')).toBe(true);
    expect(dropCancelHasDollarAsk(null)).toBe(false);
    expect(
      dropCancelNearSeedFromAsk({ priceNear: '0', usdE6: '2500000' })
    ).toBe('0');
    expect(dropCancelNearSeedFromAsk({ priceNear: '1.5', usdE6: null })).toBe(
      '1.5'
    );
    expect(dropCancelNearSeedFromAsk({ priceNear: null, usdE6: null })).toBe(
      '0'
    );
  });

  it('formats indicative yocto for the cancel AmountField', () => {
    expect(dropCancelNearInputFromYocto(0n)).toBe('');
    expect(dropCancelNearInputFromYocto(10n ** 24n)).toBe('1');
  });

  it('soft-applies a quote only while the field is pristine', () => {
    expect(
      dropCancelApplyQuotedNear({ pristine: true, quotedNear: '1.25' })
    ).toBe('1.25');
    expect(
      dropCancelApplyQuotedNear({ pristine: false, quotedNear: '1.25' })
    ).toBeNull();
    expect(
      dropCancelApplyQuotedNear({ pristine: true, quotedNear: '  ' })
    ).toBeNull();
  });
});
