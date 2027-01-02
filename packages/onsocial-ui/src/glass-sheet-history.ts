'use client';

import { useEffect, useRef } from 'react';

/** One dummy history seat for every overlay that has no URL of its own. */
export const BACK_STACK_HISTORY_KEY = 'osBackStack';

/** Fired after a dummy seat is written without going through the App Router. */
export const BACK_STACK_HISTORY_WRITE_EVENT = 'onsocial:back-stack-history';

type NativeHistoryWrite = (
  data: unknown,
  unused: string,
  url?: string | URL | null
) => void;

export type BackStackHistoryBridge = {
  pop(): void;
  push(state: unknown, url: string, write?: NativeHistoryWrite): void;
  replace(state: unknown, url: string, write?: NativeHistoryWrite): void;
  listenPop(
    listener: (event: PopStateEvent) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void;
};

let backStackHistoryBridge: BackStackHistoryBridge | null = null;

export function connectBackStackHistory(bridge: BackStackHistoryBridge): void {
  backStackHistoryBridge = bridge;
}

function writeBackStackHistory(
  kind: 'pushState' | 'replaceState',
  state: unknown,
  url: string
): void {
  const write = nativeHistoryWrite(kind);
  if (backStackHistoryBridge) {
    if (kind === 'pushState') backStackHistoryBridge.push(state, url, write);
    else backStackHistoryBridge.replace(state, url, write);
    return;
  }
  write.call(window.history, state, '', url);
}

function popBackStackHistory(): void {
  if (backStackHistoryBridge) {
    backStackHistoryBridge.pop();
    return;
  }
  window.history.back();
}

let nativePushState: NativeHistoryWrite | null = null;
let nativeReplaceState: NativeHistoryWrite | null = null;
let nativeHistoryFrame: HTMLIFrameElement | null = null;

function nativeHistoryFrameWindow():
  | (Window & { History?: typeof History })
  | null {
  if (typeof document === 'undefined') return null;
  if (!nativeHistoryFrame?.contentWindow) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.display = 'none';
    document.documentElement.appendChild(iframe);
    nativeHistoryFrame = iframe;
  }
  return nativeHistoryFrame.contentWindow as
    | (Window & { History?: typeof History })
    | null;
}

/**
 * Next patches `window.history.pushState` and remounts the page.
 * A blank iframe still has the native methods, so the dummy seat can land
 * without wiping the form or closing the sheet that just opened.
 */
function nativeHistoryWrite(
  kind: 'pushState' | 'replaceState'
): NativeHistoryWrite {
  const cached = kind === 'pushState' ? nativePushState : nativeReplaceState;
  if (cached) return cached;
  let write: NativeHistoryWrite = History.prototype[kind];
  const frameWindow = nativeHistoryFrameWindow();
  const fromFrame = frameWindow?.History?.prototype?.[kind];
  // Keep the frame. Removing it during a reload aborts the navigation.
  if (typeof fromFrame === 'function') write = fromFrame;
  if (kind === 'pushState') nativePushState = write;
  else nativeReplaceState = write;
  return write;
}

function noteBackStackHistoryWrite(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(BACK_STACK_HISTORY_WRITE_EVENT));
}

type BackLayer = {
  id: string;
  onBack: () => void;
};

const layers: BackLayer[] = [];
let listening = false;
let stopPopListen: (() => void) | null = null;
let leaveNoted = false;
let droppingDummy = false;
let dropEpoch = 0;
let stackHref: string | null = null;
let nextLayerSeq = 0;

function historyAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.history) &&
    typeof window.history.pushState === 'function'
  );
}

function historyStateRecord(): Record<string, unknown> {
  if (!historyAvailable()) return {};
  const state = window.history.state;
  return state && typeof state === 'object'
    ? { ...(state as Record<string, unknown>) }
    : {};
}

export function backStackDummyLive(
  state: unknown = typeof window === 'undefined' ? null : window.history.state
): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as Record<string, unknown>)[BACK_STACK_HISTORY_KEY]
  );
}

function pushDummy(): void {
  if (!historyAvailable() || backStackDummyLive()) return;
  writeBackStackHistory(
    'pushState',
    { ...historyStateRecord(), [BACK_STACK_HISTORY_KEY]: true },
    window.location.href
  );
  stackHref = window.location.href;
  noteBackStackHistoryWrite();
}

function stripDummy(): void {
  if (!historyAvailable() || !backStackDummyLive()) return;
  const next = historyStateRecord();
  delete next[BACK_STACK_HISTORY_KEY];
  writeBackStackHistory('replaceState', next, window.location.href);
  noteBackStackHistoryWrite();
}

function sheetLinkLeavesPage(event: MouseEvent): boolean {
  if (event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false;
  }
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return false;
  if (anchor.target && anchor.target !== '_self') return false;
  if (anchor.hasAttribute('download')) return false;
  let next: URL;
  try {
    next = new URL(anchor.href, window.location.href);
  } catch {
    return false;
  }
  if (next.origin !== window.location.origin) return false;
  return (
    next.pathname !== window.location.pathname ||
    next.search !== window.location.search
  );
}

