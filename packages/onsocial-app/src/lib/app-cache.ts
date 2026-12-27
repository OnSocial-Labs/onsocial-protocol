/**
 * One shape for module and session caches: a named cap (oldest out first),
 * optional weight budget, expiry and stale-while-revalidate, one request per
 * key while it is in flight, and whole-cache or per-key subscriptions for
 * `useSyncExternalStore`. Viewer caches clear on account switch through
 * `clearViewerAppCaches`.
 */

export type AppCacheOptions<V> = {
  /** Shown by the dev inspector (`window.__onsocialAppCaches()`) and `appCacheStats`. */
  name: string;
  /** Entries kept; the least recently used leaves first. */
  max: number;
  /** Entries older than this read as missing. */
  ttlMs?: number;
  /**
   * Drop an entry this long after its last read. Defaults to five minutes,
   * the same unused window TanStack Query keeps. `null` keeps the entry
   * until the size cap — playhead, scroll, and row geometry.
   */
  idleMs?: number | null;
  /** Entries older than this still read, and `read` / `stale` ask for a refresh. */
  staleMs?: number;
  /** Size of one value, in the unit of `maxWeight` (e.g. list items). */
  weigh?: (value: V) => number;
  /** Total weight kept; the newest entry stays even when it alone is over. */
  maxWeight?: number;
  /** Belongs to the connected viewer: cleared on account switch, never kept on the server. */
  viewer?: boolean;
};

export type AppCacheSetOptions = {
  /** `false` for writes during render: change stamps, call no listener. */
  notify?: boolean;
};

export type AppCacheLoadOptions = {
  /**
   * This caller's interest. Aborting rejects this call; the shared request
   * is aborted once every caller that passed a signal has left and none
   * joined without one.
   */
  signal?: AbortSignal;
  /**
   * Keep the shared request running after this caller leaves, so a small
   * read a remount or scroll-back will want lands in the cache anyway.
   */
  finish?: boolean;
};

export type AppCache<V> = {
  /** Read and mark as recently used. */
  get(key: string): V | undefined;
  /** Read without reordering. Safe inside render and store snapshots. */
  peek(key: string): V | undefined;
  has(key: string): boolean;
  /** Stored and older than `staleMs`. */
  stale(key: string): boolean;
  /**
   * Stale-while-revalidate: the stored value (stale or fresh) now, plus one
   * background load when it is missing or stale.
   */
  read(
    key: string,
    fetcher: (signal: AbortSignal) => Promise<V>
  ): V | undefined;
  /** Newer than any load in flight for `key`; that load's result is not written. */
  set(key: string, value: V, options?: AppCacheSetOptions): void;
  /** Several writes, one notification. */
  setMany(values: Record<string, V>, options?: AppCacheSetOptions): void;
  /** Also drops an in-flight load, so its late result is not written. */
  delete(key: string): void;
  clear(options?: AppCacheSetOptions): void;
  /** Drop expired entries now instead of on their next read. */
  prune(): void;
  /**
   * Unexpired keys, least recently used first, then keys still loading.
   * Does not reorder. For walks that patch or delete entries.
   */
  keys(): string[];
  /**
   * Shares one request per key. The result is stored unless the key was
   * set, deleted, or the cache cleared first. A failure is not stored.
   */
  load(
    key: string,
    fetcher: (signal: AbortSignal) => Promise<V>,
    options?: AppCacheLoadOptions
  ): Promise<V>;
  /**
   * Cached values plus one `fetcher` call for the keys neither stored nor
   * loading. Keys already loading join that load. A key the fetcher leaves
   * out, or a fetch that fails, is not stored and is left out of the result.
   */
  loadMany(
    keys: readonly string[],
    fetcher: (missing: string[]) => Promise<Record<string, V>>
  ): Promise<Record<string, V>>;
  /** Any change. */
  subscribe(listener: () => void): () => void;
  /** Changes to these keys only; a listener on several keys is called once per change. */
  subscribeKeys(keys: readonly string[], listener: () => void): () => void;
  /** Write stamp of the live entry, 0 when missing. A per-key store snapshot. */
  stamp(key: string): number;
  /** Changes on every write, delete, and clear. A whole-cache store snapshot. */
  readonly version: number;
  readonly size: number;
};

export type AppCacheStats = {
  name: string;
  size: number;
  max: number;
  weight: number;
  maxWeight: number | null;
  hits: number;
  misses: number;
};

type Entry<V> = {
  value: V;
  at: number;
  usedAt: number;
  stamp: number;
  weight: number;
};

/** Unused entries leave after this long unless a cache opts out. */
export const APP_CACHE_IDLE_MS = 5 * 60_000;

type Flight<V> = {
  promise: Promise<V>;
  controller: AbortController;
  waiters: number;
  pinned: boolean;
};

