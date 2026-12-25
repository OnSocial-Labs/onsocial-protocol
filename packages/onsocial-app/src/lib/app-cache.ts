/**
 * One shape for module and session caches: a named cap (oldest out first),
 * optional expiry, one request per key while it is in flight, and a
 * subscribe hook for `useSyncExternalStore`. Viewer caches clear on account
 * switch through `clearViewerAppCaches`.
 */

export type AppCacheOptions = {
  /** Entries kept; the least recently used leaves first. */
  max: number;
  /** Entries older than this read as missing. */
  ttlMs?: number;
  /** Belongs to the connected viewer; cleared on account switch. */
  viewer?: boolean;
};

export type AppCacheSetOptions = {
  /** `false` for writes during render: bump `version`, call no listener. */
  notify?: boolean;
};

export type AppCache<V> = {
  /** Read and mark as recently used. */
  get(key: string): V | undefined;
  /** Read without reordering. Safe inside render and store snapshots. */
  peek(key: string): V | undefined;
  has(key: string): boolean;
  /** Newer than any load in flight for `key`; that load's result is not written. */
  set(key: string, value: V, options?: AppCacheSetOptions): void;
  /** Also drops an in-flight load, so its late result is not written. */
  delete(key: string): void;
  clear(): void;
  /**
   * Shares one request per key. The result is stored unless the key was
   * set, deleted, or the cache cleared first. A failure is not stored.
   */
  load(key: string, fetcher: () => Promise<V>): Promise<V>;
  /**
   * Cached values plus one `fetcher` call for the keys neither stored nor
   * loading. Keys already loading join that load. A key the fetcher leaves
   * out, or a fetch that fails, is not stored and is left out of the result.
   */
  loadMany(
    keys: readonly string[],
    fetcher: (missing: string[]) => Promise<Record<string, V>>
  ): Promise<Record<string, V>>;
  subscribe(listener: () => void): () => void;
  /** Changes on every write, delete, and clear. A store snapshot. */
  readonly version: number;
  readonly size: number;
};

type Entry<V> = { value: V; at: number };

const viewerCaches = new Set<{ clear(): void }>();

export function createAppCache<V>(options: AppCacheOptions): AppCache<V> {
  const max = Math.max(1, Math.floor(options.max));
  const { ttlMs } = options;
  const entries = new Map<string, Entry<V>>();
  const inflight = new Map<string, Promise<V>>();
  const listeners = new Set<() => void>();
  let version = 0;

  const changed = (notify = true) => {
    version += 1;
    if (!notify) return;
    for (const listener of listeners) listener();
  };

  const live = (key: string): Entry<V> | undefined => {
    const entry = entries.get(key);
    if (!entry) return undefined;
    if (ttlMs !== undefined && Date.now() - entry.at > ttlMs) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };

  const write = (key: string, value: V) => {
    entries.delete(key);
    entries.set(key, { value, at: Date.now() });
    while (entries.size > max) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  const cache: AppCache<V> = {
    get(key) {
      const entry = live(key);
      if (!entry) return undefined;
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    peek(key) {
      return live(key)?.value;
    },
    has(key) {
      return live(key) !== undefined;
    },
    set(key, value, setOptions) {
      inflight.delete(key);
      write(key, value);
      changed(setOptions?.notify !== false);
    },
    delete(key) {
      inflight.delete(key);
      if (entries.delete(key)) changed();
    },
    clear() {
      inflight.clear();
      if (entries.size === 0) return;
      entries.clear();
      changed();
    },
    load(key, fetcher) {
      const pending = inflight.get(key);
      if (pending) return pending;
      let started: Promise<V>;
      try {
        started = fetcher();
      } catch (error) {
        return Promise.reject(error);
      }
      const request: Promise<V> = started.then(
        (value) => {
          if (inflight.get(key) === request) {
            inflight.delete(key);
            write(key, value);
            changed();
          }
          return value;
        },
        (error: unknown) => {
          if (inflight.get(key) === request) inflight.delete(key);
          throw error;
        }
      );
      inflight.set(key, request);
      return request;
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
        const entry = live(key);
        if (entry) {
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
    get version() {
      return version;
    },
    get size() {
      return entries.size;
    },
  };

  if (options.viewer) viewerCaches.add(cache);
  return cache;
}

/** Account switch or disconnect: drop every viewer-owned cache. */
export function clearViewerAppCaches(): void {
  for (const cache of viewerCaches) cache.clear();
}
