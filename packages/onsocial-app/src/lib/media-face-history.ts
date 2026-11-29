/**
 * Media faces (video / photo / play-audio / listen) are occupying screens on
 * the same native History writer as place layers. One Back closes the top
 * face onto the feed — never about:blank past the underlay.
 */

import {
  beginHistoryBack,
  getPlaceHistoryGuard,
  historyHasPlaceLayer,
  pushPlaceLayer,
  setPlaceHistoryTop,
} from '@/lib/place-history';

const claimed = new Set<string>();
/** Browser Back already popped the entry — release must not back again. */
let suppressReleaseBack = false;

export function mediaFaceHistoryClaimCount(): number {
  return claimed.size;
}

export function mediaFaceHistoryHasClaim(key: string): boolean {
  return claimed.has(key);
}

function currentHref(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** Open claim. Same URL is fine (feed Read / Discover articles pattern). */
export function claimMediaFaceHistory(key: string): void {
  if (typeof window === 'undefined') return;
  const id = key.trim();
  if (!id || claimed.has(id)) return;
  claimed.add(id);
  pushPlaceLayer(currentHref());
}

/**
 * Browser / dock Back already moved history. Close the top face and skip the
 * matching release's `history.back()`.
 */
export function noteMediaFaceHistoryPop(): void {
  suppressReleaseBack = true;
}

export function releaseMediaFaceHistory(key: string): void {
  if (typeof window === 'undefined') return;
  const id = key.trim();
  if (!id || !claimed.has(id)) return;
  claimed.delete(id);
  if (suppressReleaseBack) {
    suppressReleaseBack = false;
    const guard = getPlaceHistoryGuard();
    if (claimed.size === 0 && guard.depth > 0 && !historyHasPlaceLayer()) {
      setPlaceHistoryTop(null, 0);
    }
    return;
  }
  /*
   * Strict Mode remount: cleanup releases then the effect re-claims. Defer
   * the history pop so a same-key re-claim cancels it.
   */
  queueMicrotask(() => {
    if (claimed.has(id)) return;
    const guard = getPlaceHistoryGuard();
    const back = beginHistoryBack({
      depth: guard.depth,
      historyHasLayer: historyHasPlaceLayer(),
    });
    if (back.back) {
      window.history.back();
      return;
    }
    if (claimed.size === 0) {
      setPlaceHistoryTop(null, 0);
    }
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
}
