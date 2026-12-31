/**
 * One history writer for the place stack (posts, quotes, drops, Reads).
 * Native History only — App Router push remounts the underlay and kills the feed.
 * Each opened screen is its own entry. One Back closes only the top screen.
 * Pushes go through `History.prototype` so `browser-path` subscribers stay quiet.
 *
 * The top place entry is owned while depth > 0. Next App Router may
 * `replaceState` that entry (URL back to the underlay, place keys wiped).
 * Ownership reclaim restamps that same entry — never a second push.
 */

import {
  BACK_STACK_HISTORY_WRITE_EVENT,
  backStackLayerCount,
  consumeBackStackDummyDrop,
  ensureBackStackDummy,
  settleIdleBackStackDummy,
} from '@onsocial/ui';

const PLACE_LAYER_STATE_KEY = 'onsocialPostLayer';
const PLACE_LAYER_DEPTH_KEY = 'onsocialPostLayerDepth';
const PLACE_LAYER_GUARD_KEY = '__onsocialPostLayerPopGuard';

/** A `history.go` that never pops must not leave Back and opens stuck. */
export const PLACE_HISTORY_JUMP_TIMEOUT_MS = 1000;

export type OverlayHistoryOp = 'push' | 'replace' | 'none';

export type PlaceHistoryGuard = {
  /** Overlay entries above the underlay. 0 means this popstate is not ours. */
  depth: number;
  /**
   * Canonical href for the current top place entry. Foreign replaceState must
   * not leave a different URL or strip place keys while this is set.
   */
  topHref: string | null;
  onPop: () => void;
  /**
   * Dock / in-app Back. False when no screen is open or this call closed nothing,
   * so the caller can still leave the page.
   */
  closeTop: () => boolean;
  /** Close a menu or drawer above the screen. False when none is open. */
  closeDrawer?: () => boolean;
  /** Next popstate rewrites history. It is not a user Back. */
  suppressPops: number;
  /** `history.go` already sent for this jump and not yet popped. */
  issuedDelta: number;
  /** How far this jump has already moved. Callers still see the start depth. */
  consumedDelta: number;
  /** Latest requested move from the depth where this jump started. */
  wantedDelta: number;
  /** Runs once `wantedDelta` has landed. A newer rewrite replaces it. */
  afterJump: (() => void) | null;
  /** push/replace that arrived while a jump was in flight. */
  writesAfterJump: Array<() => void>;
  /** Clears a jump whose popstate never arrives. */
  jumpTimer: ReturnType<typeof setTimeout> | null;
};

/**
 * Same place seat when only the thread-focus `reply` query differs.
 * Talked about strips `?reply=` after open; that must not look foreign.
 */
export function placeHrefSameSeat(a: string, b: string): boolean {
  const normalize = (href: string) => {
    const hash = href.indexOf('#');
    const base = hash === -1 ? href : href.slice(0, hash);
    const q = base.indexOf('?');
    const path = q === -1 ? base : base.slice(0, q);
    const params = new URLSearchParams(q === -1 ? '' : base.slice(q + 1));
    params.delete('reply');
    const qs = params.toString();
    return qs ? `${path}?${qs}` : path;
  };
  return normalize(a) === normalize(b);
}

/**
 * True when Next wiped our keys / depth on the entry we still own.
 * Never rewrite a foreign soft-nav (path or query) back onto this seat —
 * e.g. Discover `?q=harbor` must not be restamped to `?q=night`.
 */
export function topPlaceEntryNeedsReclaim(input: {
  depth: number;
  topHref: string | null;
  currentUrl: string;
  hasLayer: boolean;
  storedDepth: number;
}): boolean {
  if (input.depth <= 0 || !input.topHref) return false;
  // Foreign URL (with or without leftover keys) — caller abandons ownership.
  // Focus-query-only drift is the same seat (handled in reclaimTopPlaceEntry).
  if (input.currentUrl !== input.topHref) return false;
  // Same URL, keys gone — restamp place keys.
  if (!input.hasLayer) return true;
  return input.storedDepth !== input.depth;
}

type GuardWindow = Window & {
  [PLACE_LAYER_GUARD_KEY]?: PlaceHistoryGuard;
};

/** Place writers set this so ownership reclaim does not re-enter. */
let placeHistoryWriteDepth = 0;
let ownershipPatched = false;

/**
 * Kind of the current history top. Popstate decides by the *peeled* kind
 * (this value before the pop), not by whether the landing still has a media flag.
 */
export type HistorySeatKind = 'underlay' | 'place' | 'media';
let topSeatKind: HistorySeatKind = 'underlay';

export function noteHistorySeatKind(kind: HistorySeatKind): void {
  topSeatKind = kind;
}

export function readHistorySeatKind(): HistorySeatKind {
  return topSeatKind;
}

/** Sync kind from the live history entry (after release or foreign nav). */
export function syncHistorySeatKindFromState(): void {
  if (typeof window === 'undefined') return;
  topSeatKind = seatKindFromState(window.history.state);
}

