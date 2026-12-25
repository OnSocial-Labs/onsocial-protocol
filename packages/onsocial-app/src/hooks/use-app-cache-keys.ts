'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { AppCache } from '@/lib/app-cache';

/**
 * Store snapshot for a list of keys (`keysKey` is the keys joined by `\n`).
 * Re-renders only when one of those keys is written, deleted, or cleared —
 * not on writes to other keys. The server and hydration snapshot is `''`;
 * a caller that must not paint server-cached values checks for it.
 */
export function useAppCacheKeys<V>(
  cache: AppCache<V>,
  keysKey: string
): string {
  const subscribe = useCallback(
    (listener: () => void) =>
      keysKey ? cache.subscribeKeys(keysKey.split('\n'), listener) : () => {},
    [cache, keysKey]
  );
  const getSnapshot = useCallback(
    () =>
      keysKey
        ? keysKey
            .split('\n')
            .map((key) => cache.stamp(key))
            .join(',')
        : '',
    [cache, keysKey]
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => '');
}
