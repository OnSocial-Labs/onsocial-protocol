'use client';

import { useEffect, useRef } from 'react';

const SHEET_HISTORY_KEY = 'osGlassSheetHistory';
/** Next commits a sheet link after close. Dropping the dummy entry first cancels that open. */
const SHEET_LINK_NAV_WAIT_MS = 2000;
const SHEET_LINK_NAV_POLL_MS = 32;

type SheetHistoryClaim = {
  token: string;
  refs: number;
};

const claims = new Map<string, SheetHistoryClaim>();
let pendingRelease: string | null = null;
/** A close that also changes the page must not `history.back()` or Next cancels the leave. */
let pendingLeave = false;
/** Open dummy tokens, oldest first. A buried sheet stays until its own dummy pops. */
const openTokens: string[] = [];

/**
 * Call before `router.push` / `router.replace` that closes a sheet.
 * Same wait as a sheet link: drop the dummy only after the new page is up.
 */
export function noteGlassSheetHistoryLeave(): void {
  pendingLeave = true;
}

function rememberOpenToken(token: string): void {
  if (!openTokens.includes(token)) openTokens.push(token);
}

function forgetOpenToken(token: string): void {
  const index = openTokens.lastIndexOf(token);
  if (index >= 0) openTokens.splice(index, 1);
}

/** True when this dummy is still under the live top entry. */
function sheetTokenStillBuried(token: string): boolean {
  const live = topSheetToken();
  if (!live || live === token) return live === token;
  const index = openTokens.indexOf(token);
  const liveIndex = openTokens.indexOf(live);
  return index >= 0 && liveIndex > index;
}

function sheetHistoryAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.history) &&
    typeof window.history.pushState === 'function'
  );
}

function historyStateRecord(): Record<string, unknown> {
  if (!sheetHistoryAvailable()) return {};
  const state = window.history.state;
  return state && typeof state === 'object'
    ? { ...(state as Record<string, unknown>) }
    : {};
}

function topSheetToken(): string | null {
  if (!sheetHistoryAvailable()) return null;
  const state = window.history.state;
  if (!state || typeof state !== 'object') return null;
  const token = (state as Record<string, unknown>)[SHEET_HISTORY_KEY];
  return typeof token === 'string' ? token : null;
}

function pushSheetHistory(token: string): void {
  if (!sheetHistoryAvailable()) return;
  History.prototype.pushState.call(
    window.history,
    { ...historyStateRecord(), [SHEET_HISTORY_KEY]: token },
    '',
    window.location.href
  );
}

function claimToken(token: string): void {
  const current = claims.get(token);
  if (current) {
    current.refs += 1;
    return;
  }
  claims.set(token, { token, refs: 1 });
}

function releaseToken(token: string): void {
  const current = claims.get(token);
  if (!current) return;
  current.refs -= 1;
  if (current.refs <= 0) claims.delete(token);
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

/**
 * Browser Back closes the open sheet before it leaves the page.
 * Close from X / backdrop / Escape drops the dummy entry. A route change
 * leaves history alone so Message can open `/messages`. A sheet link, or
 * `noteGlassSheetHistoryLeave` before a button leave, waits for that route
 * change before dropping the dummy entry — otherwise Back cancels the page
 * open.
 * React Strict Mode remounts reuse the same dummy entry.
 */
export function useGlassSheetHistory(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || !sheetHistoryAvailable()) return;

    const openedHref = window.location.href;
    const existing = topSheetToken();
    const reuse = Boolean(existing && pendingRelease === existing);
    const token = reuse
      ? existing!
      : `sheet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    if (!reuse) pushSheetHistory(token);
    if (reuse) pendingRelease = null;
    claimToken(token);
    rememberOpenToken(token);

    let closedByPop = false;
    let leaveForNavigation = false;
    const onPop = () => {
      // A nested sheet peels its own dummy. Every sheet underneath stays.
      if (sheetTokenStillBuried(token) || topSheetToken() === token) return;
      closedByPop = true;
      onCloseRef.current();
    };
    const onNavigateClick = (event: MouseEvent) => {
      if (sheetLinkLeavesPage(event)) leaveForNavigation = true;
    };
    window.addEventListener('popstate', onPop);
    document.addEventListener('click', onNavigateClick, true);

    return () => {
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('click', onNavigateClick, true);
      forgetOpenToken(token);
      releaseToken(token);
      pendingRelease = token;
      const started = Date.now();
      const settle = () => {
        if (closedByPop) {
          if (pendingRelease === token) pendingRelease = null;
          return;
        }
        if (claims.has(token)) {
          if (pendingRelease === token) pendingRelease = null;
          return;
        }
        if (window.location.href !== openedHref) {
          if (pendingRelease === token) pendingRelease = null;
          pendingLeave = false;
          return;
        }
        if (
          (leaveForNavigation || pendingLeave) &&
          Date.now() - started < SHEET_LINK_NAV_WAIT_MS
        ) {
          window.setTimeout(settle, SHEET_LINK_NAV_POLL_MS);
          return;
        }
        if (pendingRelease === token) pendingRelease = null;
        pendingLeave = false;
        if (topSheetToken() !== token) return;
        window.history.back();
      };
      window.setTimeout(settle, 0);
    };
  }, [open]);
}
