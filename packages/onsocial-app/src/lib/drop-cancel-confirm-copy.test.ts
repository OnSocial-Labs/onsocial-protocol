import { describe, expect, it } from 'vitest';
import {
  DROP_CANCEL_SHEET_COPY,
  dropCancelConfirmCopy,
} from './drop-cancel-confirm-copy';

describe('dropCancelConfirmCopy', () => {
  it('holds pool copy while a dollar quote is pending', () => {
    expect(
      dropCancelConfirmCopy({
        title: 'Show',
        refundableCount: 1,
        depositNearLabel: '0',
        claimDays: 90,
        poolPending: true,
      }).body
    ).toBe('Minting stops. This can’t be undone.');
  });

  it('softens zero-pool body and keeps funded claim copy', () => {
    expect(DROP_CANCEL_SHEET_COPY).toMatch(/Optionally fund/);
    expect(
      dropCancelConfirmCopy({
        title: 'Show',
        refundableCount: 1,
        depositNearLabel: '0',
        claimDays: 90,
      }).body
    ).toBe(
      'No refund pool (0 NEAR per ticket) for 1 refundable ticket. Minting stops. This can’t be undone.'
    );
    expect(
      dropCancelConfirmCopy({
        title: 'Show',
        refundableCount: 2,
        depositNearLabel: '3',
        claimDays: 90,
      }).body
    ).toBe(
      'You’ll attach 3 NEAR for 2 refundable tickets. Holders can claim within 90 days. Minting stops. This can’t be undone.'
    );
  });
});