function seatKindFromState(state: unknown): HistorySeatKind {
  if (!state || typeof state !== 'object') return 'underlay';
  const s = state as Record<string, unknown>;
  if (s.onsocialMediaFace) return 'media';
  if (s[PLACE_LAYER_STATE_KEY]) return 'place';
  return 'underlay';
}

function beginPlaceHistoryWrite(): void {
  placeHistoryWriteDepth += 1;
}

function endPlaceHistoryWrite(): void {
  placeHistoryWriteDepth = Math.max(0, placeHistoryWriteDepth - 1);
}

function currentBrowserHref(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Restamp the current history entry when Next clobbered our place keys.
 * Same entry — replaceState only. Never push a twin. Never rewrite a
 * foreign route; drop ownership instead so the next Back leaves cleanly.
 */
export function reclaimTopPlaceEntry(): boolean {
  if (typeof window === 'undefined') return false;
  if (placeHistoryWriteDepth > 0) return false;
  const guard = getPlaceHistoryGuard();
  const topHref = guard.topHref;
  if (!topHref || guard.depth <= 0) return false;
  const currentUrl = currentBrowserHref();
  const hasLayer = historyHasPlaceLayer();
  // Talked about / feed confirm strip `?reply=` on this seat. Adopt the
  // live URL and keep ownership — never abandon (that pushed a twin entry
  // on the next replacePlaceLayer and left Back on the ?reply= URL).
  if (currentUrl !== topHref && placeHrefSameSeat(currentUrl, topHref)) {
    beginPlaceHistoryWrite();
    try {
      nativeHistoryReplaceState(
        withPlaceLayerHistoryState(guard.depth),
        currentUrl
      );
    } finally {
      endPlaceHistoryWrite();
    }
    noteTopPlaceHref(currentUrl, guard.depth);
    topSeatKind = 'place';
    return true;
  }

  if (
    !topPlaceEntryNeedsReclaim({
      depth: guard.depth,
      topHref,
      currentUrl,
      hasLayer,
      storedDepth: readPlaceLayerDepth(),
    })
  ) {
    // Foreign soft-nav owns the entry (keys may still be present). Drop
    // ownership and strip place keys so Back does not stay trapped.
    if (currentUrl !== topHref) {
      guard.depth = 0;
      guard.topHref = null;
      if (hasLayer) {
        beginPlaceHistoryWrite();
        try {
          nativeHistoryReplaceState(
            withoutPlaceLayerHistoryState(),
            currentUrl
          );
        } finally {
          endPlaceHistoryWrite();
        }
      }
      // Still sitting on the place-pushed entry (catalog soft-nav). Keep
      // seat kind so close/Back peels it instead of writing onto it.
      topSeatKind = 'place';
    }
    return false;
  }
  beginPlaceHistoryWrite();
  try {
    nativeHistoryReplaceState(withPlaceLayerHistoryState(guard.depth), topHref);
  } finally {
    endPlaceHistoryWrite();
  }
  // Foreign replace synced kind from the keyless entry (underlay). This seat
  // is ours again — Back must peel it as place, not fall through to routing.
  topSeatKind = 'place';
  return true;
}

/** The entry on top before the next pop, so a drawer Back can restore it. */
let heldEntry: { state: unknown; href: string } | null = null;
const appHistoryListeners = new Set<() => void>();

function noteAppHistoryChange(): void {
  for (const listener of appHistoryListeners) listener();
}

/** One history owner notifies surfaces that only need the live URL. */
export function subscribeAppHistory(listener: () => void): () => void {
  if (typeof window !== 'undefined') getPlaceHistoryGuard();
  appHistoryListeners.add(listener);
  return () => {
    appHistoryListeners.delete(listener);
  };
}

function holdCurrentEntry(): void {
  if (typeof window === 'undefined' || !window.history || !window.location) {
    return;
  }
  heldEntry = {
    state: window.history.state,
    href: `${currentBrowserHref()}${window.location.hash ?? ''}`,
  };
  noteAppHistoryChange();
}

function wrapHistoryReplace(
  target: History,
  original: History['replaceState']
): void {
  target.replaceState = function patchedPlaceReplaceState(
    data: unknown,
    unused: string,
    url?: string | URL | null
  ) {
    const result = original.call(this, data, unused, url);
    if (placeHistoryWriteDepth === 0) {
      // Sync from the new entry first. Reclaim may then mark 'place' when it
      // abandons a soft-nav on a seat we still owe a peel (catalog query).
      topSeatKind = seatKindFromState(window.history.state);
      reclaimTopPlaceEntry();
    }
    holdCurrentEntry();
    noteAppHistoryChange();
    return result;
  };
}

function wrapHistoryPush(
  target: History,
  original: History['pushState']
): void {
  target.pushState = function patchedPlacePushState(
    data: unknown,
    unused: string,
    url?: string | URL | null
  ) {
    const result = original.call(this, data, unused, url);
    // Foreign App Router push (profile Link, etc.) — sync seat kind from
    // the new entry so a later Back is not mistaken for a media peel.
    if (placeHistoryWriteDepth === 0) {
      topSeatKind = seatKindFromState(window.history.state);
    }
    holdCurrentEntry();
    noteAppHistoryChange();
    return result;
  };
}

/**
 * Own the top entry across both `History.prototype` and the instance method
 * Next / `browser-path` call. Place writes skip reclaim via write depth.
 */
function ensurePlaceOwnershipPatch(): void {
  if (ownershipPatched || typeof window === 'undefined') return;
  if (typeof History === 'undefined' || !History.prototype?.replaceState) {
    return;
  }
  ownershipPatched = true;
  const proto = History.prototype;
  wrapHistoryReplace(proto, proto.replaceState);
  if (typeof proto.pushState === 'function') {
    wrapHistoryPush(proto, proto.pushState);
  }
  const instanceReplace = window.history.replaceState;
  if (
    typeof instanceReplace === 'function' &&
    instanceReplace !== proto.replaceState
  ) {
    wrapHistoryReplace(window.history, instanceReplace.bind(window.history));
  }
  const instancePush = window.history.pushState;
  if (typeof instancePush === 'function' && instancePush !== proto.pushState) {
    wrapHistoryPush(window.history, instancePush.bind(window.history));
  }
}

/** Point ownership at the live top place entry (or clear when depth is 0). */
export function setPlaceHistoryTop(href: string | null, depth: number): void {
  const guard = getPlaceHistoryGuard();
  guard.depth = depth;
  guard.topHref = depth > 0 ? href : null;
  if (depth > 0) {
    topSeatKind = 'place';
    return;
  }
  if (typeof window === 'undefined') {
    topSeatKind = 'underlay';
    return;
  }
  const kind = seatKindFromState(window.history.state);
  // Depth 0 means we no longer own a place seat. A leftover place flag on
  // the current entry is orphaned (stack already dropped; App Router may
  // still replace). Do not keep 'place' — that would swallow the next Back.
  // Reclaim-abandon keeps 'place' on its own path for catalog peel.
  topSeatKind = kind === 'place' ? 'underlay' : kind;
}

function noteTopPlaceHref(href: string, depth: number): void {
  setPlaceHistoryTop(href, depth);
}

export function getPlaceHistoryGuard(): PlaceHistoryGuard {
  ensurePlaceOwnershipPatch();
  const w = window as GuardWindow;
  let guard = w[PLACE_LAYER_GUARD_KEY];
  if (!guard) {
    guard = {
      depth: 0,
      topHref: null,
      onPop: () => {},
      closeTop: () => false,
      suppressPops: 0,
      issuedDelta: 0,
      consumedDelta: 0,
      wantedDelta: 0,
      afterJump: null,
      writesAfterJump: [],
      jumpTimer: null,
    };
    w[PLACE_LAYER_GUARD_KEY] = guard;
    holdCurrentEntry();
    window.addEventListener(BACK_STACK_HISTORY_WRITE_EVENT, () => {
      holdCurrentEntry();
    });
    window.addEventListener(
      'popstate',
      (event) => {
        const before = heldEntry;
        holdCurrentEntry();
        noteAppHistoryChange();
        if (guard!.suppressPops > 0) {
          event.stopImmediatePropagation();
          event.stopPropagation();
          guard!.suppressPops -= 1;
          if (guard!.suppressPops === 0) {
            clearPlaceJumpTimer(guard!);
            settlePlaceHistoryPop(guard!);
          }
          return;
        }
        /*
         * After Back, event.state is the landing entry.
         * In-app face close already dismissed the UI and only needs the peel
         * swallowed — never onPop the place underneath.
         */
        if (expectMediaFaceSeatPop) {
          expectMediaFaceSeatPop = false;
          topSeatKind = seatKindFromState(event.state);
          event.stopImmediatePropagation();
          event.stopPropagation();
          return;
        }
        // An open menu or drawer takes this Back; the screen stays put.
        if (before && guard!.closeDrawer?.()) {
          event.stopImmediatePropagation();
          event.stopPropagation();
          const state =
            before.state && typeof before.state === 'object'
              ? before.state
              : { __NA: true };
          nativeHistoryPushState(state, before.href);
          holdCurrentEntry();
          return;
        }
        // UI close already dropped the drawer. Popping its dummy entry must
        // not close the post underneath. Browser Back still has to reach the
        // sheet stack. A close that already dropped the dummy must not reach
        // the App Router, or the page under the sheet remounts unlocked.
        if (before && placeSheetDummyPeel(before.state, event.state)) {
          if (consumeBackStackDummyDrop()) {
            event.stopImmediatePropagation();
            event.stopPropagation();
            return;
          }
          // The overlay already closed and its dummy was still the top seat.
          // This Back belongs to the place underneath, so pop that seat too.
          if (backStackLayerCount() === 0 && guard!.depth > 0) {
            event.stopImmediatePropagation();
            event.stopPropagation();
            window.history.back();
          }
          return;
        }
        // Mint and other hug sheets copy the place seat. If that copy lost
        // the place keys, popping it must still leave the drop open.
        if (
          before &&
          backStackDummyLive(before.state) &&
          !backStackDummyLive(event.state) &&
          guard!.depth > 0 &&
          before.href.split('#')[0] === currentBrowserHref()
        ) {
          if (consumeBackStackDummyDrop()) {
            event.stopImmediatePropagation();
            event.stopPropagation();
            return;
          }
          if (backStackLayerCount() === 0) {
            event.stopImmediatePropagation();
            event.stopPropagation();
            window.history.back();
          }
          return;
        }
        /*
         * Decide by the peeled seat, not the landing's media flag.
         * Media peel → close that face only. Place peel → onPop the place
         * even when a yielded face claim is still live underneath.
         */
        const peeled = topSeatKind;
        topSeatKind = seatKindFromState(event.state);
        /*
         * Media peel only when a face still claims. A stale 'media' kind
         * after App Router push (or a released face) must not swallow Back.
         */
        if (peeled === 'media' && readMediaFaceClaimCount() > 0) {
          noteMediaFacePop?.();
          closeTopMediaFaceUi?.();
          event.stopImmediatePropagation();
          event.stopPropagation();
          return;
        }
        /*
         * Live place ownership, or an abandoned place seat we still owe a
         * peel for (catalog soft-nav). Depth may already be 0.
         * Underlay / App Router peel: leave a parked hop stack alone —
         * never closeTop a reader that is waiting for restore, and never
         * swallow routing when peeled 'place' was only a leftover flag.
         */
        if (guard!.depth > 0 || peeled === 'place') {
          event.stopImmediatePropagation();
          event.stopPropagation();
          guard!.onPop();
          return;
        }
      },
      true
    );
  }
  return guard;
}

/** In-app Back closes one open place screen. False when nothing was open or closed. */
export function closePlaceLayerIfOpen(): boolean {
  if (typeof window === 'undefined') return false;
  const guard = getPlaceHistoryGuard();
  if (guard.closeDrawer?.()) return true;
  return guard.closeTop();
}

export function nativeHistoryPushState(state: object, url: string): void {
  beginPlaceHistoryWrite();
  try {
    History.prototype.pushState.call(window.history, state, '', url);
  } finally {
    endPlaceHistoryWrite();
    holdCurrentEntry();
    noteAppHistoryChange();
  }
}

export function nativeHistoryReplaceState(state: object, url: string): void {
  beginPlaceHistoryWrite();
  try {
    History.prototype.replaceState.call(window.history, state, '', url);
  } finally {
    endPlaceHistoryWrite();
    holdCurrentEntry();
    noteAppHistoryChange();
  }
}

export function historyHasPlaceLayer(): boolean {
  if (typeof window === 'undefined') return false;
  return historyStateHasPlaceLayer(window.history.state);
}

function historyStateHasPlaceLayer(state: unknown): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as { [PLACE_LAYER_STATE_KEY]?: unknown })[PLACE_LAYER_STATE_KEY]
  );
}

