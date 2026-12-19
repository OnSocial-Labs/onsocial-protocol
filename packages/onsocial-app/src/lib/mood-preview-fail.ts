import { txToastError } from '@/lib/transaction-toast-copy';

/** Toast the hook reason. After a paid unlock, say the look still needs Save. */
export function moodPreviewFailMessage(opts: {
  error: string | null;
  ink: boolean;
  unlockedNeedsSave: boolean;
}): string {
  if (opts.ink) {
    return opts.error?.trim() || txToastError.inkSaveFailed;
  }
  if (opts.unlockedNeedsSave) {
    return txToastError.moodUnlockedSaveNeeded;
  }
  return opts.error?.trim() || txToastError.moodSaveFailed;
}
