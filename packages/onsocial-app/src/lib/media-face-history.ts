/**
 * Media faces (video / photo / play-audio / listen) own a native History seat
 * that is not place depth. One Back closes the top face onto the underlay —
 * never about:blank, and never a place screen under a yielded face.
 */

import {
  historyHasPlaceLayer,
  nativeHistoryPushState,
  nativeHistoryReplaceState,
  noteHistorySeatKind,
  syncHistorySeatKindFromState,
  setAbsorbMediaFaceOnPlaceTake,
  setCloseTopMediaFaceUi,
  setMediaFaceClaimCountReader,
  setNoteMediaFaceHistoryPop,
  setExpectMediaFaceSeatPop,
} from '@/lib/place-history';
import { requestCloseTopOsMediaFace } from '@/lib/media-face-session';

const MEDIA_FACE_STATE_KEY = 'onsocialMediaFace';
const MEDIA_FACE_KEY_STATE = 'onsocialMediaFaceKey';

const claimed = new Set<string>();
/** Keys that pushState'd their own seat (nested Listen over cover). */
const seatPushedKeys = new Set<string>();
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

function readMediaFaceStateKey(): string | null {
  if (typeof window === 'undefined') return null;
  const state = window.history.state;
  if (!state || typeof state !== 'object') return null;
  const key = (state as { [MEDIA_FACE_KEY_STATE]?: unknown })[
    MEDIA_FACE_KEY_STATE
  ];
  return typeof key === 'string' && key.trim() ? key.trim() : null;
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
  delete base.osBackStack;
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
  absorbReleaseBack = false;
  claimed.add(id);
  if (historyHasMediaFace()) {
    const topKey = readMediaFaceStateKey();
    // Same key (Strict remount / restamp) — replace in place.
    if (topKey === id) {
      nativeHistoryReplaceState(withMediaFaceHistoryState(id), currentHref());
      noteHistorySeatKind('media');
      return;
    }
    // Nested face with a distinct key — own seat on top of the cover.
    nativeHistoryPushState(withMediaFaceHistoryState(id), currentHref());
    seatPushedKeys.add(id);
    noteHistorySeatKind('media');
    return;
  }
  // Push on top of a place layer when the face is the visual top, or on the
  // underlay when the place stack is empty.
  nativeHistoryPushState(withMediaFaceHistoryState(id), currentHref());
  seatPushedKeys.add(id);
  noteHistorySeatKind('media');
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
  const hadClaims = claimed.size > 0;
  claimed.clear();
  seatPushedKeys.clear();
  // Only arm when a mounted face may still run release for a cleared key.
  absorbReleaseBack = hadClaims;
}

setAbsorbMediaFaceOnPlaceTake(absorbMediaFaceHistoryClaims);
setMediaFaceClaimCountReader(() => claimed.size);
setNoteMediaFaceHistoryPop(noteMediaFaceHistoryPop);
setCloseTopMediaFaceUi(requestCloseTopOsMediaFace);

export function releaseMediaFaceHistory(key: string): void {
  if (typeof window === 'undefined') return;
  const id = key.trim();
  if (!id || !claimed.has(id)) return;
  claimed.delete(id);
  if (suppressReleaseBack) {
    suppressReleaseBack = false;
    seatPushedKeys.delete(id);
    if (claimed.size === 0) syncHistorySeatKindFromState();
    return;
  }
  if (absorbReleaseBack) {
    seatPushedKeys.delete(id);
    if (claimed.size === 0) absorbReleaseBack = false;
    return;
  }
  const ownedSeat = seatPushedKeys.has(id);
  /*
   * Strict Mode remount: cleanup releases then the effect re-claims. Defer
   * the history pop so a same-key re-claim cancels it.
   * Nested Listen peels its own seat even while the cover claim remains.
   */
  queueMicrotask(() => {
    if (claimed.has(id)) return;
    if (!ownedSeat) return;
    seatPushedKeys.delete(id);
    if (historyHasPlaceLayer()) return;
    if (!historyHasMediaFace()) return;
    // In-app peel onto a place must not run place onPop.
    setExpectMediaFaceSeatPop(true);
    window.history.back();
  });
}

/**
 * True when a media face owns the top of history (media flag on the current
 * entry). After browser Back has already peeled that entry, popstate closes
 * the face directly — it must not ask this predicate against the landing place.
 */
export function mediaFaceOwnsBack(placeStackLength: number): boolean {
  if (claimed.size === 0) return false;
  if (historyHasMediaFace()) return true;
  return placeStackLength === 0;
}

/** Test hook — claims must not leak between specs. */
export function clearMediaFaceHistoryClaimsForTests(): void {
  claimed.clear();
  seatPushedKeys.clear();
  suppressReleaseBack = false;
  absorbReleaseBack = false;
  setExpectMediaFaceSeatPop(false);
  noteHistorySeatKind('underlay');
}
