import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appCacheStats,
  clearViewerAppCaches,
  createAppCache,
} from '@/lib/app-cache';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createAppCache', () => {
  it('drops the least recently used entry past the cap', () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.size).toBe(2);
  });

  it('peek does not change recency', () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.peek('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(false);
  });

  it('keeps a stored null apart from a miss', () => {
    const cache = createAppCache<string | null>({ name: 'test', max: 2 });
    cache.set('a', null);
    expect(cache.has('a')).toBe(true);
    expect(cache.get('a')).toBeNull();
    expect(cache.get('missing')).toBeUndefined();
  });

  it('reads an expired entry as missing', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({ name: 'test', max: 2, ttlMs: 1000 });
    cache.set('a', 1);
    vi.advanceTimersByTime(999);
    expect(cache.peek('a')).toBe(1);
    vi.advanceTimersByTime(2);
    expect(cache.peek('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('shares one request per key and stores the result', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const fetcher = vi.fn(async () => 7);
    const [first, second] = await Promise.all([
      cache.load('a', fetcher),
      cache.load('a', fetcher),
    ]);
    expect(first).toBe(7);
    expect(second).toBe(7);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.get('a')).toBe(7);
  });

  it('does not store a failure and lets the next load retry', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    await expect(
      cache.load('a', async () => {
        throw new Error('down');
      })
    ).rejects.toThrow('down');
    expect(cache.has('a')).toBe(false);
    await expect(cache.load('a', async () => 3)).resolves.toBe(3);
  });

  it('rejects a fetcher that throws synchronously', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    await expect(
      cache.load('a', () => {
        throw new Error('bad key');
      })
    ).rejects.toThrow('bad key');
  });

  it('does not write a late result after delete or clear', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const late = deferred<number>();
    const request = cache.load('a', () => late.promise);
    cache.delete('a');
    late.resolve(1);
    await expect(request).resolves.toBe(1);
    expect(cache.has('a')).toBe(false);

    const cleared = deferred<number>();
    const next = cache.load('b', () => cleared.promise);
    cache.clear();
    cleared.resolve(2);
    await next;
    expect(cache.has('b')).toBe(false);
  });

  it('keeps a newer set over a load that was already in flight', async () => {
    const cache = createAppCache<string>({ name: 'test', max: 2 });
    const stale = deferred<string>();
    const request = cache.load('a', () => stale.promise);
    cache.set('a', 'seeded');
    stale.resolve('stale');
    await expect(request).resolves.toBe('stale');
    expect(cache.get('a')).toBe('seeded');
    const fetcher = vi.fn(async () => 'fresh');
    await cache.load('a', fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('notifies subscribers on change and stops after unsubscribe', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const listener = vi.fn();
    const unsubscribe = cache.subscribe(listener);
    cache.set('a', 1);
    await cache.load('b', async () => 2);
    cache.delete('a');
    cache.delete('missing');
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    cache.clear();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('a quiet set moves the version and calls no listener', () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const listener = vi.fn();
    cache.subscribe(listener);
    const before = cache.version;
    cache.set('a', 1, { notify: false });
    expect(cache.version).not.toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(cache.peek('a')).toBe(1);
  });

  it('loadMany fetches only keys neither stored nor loading, once', async () => {
    const cache = createAppCache<string>({ name: 'test', max: 10 });
    cache.set('a', 'A');
    const b = deferred<string>();
    const bLoad = cache.load('b', () => b.promise);
    const fetcher = vi.fn(async (missing: string[]) =>
      Object.fromEntries(missing.map((key) => [key, key.toUpperCase()]))
    );
    const many = cache.loadMany(['a', 'b', 'c', 'd', 'c'], fetcher);
    b.resolve('B');
    await bLoad;
    await expect(many).resolves.toEqual({ a: 'A', b: 'B', c: 'C', d: 'D' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(['c', 'd']);
    expect(cache.peek('d')).toBe('D');
  });

  it('loadMany leaves out and does not store what the fetch missed', async () => {
    const cache = createAppCache<string>({ name: 'test', max: 10 });
    await expect(
      cache.loadMany(['a', 'b'], async () => ({ a: 'A' }))
    ).resolves.toEqual({ a: 'A' });
    expect(cache.has('b')).toBe(false);
    await expect(
      cache.loadMany(['c'], async () => {
        throw new Error('offline');
      })
    ).resolves.toEqual({});
    expect(cache.has('c')).toBe(false);
  });

  it('keeps no viewer data during a server render; public seeds still land', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    try {
      const viewer = createAppCache<number>({
        name: 'test',
        max: 2,
        viewer: true,
      });
      viewer.set('a', 1);
      expect(viewer.peek('a')).toBeUndefined();
      const fetcher = vi.fn(async () => 2);
      await expect(viewer.load('b', fetcher)).resolves.toBe(2);
      await viewer.load('b', fetcher);
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(viewer.size).toBe(0);

      const shared = createAppCache<number>({ name: 'test', max: 2 });
      shared.set('a', 1);
      expect(shared.peek('a')).toBe(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('wakes only the listeners of the keys that changed, once each', () => {
    const cache = createAppCache<number>({ name: 'test', max: 10 });
    const onA = vi.fn();
    const onAB = vi.fn();
    const all = vi.fn();
    cache.subscribeKeys(['a'], onA);
    const stop = cache.subscribeKeys(['a', 'b'], onAB);
    cache.subscribe(all);
    cache.set('c', 3);
    expect(onA).not.toHaveBeenCalled();
    expect(onAB).not.toHaveBeenCalled();
    cache.setMany({ a: 1, b: 2 });
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onAB).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledTimes(2);
    stop();
    cache.clear();
    expect(onA).toHaveBeenCalledTimes(2);
    expect(onAB).toHaveBeenCalledTimes(1);
  });

  it('stamps change per key on write and drop to 0 when gone', () => {
    const cache = createAppCache<number>({ name: 'test', max: 1 });
    expect(cache.stamp('a')).toBe(0);
    cache.set('a', 1, { notify: false });
    const first = cache.stamp('a');
    expect(first).toBeGreaterThan(0);
    cache.set('a', 1);
    expect(cache.stamp('a')).toBeGreaterThan(first);
    cache.set('b', 2);
    expect(cache.stamp('a')).toBe(0);
  });

  it('serves a stale value and refreshes it once in the background', async () => {
    vi.useFakeTimers();
    const cache = createAppCache<string>({
      name: 'test',
      max: 2,
      staleMs: 1_000,
      ttlMs: 10_000,
    });
    cache.set('a', 'old');
    const fetcher = vi.fn(async () => 'new');
    expect(cache.read('a', fetcher)).toBe('old');
    expect(fetcher).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_001);
    expect(cache.stale('a')).toBe(true);
    expect(cache.read('a', fetcher)).toBe('old');
    expect(cache.read('a', fetcher)).toBe('old');
    await vi.runAllTimersAsync();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.peek('a')).toBe('new');
    expect(cache.stale('a')).toBe(false);
  });

  it('aborts the shared request only when every caller has left', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    let seen: AbortSignal | undefined;
    const fetcher = (signal: AbortSignal) => {
      seen = signal;
      return new Promise<number>(() => undefined);
    };
    const first = new AbortController();
    const second = new AbortController();
    const a = cache.load('k', fetcher, { signal: first.signal });
    const b = cache.load('k', fetcher, { signal: second.signal });
    first.abort();
    await expect(a).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen?.aborted).toBe(false);
    second.abort();
    await expect(b).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen?.aborted).toBe(true);
  });

  it('never aborts a request a caller joined without a signal', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const done = deferred<number>();
    let seen: AbortSignal | undefined;
    const fetcher = (signal: AbortSignal) => {
      seen = signal;
      return done.promise;
    };
    const leaving = new AbortController();
    const left = cache.load('k', fetcher, { signal: leaving.signal });
    const kept = cache.load('k', fetcher);
    leaving.abort();
    await expect(left).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen?.aborted).toBe(false);
    done.resolve(5);
    await expect(kept).resolves.toBe(5);
    expect(cache.peek('k')).toBe(5);
  });

  it('finish keeps the request running for the cache after its caller left', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    const done = deferred<number>();
    let seen: AbortSignal | undefined;
    const leaving = new AbortController();
    const left = cache.load(
      'k',
      (signal) => {
        seen = signal;
        return done.promise;
      },
      { signal: leaving.signal, finish: true }
    );
    leaving.abort();
    await expect(left).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen?.aborted).toBe(false);
    done.resolve(7);
    await done.promise;
    await Promise.resolve();
    expect(cache.peek('k')).toBe(7);
  });

  it('evicts by weight and keeps the newest entry even when it alone is over', () => {
    const cache = createAppCache<number[]>({
      name: 'test',
      max: 10,
      weigh: (items) => items.length,
      maxWeight: 5,
    });
    cache.set('a', [1, 2]);
    cache.set('b', [1, 2]);
    cache.set('c', [1, 2]);
    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
    cache.set('huge', [1, 2, 3, 4, 5, 6, 7]);
    expect(cache.size).toBe(1);
    expect(cache.has('huge')).toBe(true);
  });

  it('prune drops expired entries before they are read', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({
      name: 'test',
      max: 5,
      ttlMs: 1_000,
    });
    cache.set('a', 1);
    vi.advanceTimersByTime(1_001);
    cache.set('b', 2);
    expect(cache.size).toBe(2);
    cache.prune();
    expect(cache.size).toBe(1);
  });

  it('lists named caches with size and hit counts', () => {
    const cache = createAppCache<number>({ name: 'test:stats', max: 3 });
    cache.set('a', 1);
    cache.get('a');
    cache.get('missing');
    expect(appCacheStats()).toContainEqual(
      expect.objectContaining({
        name: 'test:stats',
        size: 1,
        max: 3,
        hits: 1,
        misses: 1,
      })
    );
  });

  it('clears viewer caches on account switch and leaves the rest', () => {
    const viewer = createAppCache<number>({
      name: 'test',
      max: 2,
      viewer: true,
    });
    const shared = createAppCache<number>({ name: 'test', max: 2 });
    viewer.set('a', 1);
    shared.set('a', 1);
    clearViewerAppCaches();
    expect(viewer.size).toBe(0);
    expect(shared.get('a')).toBe(1);
  });

  it('drops an entry five minutes after the last read', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    cache.set('a', 1);
    vi.advanceTimersByTime(4 * 60_000);
    expect(cache.peek('a')).toBe(1);
    vi.advanceTimersByTime(4 * 60_000);
    expect(cache.peek('a')).toBe(1);
    vi.advanceTimersByTime(5 * 60_000 + 1);
    expect(cache.peek('a')).toBeUndefined();
    vi.useRealTimers();
  });

  it('keeps a session entry that opted out of the idle window', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({
      name: 'test',
      max: 2,
      idleMs: null,
    });
    cache.set('a', 1);
    vi.advanceTimersByTime(6 * 60_000);
    cache.prune();
    expect(cache.peek('a')).toBe(1);
    vi.useRealTimers();
  });

  it('drops idle entries on prune even when the cache has no write ttl', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({ name: 'test', max: 2 });
    cache.set('a', 1);
    vi.advanceTimersByTime(5 * 60_000 + 1);
    cache.prune();
    expect(cache.size).toBe(0);
    vi.useRealTimers();
  });

  it('lists unexpired keys without reordering', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({ name: 'test', max: 3, ttlMs: 100 });
    cache.set('old', 1);
    vi.advanceTimersByTime(80);
    cache.set('a', 2);
    cache.set('b', 3);
    vi.advanceTimersByTime(40);
    expect(cache.keys()).toEqual(['a', 'b']);
    cache.set('c', 4);
    expect(cache.has('a')).toBe(true);
    vi.useRealTimers();
  });

  it('lists a key still loading so a walk can cancel it', async () => {
    const cache = createAppCache<number>({ name: 'test', max: 3 });
    cache.set('a', 1);
    const done = deferred<number>();
    const pending = cache.load('b', () => done.promise);
    expect(cache.keys()).toEqual(['a', 'b']);
    cache.delete('b');
    done.resolve(2);
    await pending;
    expect(cache.has('b')).toBe(false);
  });

  it('clears without notifying when asked', () => {
    const cache = createAppCache<number>({ name: 'test', max: 3 });
    const listener = vi.fn();
    cache.subscribe(listener);
    cache.set('a', 1, { notify: false });
    cache.clear({ notify: false });
    expect(cache.size).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps every instance of a per-panel cache registered', () => {
    const first = createAppCache<number>({
      name: 'test:panel',
      max: 2,
      viewer: true,
    });
    const second = createAppCache<number>({
      name: 'test:panel',
      max: 2,
      viewer: true,
    });
    first.set('a', 1);
    second.set('a', 1);
    expect(
      appCacheStats().filter((stats) => stats.name === 'test:panel')
    ).toHaveLength(2);
    clearViewerAppCaches();
    expect(first.size).toBe(0);
    expect(second.size).toBe(0);
  });
});
