import { clearHiddenOwnedTokens } from '@/features/market/owned-token-hide';
import { clearActivityInboxSession } from '@/lib/activity-inbox-session';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { clearDiscoverListSession } from '@/lib/discover-list-session';
import { clearHomeFeedSession } from '@/lib/home-feed-session';
import { rebindUnscopedComposerThreadDrafts } from '@/lib/composer-thread-draft';
import { bindWriteDockDraftViewer } from '@/lib/os-write-dock';
import { clearGlobalPostEngagement } from '@/lib/post-engagement-global';
import { clearThreadSessionCache } from '@/lib/thread-session-cache';
import { bindScarceCollectionSavesViewer } from '@/lib/scarce-collection-saves-global';
import { clearGlobalViewerBlockState } from '@/lib/viewer-block-global';
import { clearGlobalViewerEndorsement } from '@/lib/viewer-endorsement-global';
import { clearGlobalViewerMuteState } from '@/lib/viewer-mute-global';
import { clearGlobalViewerStanding } from '@/lib/viewer-standing-global';
import { invalidateViewerCommittedMoodCache } from '@/hooks/use-viewer-wallet-mood-vars';
import { clearPersistedPublicProfileFaces } from '@/lib/public-profile-face-idb';
import '@/lib/public-profile-face-seed';
import { unbindWebPushDevice } from '@/lib/web-push-device';

/**
 * Drop in-memory client paint that belongs to the previous connected viewer.
 * Call when the wallet account changes or on disconnect. This browser's push
 * subscription goes with it, so the old account stops alerting here.
 *
 * Scarce collection saves also rebind from `useScarceCollectionSaves` when
 * `accountId` changes; this reset wins on switch/disconnect before that effect.
 */
let publicFacesClearedForSignOut = false;

export function resetViewerScopedClientState(input: {
  nextAccountId: string | null;
  previousAccountId?: string | null;
}): Promise<void> {
  const previous = input.previousAccountId?.trim().toLowerCase();
  const next = input.nextAccountId?.trim() || null;
  if (previous) {
    invalidateViewerCommittedMoodCache(input.previousAccountId!);
    if (previous !== input.nextAccountId?.trim().toLowerCase()) {
      void unbindWebPushDevice();
    }
  }
  clearViewerAppCaches();
  clearThreadSessionCache();
  clearHomeFeedSession();
  clearDiscoverListSession();
  clearHiddenOwnedTokens();
  clearActivityInboxSession();
  clearGlobalPostEngagement();
  clearGlobalViewerMuteState();
  clearGlobalViewerBlockState();
  clearGlobalViewerStanding();
  clearGlobalViewerEndorsement();
  bindScarceCollectionSavesViewer(input.nextAccountId);
  bindViewerScopedDrafts(input.nextAccountId);
  clearAppShellHtmlCache();
  if (previous && !next) {
    if (publicFacesClearedForSignOut) return Promise.resolve();
    publicFacesClearedForSignOut = true;
    return clearPersistedPublicProfileFaces().catch(() => undefined);
  }
  if (next || !previous) publicFacesClearedForSignOut = false;
  return Promise.resolve();
}

function clearAppShellHtmlCache(): void {
  if (typeof navigator === 'undefined') return;
  const worker = navigator.serviceWorker?.controller;
  worker?.postMessage({ type: 'onsocial-clear-html-navigations' });
}

/** Bind draft keys to this viewer and take any unscoped compose leftover with them. */
export function bindViewerScopedDrafts(accountId: string | null): void {
  bindWriteDockDraftViewer(accountId);
  rebindUnscopedComposerThreadDrafts(accountId);
}