function onNavigateClick(event: MouseEvent): void {
  if (layers.length === 0) return;
  if (sheetLinkLeavesPage(event)) leaveNoted = true;
}

function onPop(): void {
  if (droppingDummy) {
    droppingDummy = false;
    return;
  }
  if (backStackDummyLive()) return;
  if (layers.length === 0) return;
  const top = layers[layers.length - 1];
  top.onBack();
  // Nested sheets stay registered until React closes the top one.
  // Put the dummy seat back so the sheet underneath still owns Back.
  if (layers.length > 1 && !backStackDummyLive() && !leaveNoted) {
    pushDummy();
  }
}

/** Keep the dummy seat while a layer stays open after Back, such as the dirty guard. */
export function ensureBackStackDummy(): void {
  if (layers.length > 0 && !leaveNoted) pushDummy();
}

/**
 * A closed overlay can leave its dummy seat on top until the drop lands.
 * Strip that seat in place so the next history jump counts real screens.
 */
export function settleIdleBackStackDummy(): void {
  if (layers.length > 0 || leaveNoted) return;
  if (!backStackDummyLive()) return;
  stripDummy();
}

/** Open sheets, drawers, reply dock, and dirty guards sharing the dummy seat. */
export function backStackLayerCount(): number {
  return layers.length;
}

function ensureListening(): void {
  if (listening || !historyAvailable()) return;
  if (backStackHistoryBridge) {
    stopPopListen = backStackHistoryBridge.listenPop(onPop);
  } else {
    window.addEventListener('popstate', onPop);
    stopPopListen = () => {
      window.removeEventListener('popstate', onPop);
    };
  }
  document.addEventListener('click', onNavigateClick, true);
  listening = true;
}

function dropDummyIfIdle(): void {
  if (layers.length > 0) return;
  const openedHref = stackHref;
  stackHref = null;
  if (!historyAvailable()) {
    leaveNoted = false;
    return;
  }
  if (leaveNoted || (openedHref && window.location.href !== openedHref)) {
    leaveNoted = false;
    stripDummy();
    return;
  }
  leaveNoted = false;
  if (!backStackDummyLive()) return;
  droppingDummy = true;
  popBackStackHistory();
}

/**
 * Call before `router.push` / `router.replace` that closes a sheet.
 * The dummy seat is stripped in place so the next page is not cancelled.
 */
export function noteGlassSheetHistoryLeave(): void {
  leaveNoted = true;
}

export function noteBackStackLeave(): void {
  leaveNoted = true;
}

/**
 * Register one Back layer. Sheets, drawers, the reply dock, and the dirty
 * create guard all share this stack. Nested layers share one dummy seat.
 * Browser Back closes only the top layer.
 */
export function registerBackLayer(onBack: () => void): () => void {
  if (!historyAvailable()) return () => {};
  ensureListening();
  leaveNoted = false;
  const id = `back-${++nextLayerSeq}`;
  layers.push({ id, onBack });
  dropEpoch += 1;
  pushDummy();

  return () => {
    const index = layers.findIndex((layer) => layer.id === id);
    if (index >= 0) layers.splice(index, 1);
    const epoch = ++dropEpoch;
    // A sheet can unregister and register again across two commits.
    // Drop the dummy only after that turn, and only if nothing reopened.
    queueMicrotask(() => {
      if (epoch !== dropEpoch) return;
      dropDummyIfIdle();
    });
  };
}

/**
 * A UI close already dropped the dummy seat. The place guard owns that pop
 * and must clear this flag, or the next Back is swallowed.
 */
export function consumeBackStackDummyDrop(): boolean {
  if (!droppingDummy) return false;
  droppingDummy = false;
  return true;
}

/** Test helper. Drops in-memory layers without touching history. */
export function resetBackStackForTests(): void {
  layers.length = 0;
  leaveNoted = false;
  droppingDummy = false;
  dropEpoch += 1;
  stackHref = null;
  nativePushState = null;
  nativeReplaceState = null;
  nativeHistoryFrame?.remove();
  nativeHistoryFrame = null;
}

/**
 * Test helper. Disconnects the history bridge and sheet listeners.
 * Does not touch browser history. Safe to call twice.
 */
export function disconnectBackStackHistoryForTests(): void {
  backStackHistoryBridge = null;
  resetBackStackForTests();
  stopPopListen?.();
  stopPopListen = null;
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', onNavigateClick, true);
  }
  listening = false;
}

/**
 * Browser Back closes the open sheet before it leaves the page.
 * Close from X / backdrop / Escape drops the dummy seat. A route change
 * strips that seat in place. Sheets that already have a URL pass
 * `history={false}` and do not register here.
 * React Strict Mode remounts reuse the same dummy seat.
 */
export function useGlassSheetHistory(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || !historyAvailable()) return;
    return registerBackLayer(() => {
      onCloseRef.current();
    });
  }, [open]);
}
