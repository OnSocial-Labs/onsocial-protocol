/**
 * Media faces (video / photo / play-audio / listen) own a native History seat
 * that is not place depth. One Back closes the top face onto the underlay —
 * never about:blank, and never a place screen under a yielded face.
 */

import {
  historyHasPlaceLayer,
  nativeHistoryPushState,
  nativeHistoryReplaceState,
  setAbsorbMediaFaceOnPlaceTake,
} from '@/lib/place-history';

const MEDIA_FACE_STATE_KEY = 'onsocialMediaFace';
const MEDIA_FACE_KEY_STATE = 'onsocialMediaFaceKey';

const claimed = new Set<string>();
/** Browser Back already popped the entry — release must not back again. */
let suppressReleaseBack = false;
/** Place is taking / keeping the history seat — drop claims without back(). */
let absorbReleaseBack = false;

export function mediaFaceHistoryClaimCount(): number {
  return claimed.size;
}

export function mediaFaceHistoryHasClaim(key: string): boolean {
  return claimed.has(key);
}

export function historyHasMediaFace(): boolean {
  if (typeof window === 'undefined') return false;
  const state = window.history.state;
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as { [MEDIA_FACE_STATE_KEY]?: unknown })[MEDIA_FACE_STATE_KEY]
  );
}

function currentHref(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function withMediaFaceHistoryState(key: string): object {
  const prev = window.history.state;
  const base =
    prev && typeof prev === 'object' && !Array.isArray(prev)
      ? { ...(prev as Record<string, unknown>) }
      : {};
  delete base.onsocialPostLayer;
  delete base.onsocialPostLayerDepth;
  return {
    ...base,
    __NA: true,
    [MEDIA_FACE_STATE_KEY]: true,
    [MEDIA_FACE_KEY_STATE]: key,
  };
}

/** Open claim. Same URL is fine. Does not bump place-stack depth. */
export function claimMediaFaceHistory(key: string): void {
  if (typeof window === 'undefined') return;
  const id = key.trim();
  if (!id || claimed.has(id)) return;
  claimed.add(id);
  // Place already owns the top entry — stay under it without a twin push.
  if (historyHasPlaceLayer()) return;
  if (historyHasMediaFace()) {
    nativeHistoryReplaceState(withMediaFaceHistoryState(id), currentHref());
    return;
  }
  nativeHistoryPushState(withMediaFaceHistoryState(id), currentHref());
}

/**
 * Browser / dock Back already moved history. Close the top face and skip the
 * matching release's `history.back()`.
 */
export function noteMediaFaceHistoryPop(): void {
  suppressReleaseBack = true;
}

/** Place is about to write — clear claims without popping history. */
export function absorbMediaFaceHistoryClaims(): void {
  if (claimed.size === 0) return;
  absorbReleaseBack = true;
  claimed.clear();
}

setAbsorbMediaFaceOnPlaceTake(absorbMediaFaceHistoryClaims);

export function releaseMediaFaceHistory(key: string): void {
  if (typeof window === 'undefined') return;
  const id = key.trim();
  if (!id || !claimed.has(id)) return;
  claimed.delete(id);
  if (suppressReleaseBack) {
    suppressReleaseBack = false;
    return;
  }
  if (absorbReleaseBack) {
    if (claimed.size === 0) absorbReleaseBack = false;
    return;
  }
  /*
   * Strict Mode remount: cleanup releases then the effect re-claims. Defer
   * the history pop so a same-key re-claim cancels it. A key change on the
   * same open face re-claims under replace — do not back().
   */
  queueMicrotask(() => {
    if (claimed.has(id)) return;
    if (claimed.size > 0) return;
    if (historyHasPlaceLayer()) return;
    if (!historyHasMediaFace()) return;
    window.history.back();
  });
}

/** True when a media face owns the top Back and the place stack is empty. */
export function mediaFaceOwnsBack(placeStackLength: number): boolean {
  return placeStackLength === 0 && claimed.size > 0;
}

/** Test hook — claims must not leak between specs. */
export function clearMediaFaceHistoryClaimsForTests(): void {
  claimed.clear();
  suppressReleaseBack = false;
  absorbReleaseBack = false;
}