type Registered = {
  viewer: boolean;
  clear(): void;
  prune(): void;
  stats(): AppCacheStats;
};

// Held weakly so a cache owned by one panel is collected with the panel.
const registry = new Set<WeakRef<Registered>>();
const registeredBy = new WeakMap<object, Registered>();
let hiddenPruneBound = false;

function registered(): Registered[] {
  const live: Registered[] = [];
  for (const ref of registry) {
    const entry = ref.deref();
    if (entry) live.push(entry);
    else registry.delete(ref);
  }
  return live;
}

function isServerRender(): boolean {
  return (
    typeof window === 'undefined' &&
    typeof process !== 'undefined' &&
    Boolean(process.env.NEXT_RUNTIME)
  );
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function bindHiddenPrune(): void {
  if (hiddenPruneBound || typeof document === 'undefined') return;
  hiddenPruneBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    for (const cache of registered()) cache.prune();
  });
  if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
    (
      window as unknown as { __onsocialAppCaches?: () => AppCacheStats[] }
    ).__onsocialAppCaches = appCacheStats;
  }
}

export function createAppCache<V>(options: AppCacheOptions<V>): AppCache<V> {
  const max = Math.max(1, Math.floor(options.max));
  const { ttlMs, staleMs, weigh, maxWeight } = options;
  const idleMs =
    options.idleMs === null
      ? undefined
      : (options.idleMs ?? APP_CACHE_IDLE_MS);
  // The server process is shared by every visitor: viewer data is never kept
  // there. Public seeds still land so a render can read what it just seeded.
  const keeps = !(options.viewer && isServerRender());
  const entries = new Map<string, Entry<V>>();
  const inflight = new Map<string, Flight<V>>();
  const listeners = new Set<() => void>();
  const keyListeners = new Map<string, Set<() => void>>();
  let version = 0;
  let nextStamp = 0;
  let weight = 0;
  let hits = 0;
  let misses = 0;

  const changed = (keys: Iterable<string> | 'all', notify: boolean) => {
    version += 1;
    if (!notify) return;
    const called = new Set<() => void>(listeners);
    if (keys === 'all') {
      for (const set of keyListeners.values()) {
        for (const listener of set) called.add(listener);
      }
    } else {
      for (const key of keys) {
        const set = keyListeners.get(key);
        if (set) for (const listener of set) called.add(listener);
      }
    }
    for (const listener of called) listener();
  };

  const remove = (key: string): boolean => {
    const entry = entries.get(key);
    if (!entry) return false;
    entries.delete(key);
    weight -= entry.weight;
    return true;
  };

  const expired = (entry: Entry<V>, now: number) =>
    (ttlMs !== undefined && now - entry.at > ttlMs) ||
    (idleMs !== undefined && now - entry.usedAt > idleMs);

  const live = (key: string): Entry<V> | undefined => {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (expired(entry, Date.now())) {
      remove(key);
      return undefined;
    }
    return entry;
  };

  const write = (key: string, value: V) => {
    if (!keeps) return;
    remove(key);
    const entryWeight = weigh ? Math.max(0, weigh(value)) : 0;
    nextStamp += 1;
    const now = Date.now();
    entries.set(key, {
      value,
      at: now,
      usedAt: now,
      stamp: nextStamp,
      weight: entryWeight,
    });
    weight += entryWeight;
    while (
      entries.size > max ||
      (maxWeight !== undefined && weight > maxWeight && entries.size > 1)
    ) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined || oldest === key) break;
      remove(oldest);
    }
  };

  const cache: AppCache<V> = {
    get(key) {
      const entry = live(key);
      if (!entry) {
        misses += 1;
        return undefined;
      }
      hits += 1;
      entry.usedAt = Date.now();
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    peek(key) {
      const entry = live(key);
      if (entry) {
        hits += 1;
        // A painted screen is still using the entry. Idle time starts
        // when nothing reads it, including a render snapshot.
        entry.usedAt = Date.now();
      } else misses += 1;
      return entry?.value;
    },
    has(key) {
      return live(key) !== undefined;
    },
    stale(key) {
      const entry = live(key);
      return (
        entry !== undefined &&
        staleMs !== undefined &&
        Date.now() - entry.at > staleMs
      );
    },
    read(key, fetcher) {
      if (!cache.has(key) || cache.stale(key)) {
        cache.load(key, fetcher).catch(() => undefined);
      }
      return cache.get(key);
    },
    set(key, value, setOptions) {
      inflight.delete(key);
      write(key, value);
      changed([key], setOptions?.notify !== false);
    },
    setMany(values, setOptions) {
      const keys = Object.keys(values);
      if (keys.length === 0) return;
      for (const key of keys) {
        inflight.delete(key);
        write(key, values[key]);
      }
      changed(keys, setOptions?.notify !== false);
    },
    delete(key) {
      inflight.delete(key);
      if (remove(key)) changed([key], true);
    },
    clear(clearOptions) {
      inflight.clear();
      if (entries.size === 0) return;
      entries.clear();
      weight = 0;
      changed('all', clearOptions?.notify ?? true);
    },
    prune() {
      if (ttlMs === undefined && idleMs === undefined) return;
      const now = Date.now();
      for (const [key, entry] of entries) {
        if (expired(entry, now)) remove(key);
      }
    },
    keys() {
      const now = Date.now();
      const out: string[] = [];
      for (const [key, entry] of entries) {
        if (!expired(entry, now)) out.push(key);
      }
      for (const key of inflight.keys()) {
        if (!entries.has(key)) out.push(key);
      }
      return out;
    },
    load(key, fetcher, loadOptions) {
      const signal = loadOptions?.signal;
      if (signal?.aborted) return Promise.reject(abortError());
      let flight = inflight.get(key);
      if (!flight) {
        const controller = new AbortController();
        let started: Promise<V>;
        try {
          started = fetcher(controller.signal);
        } catch (error) {
          return Promise.reject(error);
        }
        const created: Flight<V> = {
          controller,
          waiters: 0,
          pinned: false,
          promise: started.then(
            (value) => {
              if (inflight.get(key) === created) {
                inflight.delete(key);
                write(key, value);
                changed([key], true);
              }
              return value;
            },
            (error: unknown) => {
              if (inflight.get(key) === created) inflight.delete(key);
              throw error;
            }
          ),
        };
        if (keeps) inflight.set(key, created);
        flight = created;
      }
      if (!signal || loadOptions?.finish) flight.pinned = true;
      if (!signal) return flight.promise;
      const joined = flight;
      joined.waiters += 1;
      return new Promise<V>((resolve, reject) => {
        const onAbort = () => {
          joined.waiters -= 1;
          reject(abortError());
          if (joined.waiters === 0 && !joined.pinned) {
            if (inflight.get(key) === joined) inflight.delete(key);
            joined.controller.abort();
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
        joined.promise.then(
          (value) => {
            signal.removeEventListener('abort', onAbort);
            resolve(value);
          },
          (error: unknown) => {
            signal.removeEventListener('abort', onAbort);
            reject(error);
          }
        );
      });
    },
    async loadMany(keys, fetcher) {
      const out: Record<string, V> = {};
      const missing: string[] = [];
      let startBatch!: (batch: Promise<Record<string, V>>) => void;
      const batch = new Promise<Record<string, V>>((resolve) => {
        startBatch = resolve;
      });
      const waits: Promise<void>[] = [];
      for (const key of new Set(keys)) {
        if (live(key)) {
          out[key] = cache.get(key) as V;
          continue;
        }
        const keyLoad = cache.load(key, () => {
          missing.push(key);
          return batch.then((values) =>
            Object.hasOwn(values, key)
              ? values[key]
              : Promise.reject(new Error(`app-cache: no value for ${key}`))
          );
        });
        waits.push(
          keyLoad.then(
            (value) => {
              out[key] = value;
            },
            () => undefined
          )
        );
      }
      startBatch(
        missing.length > 0
          ? Promise.resolve().then(() => fetcher(missing))
          : Promise.resolve({})
      );
      await Promise.all(waits);
      return out;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeKeys(keys, listener) {
      const unique = [...new Set(keys)];
      for (const key of unique) {
        let set = keyListeners.get(key);
        if (!set) {
          set = new Set();
          keyListeners.set(key, set);
        }
        set.add(listener);
      }
      return () => {
        for (const key of unique) {
          const set = keyListeners.get(key);
          if (!set) continue;
          set.delete(listener);
          if (set.size === 0) keyListeners.delete(key);
        }
      };
    },
    stamp(key) {
      return live(key)?.stamp ?? 0;
    },
    get version() {
      return version;
    },
    get size() {
      return entries.size;
    },
  };

  if (!isServerRender()) {
    const { name } = options;
    const entry: Registered = {
      viewer: Boolean(options.viewer),
      clear: cache.clear,
      prune: cache.prune,
      stats: () => ({
        name,
        size: entries.size,
        max,
        weight,
        maxWeight: maxWeight ?? null,
        hits,
        misses,
      }),
    };
    registeredBy.set(cache, entry);
    registry.add(new WeakRef(entry));
    bindHiddenPrune();
  }
  return cache;
}

/** Account switch or disconnect: drop every viewer-owned cache. */
export function clearViewerAppCaches(): void {
  for (const cache of registered()) if (cache.viewer) cache.clear();
}

/** Every live cache, for the dev inspector and memory checks. */
export function appCacheStats(): AppCacheStats[] {
  return registered().map((cache) => cache.stats());
}