function historyStateHasMediaFace(state: unknown): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as { onsocialMediaFace?: unknown }).onsocialMediaFace
  );
}

/** Same key the Back stack writes on its dummy history entry. */
const BACK_STACK_HISTORY_KEY = 'osBackStack';

function backStackDummyLive(state: unknown): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as Record<string, unknown>)[BACK_STACK_HISTORY_KEY]
  );
}

/**
 * Closing a nested sheet pops its dummy entry. That peel is not Back on the
 * post or the media face when the landing entry is still that occupying seat.
 */
export function placeSheetDummyPeel(
  before: unknown,
  landing: unknown
): boolean {
  if (!backStackDummyLive(before)) return false;
  if (backStackDummyLive(landing)) return false;
  return (
    historyStateHasPlaceLayer(landing) || historyStateHasMediaFace(landing)
  );
}

export function readPlaceLayerDepth(): number {
  if (!historyHasPlaceLayer()) return 0;
  const state = window.history.state as {
    [PLACE_LAYER_DEPTH_KEY]?: unknown;
  };
  const depth = state[PLACE_LAYER_DEPTH_KEY];
  return typeof depth === 'number' && depth > 0 ? depth : 1;
}

export function withPlaceLayerHistoryState(depth: number): object {
  const prev = typeof window === 'undefined' ? null : window.history.state;
  const base =
    prev && typeof prev === 'object' && !Array.isArray(prev)
      ? { ...(prev as Record<string, unknown>) }
      : {};
  // Place owns this seat — never keep a media-face flag that would make a
  // later face release history.back() into a prior drop route.
  delete base.onsocialMediaFace;
  delete base.onsocialMediaFaceKey;
  delete base[BACK_STACK_HISTORY_KEY];
  return {
    ...base,
    // Next popstate hard-reloads when __NA is missing. Overlay entries copy
    // the underlay tree and never own a real App Router page.
    __NA: true,
    [PLACE_LAYER_STATE_KEY]: true,
    [PLACE_LAYER_DEPTH_KEY]: depth,
  };
}

