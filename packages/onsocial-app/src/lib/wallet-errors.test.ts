import { describe, expect, it } from 'vitest';
import { formatTxActionError } from './wallet-errors';

describe('formatTxActionError', () => {
  const fallback = 'Could not publish the drop.';

  it('keeps the contract reason without its panic prefix', () => {
    expect(
      formatTxActionError(
        new Error('Smart contract panicked: Supply must be positive'),
        fallback
      )
    ).toBe('Supply must be positive');
  });

  it('turns a dropped request into a network line', () => {
    expect(formatTxActionError(new Error('Failed to fetch'), fallback)).toBe(
      'Network error — try again in a moment.'
    );
  });

  it('falls back for blank or non-error causes', () => {
    expect(formatTxActionError(new Error('  '), fallback)).toBe(fallback);
    expect(formatTxActionError('boom', fallback)).toBe(fallback);
  });
});
