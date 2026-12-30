'use client';

import { useEffect, useRef } from 'react';
import { noteGlassSheetHistoryLeave } from '@onsocial/ui';

/** Set while Discard / Keep draft is changing the page. Guard must not Back. */
let createLeaveInFlight = false;

/** Mark a create-page leave so sheet history and the dirty guard both wait. */
export function noteCreatePageLeave(): void {
  createLeaveInFlight = true;
  noteGlassSheetHistoryLeave();
}

/** Dummy history so browser Back on a dirty create page asks before leaving. */
export const DIRTY_HISTORY_GUARD_KEY = 'osDirtyLeaveGuard';
const SHEET_HISTORY_KEY = 'osGlassSheetHistory';

function historyStateRecord(): Record<string, unknown> {
  const state = window.history.state;
  return state && typeof state === 'object'
    ? { ...(state as Record<string, unknown>) }
    : {};
}

function guardIsLive(): boolean {
  const state = window.history.state;
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as Record<string, unknown>)[DIRTY_HISTORY_GUARD_KEY]
  );
}

function sheetDummyIsLive(): boolean {
  const state = window.history.state;
  if (!state || typeof state !== 'object') return false;
  return (
    typeof (state as Record<string, unknown>)[SHEET_HISTORY_KEY] === 'string'
  );
}

function pushGuard(): void {
  if (guardIsLive() || sheetDummyIsLive()) return;
  History.prototype.pushState.call(
    window.history,
    { ...historyStateRecord(), [DIRTY_HISTORY_GUARD_KEY]: true },
    '',
    window.location.href
  );
}

/**
 * Browser Back on a dirty create page asks the same discard question as
 * header Back. A sheet dummy on top still closes first.
 * Discard leave sets `createLeaveInFlight` so a clean form does not
 * `history.back()` the dummy and cancel the page change.
 */
export function useDirtyHistoryGuard(
  active: boolean,
  onLeaveAttempt: () => void
): void {
  const onLeaveAttemptRef = useRef(onLeaveAttempt);
  const openedHrefRef = useRef<string | null>(null);

  useEffect(() => {
    onLeaveAttemptRef.current = onLeaveAttempt;
  }, [onLeaveAttempt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!active) {
      if (
        !createLeaveInFlight &&
        openedHrefRef.current &&
        window.location.href === openedHrefRef.current &&
        guardIsLive()
      ) {
        window.history.back();
      }
      createLeaveInFlight = false;
      openedHrefRef.current = null;
      return;
    }

    const openedHref = window.location.href;
    openedHrefRef.current = openedHref;
    pushGuard();

    const onPop = () => {
      if (window.location.href !== openedHref) return;
      if (guardIsLive() || sheetDummyIsLive()) return;
      onLeaveAttemptRef.current();
      pushGuard();
    };
    window.addEventListener('popstate', onPop);

    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, [active]);
}
