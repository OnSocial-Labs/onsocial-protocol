import { describe, expect, it } from 'vitest';
import { moodPreviewFailMessage } from '@/lib/mood-preview-fail';
import { txToastError } from '@/lib/transaction-toast-copy';

describe('moodPreviewFailMessage', () => {
  it('uses the unlock or save reason when the hook has one', () => {
    expect(
      moodPreviewFailMessage({
        error:
          'Not enough SOCIAL in your wallet. This unlock costs 250 SOCIAL.',
        ink: false,
        unlockedNeedsSave: false,
      })
    ).toBe('Not enough SOCIAL in your wallet. This unlock costs 250 SOCIAL.');
  });

  it('falls back to the generic mood line when there is no reason', () => {
    expect(
      moodPreviewFailMessage({
        error: null,
        ink: false,
        unlockedNeedsSave: false,
      })
    ).toBe(txToastError.moodSaveFailed);
  });

  it('says the look is unlocked and still needs Save', () => {
    expect(
      moodPreviewFailMessage({
        error: 'Could not apply mood on-chain.',
        ink: false,
        unlockedNeedsSave: true,
      })
    ).toBe(txToastError.moodUnlockedSaveNeeded);
  });

  it('uses the ink reason on an ink fail', () => {
    expect(
      moodPreviewFailMessage({
        error: 'Could not reach OnSocial. Check your connection and try again.',
        ink: true,
        unlockedNeedsSave: false,
      })
    ).toBe('Could not reach OnSocial. Check your connection and try again.');
  });
});
