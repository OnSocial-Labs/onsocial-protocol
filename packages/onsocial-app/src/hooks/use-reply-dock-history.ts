'use client';

import { useEffect, useRef } from 'react';
import { nativeHistoryPushState } from '@/lib/place-history';

/** Dummy history so Browser Back closes a feed reply before leaving the page. */
export const REPLY_DOCK_HISTORY_KEY = 'osReplyDock';

export function replyDockHistoryLive(
  state: unknown = window.history.state
): boolean {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as Record<string, unknown>)[REPLY_DOCK_HISTORY_KEY]
  );
}

function historyStateRecord(): Record<string, unknown> {
  const state = window.history.state;
  return state && typeof state === 'object'
    ? { ...(state as Record<string, unknown>) }
    : {};
}

/**
 * While a feed reply bar is open, Back closes that reply and stays on the page.
 * Opening a post takes this dummy over, same as a sheet dummy.
 */
export function useReplyDockHistory(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  const pushedRef = useRef(false);

  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!active) {
      if (pushedRef.current && replyDockHistoryLive()) {
        pushedRef.current = false;
        window.history.back();
      } else {
        pushedRef.current = false;
      }
      return;
    }

    if (!replyDockHistoryLive()) {
      nativeHistoryPushState(
        { ...historyStateRecord(), [REPLY_DOCK_HISTORY_KEY]: true },
        window.location.href
      );
    }
    pushedRef.current = true;

    const onPop = () => {
      if (!pushedRef.current) return;
      if (replyDockHistoryLive()) return;
      pushedRef.current = false;
      onBackRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, [active]);
}
