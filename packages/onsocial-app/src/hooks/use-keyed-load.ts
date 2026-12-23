'use client';

import { useEffect, useEffectEvent, useState } from 'react';

type Loaded<T> = { key: string; value: T | undefined };

export type KeyedLoad<T> = {
  /** Undefined while loading, after a failed load, or with no key. */
  value: T | undefined;
  /** True with no key, or once this key's load finished (either way). */
  settled: boolean;
  /** Swap the value for the current key — e.g. a fresher read before checkout. */
  replace: (value: T) => void;
};

/**
 * Async value for `key`. The result is stored with the key it answers, so a
 * new key reads as loading on the same render — no reset inside the effect.
 * `null` skips loading. A rejected load settles empty.
 */
export function useKeyedLoad<T>(
  key: string | null,
  load: (key: string) => Promise<T>
): KeyedLoad<T> {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const run = useEffectEvent(load);

  useEffect(() => {
    if (key == null) return;
    let cancelled = false;
    run(key).then(
      (value) => {
        if (!cancelled) setLoaded({ key, value });
      },
      () => {
        if (!cancelled) setLoaded({ key, value: undefined });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  const current = key != null && loaded?.key === key ? loaded : null;
  return {
    value: current?.value,
    settled: key == null || current != null,
    replace: (value) => {
      if (key != null) setLoaded({ key, value });
    },
  };
}
