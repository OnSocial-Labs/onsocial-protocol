// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKeyedLoad } from '@/hooks/use-keyed-load';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useKeyedLoad', () => {
  it('settles at once with no key and never loads', () => {
    const load = vi.fn();
    const { result } = renderHook(() => useKeyedLoad(null, load));
    expect(result.current).toMatchObject({ value: undefined, settled: true });
    expect(load).not.toHaveBeenCalled();
  });

  it('reads a new key as loading on the same render, not the old value', async () => {
    const loads = new Map<string, ReturnType<typeof deferred<string>>>();
    const load = (key: string) => {
      const d = deferred<string>();
      loads.set(key, d);
      return d.promise;
    };
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useKeyedLoad(id, load),
      { initialProps: { id: 'a' } }
    );
    expect(result.current.settled).toBe(false);
    await act(async () => loads.get('a')!.resolve('A'));
    expect(result.current).toMatchObject({ value: 'A', settled: true });

    rerender({ id: 'b' });
    expect(result.current).toMatchObject({ value: undefined, settled: false });
    await act(async () => loads.get('b')!.resolve('B'));
    expect(result.current.value).toBe('B');
  });

  it('drops a late answer for a key it already left', async () => {
    const a = deferred<string>();
    const b = deferred<string>();
    const load = (key: string) => (key === 'a' ? a.promise : b.promise);
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useKeyedLoad(id, load),
      { initialProps: { id: 'a' } }
    );
    rerender({ id: 'b' });
    await act(async () => b.resolve('B'));
    await act(async () => a.resolve('A'));
    expect(result.current.value).toBe('B');
  });

  it('settles empty when the load fails', async () => {
    const { result } = renderHook(() =>
      useKeyedLoad('a', () => Promise.reject(new Error('down')))
    );
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.value).toBeUndefined();
  });

  it('replaces the value for the current key', async () => {
    const { result } = renderHook(() => useKeyedLoad('a', async () => 'first'));
    await waitFor(() => expect(result.current.value).toBe('first'));
    act(() => result.current.replace('fresh'));
    expect(result.current).toMatchObject({ value: 'fresh', settled: true });
  });
});
