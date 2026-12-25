import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearViewerAppCaches, createAppCache } from '@/lib/app-cache';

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
    const cache = createAppCache<number>({ max: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.size).toBe(2);
  });

  it('peek does not change recency', () => {
    const cache = createAppCache<number>({ max: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.peek('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(false);
  });

  it('keeps a stored null apart from a miss', () => {
    const cache = createAppCache<string | null>({ max: 2 });
    cache.set('a', null);
    expect(cache.has('a')).toBe(true);
    expect(cache.get('a')).toBeNull();
    expect(cache.get('missing')).toBeUndefined();
  });

  it('reads an expired entry as missing', () => {
    vi.useFakeTimers();
    const cache = createAppCache<number>({ max: 2, ttlMs: 1000 });
    cache.set('a', 1);
    vi.advanceTimersByTime(999);
    expect(cache.peek('a')).toBe(1);
    vi.advanceTimersByTime(2);
    expect(cache.peek('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('shares one request per key and stores the result', async () => {
    const cache = createAppCache<number>({ max: 2 });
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
    const cache = createAppCache<number>({ max: 2 });
    await expect(
      cache.load('a', async () => {
        throw new Error('down');
      })
    ).rejects.toThrow('down');
    expect(cache.has('a')).toBe(false);
    await expect(cache.load('a', async () => 3)).resolves.toBe(3);
  });

  it('rejects a fetcher that throws synchronously', async () => {
    const cache = createAppCache<number>({ max: 2 });
    await expect(
      cache.load('a', () => {
        throw new Error('bad key');
      })
    ).rejects.toThrow('bad key');
  });

  it('does not write a late result after delete or clear', async () => {
    const cache = createAppCache<number>({ max: 2 });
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
    const cache = createAppCache<string>({ max: 2 });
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
    const cache = createAppCache<number>({ max: 2 });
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
    const cache = createAppCache<number>({ max: 2 });
    const listener = vi.fn();
    cache.subscribe(listener);
    const before = cache.version;
    cache.set('a', 1, { notify: false });
    expect(cache.version).not.toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(cache.peek('a')).toBe(1);
  });

  it('loadMany fetches only keys neither stored nor loading, once', async () => {
    const cache = createAppCache<string>({ max: 10 });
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
    const cache = createAppCache<string>({ max: 10 });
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

  it('clears viewer caches on account switch and leaves the rest', () => {
    const viewer = createAppCache<number>({ max: 2, viewer: true });
    const shared = createAppCache<number>({ max: 2 });
    viewer.set('a', 1);
    shared.set('a', 1);
    clearViewerAppCaches();
    expect(viewer.size).toBe(0);
    expect(shared.get('a')).toBe(1);
  });
});