export function withoutPlaceLayerHistoryState(): object {
  const prev = typeof window === 'undefined' ? null : window.history.state;
  const base =
    prev && typeof prev === 'object' && !Array.isArray(prev)
      ? { ...(prev as Record<string, unknown>) }
      : {};
  delete base[PLACE_LAYER_STATE_KEY];
  delete base[PLACE_LAYER_DEPTH_KEY];
  delete base.onsocialMediaFace;
  delete base.onsocialMediaFaceKey;
  return base;
}

/**
 * Mounted trail is parent + top (and optional Read host under them).
 * Push when the stack grows, slide when the parked parent changes
 * (including a same-length window that drops a middle post), replace when
 * only the top URL changes.
 */
export function placeHistoryOpForTrail(input: {
  prevLength: number;
  nextLength: number;
  parentChanged: boolean;
}): 'push' | 'slide' | 'replace' {
  if (input.nextLength > input.prevLength) return 'push';
  if (input.nextLength >= 2 && input.parentChanged) return 'slide';
  return 'replace';
}

/**
 * Seats to peel before a profile hop. A media face on top hides the place
 * keys, so place depth alone would leave the overlay URL under the profile
 * and Back would open that URL as a real page.
 */
export function occupyingHopBackSteps(input: {
  placeDepth: number;
  mountedPlaces: number;
  mediaOnTop: boolean;
  mediaSeats: number;
}): number {
  const places =
    input.placeDepth > 0
      ? input.placeDepth
      : input.mediaOnTop
        ? Math.max(input.mountedPlaces, 0)
        : 0;
  const media = input.mediaOnTop ? Math.max(1, input.mediaSeats) : 0;
  return places + media;
}

