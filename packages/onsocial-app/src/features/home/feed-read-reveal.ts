'use client';

import { useEffect } from 'react';
import { readOpenFeedReadKey } from '@/features/home/feed-read-bridge';

/**
 * Read more on the reply-drawer root while that essay is already on screen
 * (place Read or drop WritingReadSheet) must dismiss the pane — not stack
 * another reader. Parked seats unsubscribe so Open post → Read more can
 * promote via openFeedRead instead.
 */
const revealListeners = new Map<string, Set<() => void>>();

export function requestRevealFeedRead(key: string): boolean {
  const set = revealListeners.get(key);
  if (!set || set.size === 0) return false;
  const open = readOpenFeedReadKey();
  // A different essay place Read is top — do not steal its reply pane.
  if (open != null && open !== key) return false;
  set.forEach((listener) => listener());
  return true;
}

export function subscribeFeedReadReveal(
  key: string,
  listener: () => void
): () => void {
  let set = revealListeners.get(key);
  if (!set) {
    set = new Set();
    revealListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (set!.size === 0) revealListeners.delete(key);
  };
}

/** Place Read / drop Read: dismiss reply + wake chrome when Read more reveals. */
export function useFeedReadReveal(
  key: string | null | undefined,
  enabled: boolean,
  onReveal: () => void
): void {
  useEffect(() => {
    if (!enabled || !key) return;
    return subscribeFeedReadReveal(key, onReveal);
  }, [enabled, key, onReveal]);
}
