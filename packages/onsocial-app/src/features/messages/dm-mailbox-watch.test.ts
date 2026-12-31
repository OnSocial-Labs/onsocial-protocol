/** @vitest-environment jsdom */
import { OnSocialError } from '@onsocial/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newestDmMailboxId, runDmMailboxWatch } from './dm-mailbox-watch';

afterEach(() => {
  vi.useRealTimers();
});

describe('dm mailbox watch', () => {
  it('names the newest mailbox id', () => {
    expect(
      newestDmMailboxId([
        { id: 'a', createdAt: '2026-06-01T10:00:00.000Z' },
        { id: 'c', createdAt: '2026-06-02T10:00:00.000Z' },
        { id: 'b', createdAt: '2026-06-02T10:00:00.000Z' },
      ])
    ).toBe('c');
    expect(newestDmMailboxId([])).toBeNull();
  });

  it('sleeps after repeated changed answers instead of spinning', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const wait = vi.fn(async () => ({ changed: true }));
    const refresh = vi.fn(async () => undefined);
    runDmMailboxWatch({
      signal: abort.signal,
      latestId: () => 'm1',
      wait,
      refresh,
      fallbackMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(wait).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(wait).toHaveBeenCalledTimes(2);
    abort.abort();
  });

  it('falls back to the refresh interval on 404 and 405', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const wait = vi.fn(async () => {
      throw new OnSocialError(404, { error: 'missing' });
    });
    const refresh = vi.fn(async () => undefined);
    runDmMailboxWatch({
      signal: abort.signal,
      latestId: () => null,
      wait,
      refresh,
      fallbackMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(wait).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refresh).toHaveBeenCalled();
    expect(wait).toHaveBeenCalledTimes(1);
    abort.abort();
  });

  it('sleeps after a 429 instead of retrying at once', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const wait = vi.fn(async () => {
      throw new OnSocialError(429, { error: 'slow down' });
    });
    const refresh = vi.fn(async () => undefined);
    runDmMailboxWatch({
      signal: abort.signal,
      latestId: () => null,
      wait,
      refresh,
      fallbackMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(wait).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(wait).toHaveBeenCalledTimes(1);
    abort.abort();
  });
});