/**
 * After a profile / post hop stepped history to the underlay, push one
 * entry per still-mounted screen so Back peels one screen at a time.
 */
export function restorePlaceStackHistory(hrefs: readonly string[]): void {
  if (typeof window === 'undefined' || hrefs.length === 0) return;
  for (let index = 0; index < hrefs.length; index += 1) {
    const href = hrefs[index];
    if (!href) continue;
    pushPlaceLayerAt(href, index + 1);
  }
}

function deferPlaceWrite(run: () => void): boolean {
  const guard = getPlaceHistoryGuard();
  if (guard.suppressPops <= 0) return false;
  guard.writesAfterJump.push(run);
  return true;
}

/** Optional hooks from media-face-history (avoids an import cycle). */
let absorbMediaFaceOnPlaceTake: (() => void) | null = null;
let readMediaFaceClaimCount: () => number = () => 0;
let noteMediaFacePop: (() => void) | null = null;
let closeTopMediaFaceUi: (() => boolean) | null = null;
/** In-app face release already closed the UI; the next pop only peels history. */
let expectMediaFaceSeatPop = false;

export function setAbsorbMediaFaceOnPlaceTake(fn: (() => void) | null): void {
  absorbMediaFaceOnPlaceTake = fn;
}

export function setMediaFaceClaimCountReader(fn: () => number): void {
  readMediaFaceClaimCount = fn;
}

export function setNoteMediaFaceHistoryPop(fn: (() => void) | null): void {
  noteMediaFacePop = fn;
}

export function setCloseTopMediaFaceUi(fn: (() => boolean) | null): void {
  closeTopMediaFaceUi = fn;
}

export function setExpectMediaFaceSeatPop(next: boolean): void {
  expectMediaFaceSeatPop = next;
}

export function pushPlaceLayer(href: string): void {
  if (deferPlaceWrite(() => pushPlaceLayer(href))) return;
  const guard = getPlaceHistoryGuard();
  const mediaOnTop =
    typeof window !== 'undefined' &&
    window.history.state &&
    typeof window.history.state === 'object' &&
    Boolean(
      (window.history.state as { onsocialMediaFace?: unknown })
        .onsocialMediaFace
    );
  /*
   * Contract: place above a face closes first; the face keeps its entry
   * underneath. Push on top while claims are live. Convert (replace) only
   * when the face already released and left an orphan media flag.
   */
  if (guard.depth <= 0 && mediaOnTop && readMediaFaceClaimCount() === 0) {
    absorbMediaFaceOnPlaceTake?.();
    nativeHistoryReplaceState(withPlaceLayerHistoryState(1), href);
    noteTopPlaceHref(href, 1);
    return;
  }
  const next = guard.depth + 1;
  // The dummy seat becomes this place. A leftover dummy would sit under the
  // place and eat the Back that should close it. A sheet that is still open
  // — including one React has not unregistered yet — gets its seat back on
  // top so Back still closes that sheet first.
  if (
    typeof window !== 'undefined' &&
    backStackDummyLive(window.history.state)
  ) {
    nativeHistoryReplaceState(withPlaceLayerHistoryState(next), href);
    noteTopPlaceHref(href, next);
    if (backStackLayerCount() > 0) ensureBackStackDummy();
    return;
  }
  nativeHistoryPushState(withPlaceLayerHistoryState(next), href);
  noteTopPlaceHref(href, next);
}

