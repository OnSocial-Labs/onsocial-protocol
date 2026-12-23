import { describe, expect, it } from 'vitest';
import { dropStartConfirmCopy } from '@/features/scarces/drop-start-confirm-sheet';

describe('dropStartConfirmCopy', () => {
  it('speaks publish once per phase, not start or list', () => {
    expect(dropStartConfirmCopy('review').title).toBe('Drop summary');
    expect(dropStartConfirmCopy('review').primaryLabel).toBe('Publish');
    expect(dropStartConfirmCopy('ready')).toEqual({
      title: 'Ready to publish',
      status: null,
      primaryLabel: 'Confirm in wallet',
    });
    expect(dropStartConfirmCopy('listing')).toEqual({
      title: 'Confirm in wallet',
      status: null,
      primaryLabel: 'Confirm in wallet',
    });
  });
});
