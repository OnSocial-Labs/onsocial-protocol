'use client';

import { useEffect, useRef } from 'react';

/** One dummy history seat for every overlay that has no URL of its own. */
export const BACK_STACK_HISTORY_KEY = 'osBackStack';

type BackLayer = {
  id: string;
  onBack: () => void;
};

const layers: BackLayer[] = [];
let listening = false;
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
  History.prototype.pushState.call(
    window.history,
    { ...historyStateRecord(), [BACK_STACK_HISTORY_KEY]: true },
    '',
    window.location.href
  );
  stackHref = window.location.href;
}

function stripDummy(): void {
  if (!historyAvailable() || !backStackDummyLive()) return;
  const next = historyStateRecord();
  delete next[BACK_STACK_HISTORY_KEY];
  History.prototype.replaceState.call(
    window.history,
    next,
    '',
    window.location.href
  );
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

/** Open sheets, drawers, reply dock, and dirty guards sharing the dummy seat. */
export function backStackLayerCount(): number {
  return layers.length;
}

function ensureListening(): void {
  if (listening || !historyAvailable()) return;
  window.addEventListener('popstate', onPop);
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
  window.history.back();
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