export function replacePlaceLayer(href: string): void {
  if (deferPlaceWrite(() => replacePlaceLayer(href))) return;
  const guard = getPlaceHistoryGuard();
  if (guard.depth <= 0) {
    pushPlaceLayer(href);
    return;
  }
  const current = currentBrowserHref();
  if (current !== href || !historyHasPlaceLayer()) {
    nativeHistoryReplaceState(withPlaceLayerHistoryState(guard.depth), href);
  }
  noteTopPlaceHref(href, guard.depth);
}

/** Push an overlay entry at an exact depth. Waits out an in-flight jump. */
export function pushPlaceLayerAt(href: string, depth: number): void {
  if (deferPlaceWrite(() => pushPlaceLayerAt(href, depth))) return;
  getPlaceHistoryGuard();
  if (
    typeof window !== 'undefined' &&
    backStackDummyLive(window.history.state)
  ) {
    nativeHistoryReplaceState(withPlaceLayerHistoryState(depth), href);
    noteTopPlaceHref(href, depth);
    if (backStackLayerCount() > 0) ensureBackStackDummy();
    return;
  }
  nativeHistoryPushState(withPlaceLayerHistoryState(depth), href);
  noteTopPlaceHref(href, depth);
}

/** Relabel the current overlay entry at an exact depth. Waits out an in-flight jump. */
export function replacePlaceLayerAt(href: string, depth: number): void {
  if (deferPlaceWrite(() => replacePlaceLayerAt(href, depth))) return;
  nativeHistoryReplaceState(withPlaceLayerHistoryState(depth), href);
  noteTopPlaceHref(href, depth);
}

/** Remember overlay depth. Waits out an in-flight jump so a later go uses the landing depth. */
export function setPlaceLayerDepth(depth: number): void {
  if (deferPlaceWrite(() => setPlaceLayerDepth(depth))) return;
  const guard = getPlaceHistoryGuard();
  guard.depth = depth;
  if (depth <= 0) guard.topHref = null;
}

/** Drop the overlay flag and return history to the underlay. Waits out an in-flight jump. */
export function clearPlaceLayer(href: string): void {
  if (deferPlaceWrite(() => clearPlaceLayer(href))) return;
  const guard = getPlaceHistoryGuard();
  nativeHistoryReplaceState(withoutPlaceLayerHistoryState(), href);
  guard.depth = 0;
  guard.topHref = null;
  topSeatKind = seatKindFromState(window.history.state);
}

function clearPlaceJumpTimer(guard: PlaceHistoryGuard): void {
  if (guard.jumpTimer == null) return;
  clearTimeout(guard.jumpTimer);
  guard.jumpTimer = null;
}

function armPlaceJumpTimer(guard: PlaceHistoryGuard): void {
  clearPlaceJumpTimer(guard);
  guard.jumpTimer = setTimeout(() => {
    guard.jumpTimer = null;
    if (guard.suppressPops <= 0) return;
    guard.suppressPops = 0;
    guard.issuedDelta = 0;
    guard.consumedDelta = 0;
    finishPlaceHistoryJump(guard);
  }, PLACE_HISTORY_JUMP_TIMEOUT_MS);
}

/**
 * Steps we can actually pop. Overlay depth is the stack we pushed.
 * `seatCount` covers reclaim-abandoned stacks (depth 0, seats still there).
 * `history.length` stops a reload or deep link from going past the session.
 * Null means this environment did not say, so the caller's delta stands.
 */
function overlayBackCeiling(depth: number, seatCount?: number): number | null {
  const length = window.history.length;
  const fromSession =
    typeof length === 'number' && length >= 1 ? Math.max(length - 1, 0) : null;
  const owed =
    seatCount != null && seatCount > 0 ? seatCount : depth > 0 ? depth : null;
  if (fromSession == null) return owed;
  if (owed == null) return fromSession;
  return Math.min(fromSession, owed);
}

/**
 * Finish a jump, then run push/replace that waited for the landing entry.
 * If `apply` starts another jump, those writes wait for that one too.
 */
