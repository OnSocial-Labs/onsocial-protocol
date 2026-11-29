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
  setMediaFaceClaimCountReader,
  setNoteMediaFaceHistoryPop,
} from '@/lib/place-history';

const MEDIA_FACE_STATE_KEY = 'onsocialMediaFace';
const MEDIA_FACE_KEY_STATE = 'onsocialMediaFaceKey';

const claimed = new Set<string>();
/** Browser Back already popped the entry — release must not back again. */
let suppressReleaseBack = false;
/** Place is taking / keeping the history seat — drop claims without back(). */
let absorbReleaseBack = false;
/**
 * True only after this module pushState'd the media-face seat. Claim under a
 * place layer, or replace onto an already-flagged seat, must not history.back()
 * on release — that peels a real prior route (often a Drop) off the stack.
 */
let mediaFaceSeatPushed = false;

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
  if (historyHasMediaFace()) {
    nativeHistoryReplaceState(withMediaFaceHistoryState(id), currentHref());
    return;
  }
  // Push on top of a place layer when the face is the visual top, or on the
  // underlay when the place stack is empty. Never silently skip the seat.
  nativeHistoryPushState(withMediaFaceHistoryState(id), currentHref());
  mediaFaceSeatPushed = true;
}

/**
 * Browser / dock Back already moved history. Close the top face and skip the
 * matching release's `history.back()`.
 */
export function noteMediaFaceHistoryPop(): void {
  suppressReleaseBack = true;
  mediaFaceSeatPushed = false;
}

/** Place is about to write — clear claims without popping history. */
export function absorbMediaFaceHistoryClaims(): void {
  if (claimed.size === 0 && !mediaFaceSeatPushed) return;
  absorbReleaseBack = true;
  claimed.clear();
  mediaFaceSeatPushed = false;
}

setAbsorbMediaFaceOnPlaceTake(absorbMediaFaceHistoryClaims);
setMediaFaceClaimCountReader(() => claimed.size);
setNoteMediaFaceHistoryPop(noteMediaFaceHistoryPop);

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
   * Only back when this module pushState'd the seat — never peel a prior
   * Drop / App Router entry that merely still carried a leaked flag.
   */
  queueMicrotask(() => {
    if (claimed.has(id)) return;
    if (claimed.size > 0) return;
    if (!mediaFaceSeatPushed) return;
    if (historyHasPlaceLayer()) {
      mediaFaceSeatPushed = false;
      return;
    }
    if (!historyHasMediaFace()) {
      mediaFaceSeatPushed = false;
      return;
    }
    mediaFaceSeatPushed = false;
    window.history.back();
  });
}

/**
 * True when a media face owns the top of history. Place stack length is
 * ignored when the history top is a media-face seat (face over place).
 */
export function mediaFaceOwnsBack(placeStackLength: number): boolean {
  if (claimed.size === 0) return false;
  if (historyHasMediaFace()) return true;
  return placeStackLength === 0;
}

/** Test hook — claims must not leak between specs. */
export function clearMediaFaceHistoryClaimsForTests(): void {
  claimed.clear();
  suppressReleaseBack = false;
  absorbReleaseBack = false;
  mediaFaceSeatPushed = false;
}
