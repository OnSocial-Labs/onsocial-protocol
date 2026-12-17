import { clearActivityInboxSession } from '@/lib/activity-inbox-session';
import { clearHomeFeedSession } from '@/lib/home-feed-session';
import { bindScarceCollectionSavesViewer } from '@/lib/scarce-collection-saves-global';
import { invalidateViewerCommittedMoodCache } from '@/hooks/use-viewer-wallet-mood-vars';

/**
 * Drop in-memory client paint that belongs to the previous connected viewer.
 * Call when the wallet account changes or on disconnect — not on first connect.
 *
 * Scarce collection saves also rebind from `useScarceCollectionSaves` when
 * `accountId` changes; this reset wins on switch/disconnect before that effect.
 */
export function resetViewerScopedClientState(input: {
  nextAccountId: string | null;
  previousAccountId?: string | null;
}): void {
  if (input.previousAccountId?.trim()) {
    invalidateViewerCommittedMoodCache(input.previousAccountId);
  }
  clearHomeFeedSession();
  clearActivityInboxSession();
  bindScarceCollectionSavesViewer(input.nextAccountId);
}