function finishPlaceHistoryJump(guard: PlaceHistoryGuard): void {
  clearPlaceJumpTimer(guard);
  const apply = guard.afterJump;
  const queued = guard.writesAfterJump.splice(0);
  guard.afterJump = null;
  guard.wantedDelta = 0;
  guard.consumedDelta = 0;
  guard.issuedDelta = 0;
  apply?.();
  if (guard.suppressPops > 0) {
    guard.writesAfterJump.push(...queued);
    return;
  }
  for (const run of queued) run();
}

/** One pop of an in-flight `history.go`. Issue whatever distance is still owed. */
function settlePlaceHistoryPop(guard: PlaceHistoryGuard): void {
  guard.consumedDelta += guard.issuedDelta;
  guard.issuedDelta = 0;
  const rest = guard.wantedDelta - guard.consumedDelta;
  const continueJump =
    rest !== 0 &&
    Math.sign(rest) === Math.sign(guard.wantedDelta) &&
    Math.abs(guard.consumedDelta) < Math.abs(guard.wantedDelta);
  if (continueJump) {
    guard.issuedDelta = rest;
    guard.suppressPops = 1;
    armPlaceJumpTimer(guard);
    window.history.go(rest);
    return;
  }
  finishPlaceHistoryJump(guard);
}

/**
 * Buried place-entry close (catalog list under essay, etc.).
 * Always jump when `steps > 0` — including after reclaim abandoned ownership
 * (depth 0, keys gone). Returns false only when there is nothing to peel.
 */
export function scheduleBuriedPlaceClose(
  steps: number,
  seatCount: number,
  apply: () => void
): boolean {
  if (steps <= 0) return false;
  schedulePlaceHistoryGo(-steps, apply, seatCount);
  return true;
}

/**
 * One in-flight `history.go`. A later rewrite replaces the apply step.
 * A longer jump in the same direction is issued when this pop lands —
 * a second `go` from the same entry would walk past the underlay.
 * push/replace wait until the full jump has landed so they label that entry.
 * `seatCount` is the mounted place seats when depth was abandoned (catalog).
 */
export function schedulePlaceHistoryGo(
  delta: number,
  apply: () => void,
  seatCount?: number
): void {
  settleIdleBackStackDummy();
  const guard = getPlaceHistoryGuard();
  const ceiling = overlayBackCeiling(guard.depth, seatCount);
  const capped =
    delta < 0 && ceiling != null ? Math.max(delta, -ceiling) : delta;
  guard.afterJump = apply;
  guard.wantedDelta = capped;
  if (guard.suppressPops > 0) return;
  if (capped === 0) {
    finishPlaceHistoryJump(guard);
    return;
  }
  guard.consumedDelta = 0;
  guard.issuedDelta = capped;
  guard.suppressPops = 1;
  armPlaceJumpTimer(guard);
  window.history.go(capped);
}

/**
 * History depth matches the mounted stack. Extra entries pop once
 * (`history.go`) without `onPop`, then the landing entry takes `href`.
 */
export function alignPlaceHistory(nextDepth: number, href: string): void {
  const guard = getPlaceHistoryGuard();
  if (nextDepth <= 0) {
    const extra = guard.depth;
    if (extra > 0) {
      schedulePlaceHistoryGo(-extra, () => {
        setPlaceHistoryTop(null, 0);
      });
      return;
    }
    setPlaceHistoryTop(null, 0);
    return;
  }
  if (guard.depth <= 0) {
    pushPlaceLayer(href);
    return;
  }
  const delta = guard.depth - nextDepth;
  if (delta > 0) {
    schedulePlaceHistoryGo(-delta, () => {
      nativeHistoryReplaceState(withPlaceLayerHistoryState(nextDepth), href);
      noteTopPlaceHref(href, nextDepth);
    });
    return;
  }
  if (delta < 0) {
    pushPlaceLayer(href);
    return;
  }
  replacePlaceLayer(href);
}

/**
 * Parked parent changed. Pop the old top, relabel the parent seat at its
 * real depth (keeps a Read host under a two-post window), then push top.
 */
export function slidePlaceHistory(parentHref: string, topHref: string): void {
  const guard = getPlaceHistoryGuard();
  if (guard.depth < 2) {
    pushPlaceLayer(topHref);
    return;
  }
  const parentDepth = guard.depth - 1;
  schedulePlaceHistoryGo(-1, () => {
    nativeHistoryReplaceState(
      withPlaceLayerHistoryState(parentDepth),
      parentHref
    );
    noteTopPlaceHref(parentHref, parentDepth);
    pushPlaceLayer(topHref);
  });
}

export function applyPlaceTrailHistory(input: {
  prevLength: number;
  nextLength: number;
  parentChanged: boolean;
  parentHref: string;
  topHref: string;
}): void {
  const op = placeHistoryOpForTrail(input);
  if (op === 'push') {
    pushPlaceLayer(input.topHref);
    return;
  }
  if (op === 'slide') {
    slidePlaceHistory(input.parentHref, input.topHref);
    return;
  }
  replacePlaceLayer(input.topHref);
}

/**
 * History for a layer opened while another is still closing.
 * The Back may already have popped the overlay entry, or that pop may still
 * be queued. The canonical href keeps its query (`?tab=`, `?t=`).
 */
export function withoutClosingLayer<T extends { id: string }>(
  stack: readonly T[],
  closingId: string | null
): T[] {
  if (!closingId) return stack as T[];
  let removed = false;
  const live: T[] = [];
  for (const entry of stack) {
    if (entry.id === closingId) {
      removed = true;
      continue;
    }
    live.push(entry);
  }
  return removed ? live : (stack as T[]);
}

export function repairClosingLayerHistory(input: {
  canonical: string;
  currentUrl: string;
  /** The overlay flag is still on the current history entry. */
  historyHasLayer: boolean;
}): { op: OverlayHistoryOp; href: string } {
  if (!input.historyHasLayer) {
    return { op: 'push', href: input.canonical };
  }
  if (input.currentUrl !== input.canonical) {
    return { op: 'replace', href: input.canonical };
  }
  return { op: 'none', href: input.canonical };
}

/**
 * A reload keeps the overlay flag on a copy of the page (`/home` over `/home`).
 * The stack is gone, so the first Back looks like it did nothing.
 * A live stack (`liveDepth > 0`) and a real post or drop URL stay put.
 */
export function reloadedPlaceEntryRepair(input: {
  hasLayer: boolean;
  overlayPath: boolean;
  liveDepth: number;
  storedDepth: number;
  historyLength: number | null;
}): 'back' | 'strip' | 'keep' {
  if (!input.hasLayer || input.overlayPath || input.liveDepth > 0)
    return 'keep';
  const fromSession =
    input.historyLength != null && input.historyLength >= 1
      ? Math.max(input.historyLength - 1, 0)
      : null;
  const fromDepth = input.storedDepth > 0 ? input.storedDepth : 1;
  const ceiling =
    fromSession == null ? fromDepth : Math.min(fromSession, fromDepth);
  if (ceiling < 1) return 'strip';
  return 'back';
}

/**
 * Boot repair for a reloaded feed Read. One step through the jump guard,
 * or strip the flag when there is nowhere to go. Not a user Back.
 */
export function stepOverReloadedPlaceEntry(
  overlayPath: boolean
): 'back' | 'strip' | 'keep' {
  if (typeof window === 'undefined') return 'keep';
  const guard = getPlaceHistoryGuard();
  const repair = reloadedPlaceEntryRepair({
    hasLayer: historyHasPlaceLayer(),
    overlayPath,
    liveDepth: guard.depth,
    storedDepth: readPlaceLayerDepth(),
    historyLength:
      typeof window.history.length === 'number' ? window.history.length : null,
  });
  if (repair === 'strip') {
    nativeHistoryReplaceState(
      withoutPlaceLayerHistoryState(),
      `${window.location.pathname}${window.location.search}`
    );
    setPlaceHistoryTop(null, 0);
    return repair;
  }
  if (repair === 'back') {
    guard.depth = readPlaceLayerDepth();
    schedulePlaceHistoryGo(-1, () => {
      setPlaceHistoryTop(null, 0);
    });
  }
  return repair;
}

/**
 * A close's `history.back()` whose popstate has not landed yet.
 * Swallow it when the closing layer was already replaced, and push the
 * canonical again if that pop ate the entry. The href is the canonical,
 * not a path rebuilt without its query.
 */
export function inFlightPopRepair(input: {
  pendingClosePop: boolean;
  closingId: string | null;
  stackLength: number;
  historyHasLayer: boolean;
  canonical: string | null;
}): { swallow: boolean; pushHref: string | null } {
  if (
    !input.pendingClosePop ||
    input.closingId != null ||
    input.stackLength === 0
  ) {
    return { swallow: false, pushHref: null };
  }
  return {
    swallow: true,
    pushHref:
      input.historyHasLayer || !input.canonical ? null : input.canonical,
  };
}

/**
 * Pop the current place seat. Arm pending only when depth > 0 so onPop runs.
 * Without place keys on the current entry, the caller must not history.back()
 * (a media face may own the top).
 */
export function beginHistoryBack(input: {
  depth: number;
  historyHasLayer: boolean;
}): { back: boolean; armPending: boolean } {
  // Pop only when the current entry is a place seat. Depth alone must not
  // peel a media face that sits above the place stack.
  if (!input.historyHasLayer) {
    return { back: false, armPending: false };
  }
  return { back: true, armPending: input.depth > 0 };
}

/**
 * Header Back finishes the exit slide, then `history.back()`, then
 * sheet-closed in the same turn. Zeroing depth before that popstate lands
 * lets App Router see the pop and leave the underlay (about:blank in e2e).
 * Keep depth until `onPop` when a close pop is still pending.
 */
export function shouldZeroPlaceDepthOnSheetClosed(
  closePopPending: boolean
): boolean {
  return !closePopPending;
}
