import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNearRpc } from '../../../onsocial-rpc/src/index.ts';

const endpoints = [
  { url: 'http://127.0.0.1:4011/one' },
  { url: 'http://127.0.0.1:4011/two' },
  { url: 'http://127.0.0.1:4011/three' },
];

function okResult(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 'onsocial',
      result: { amount: '1' },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createNearRpc circuit reopen', () => {
  it('retries the primary after the open window even if fallbacks keep failing', async () => {
    vi.useFakeTimers();
    let primaryUp = false;
    const fetchMock = vi.fn(async (url: unknown) => {
      if (String(url) === endpoints[0].url && primaryUp) return okResult();
      return new Response('slow down', { status: 429 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const rpc = createNearRpc({
      network: 'testnet',
      primaryUrl: endpoints[0].url,
      endpoints,
      timeoutMs: 20,
      baseDelayMs: 0,
      maxRetries: 0,
    });

    await rpc.call('status', []).then(
      () => null,
      () => null
    );
    fetchMock.mockClear();
    await rpc.call('status', []).then(
      () => null,
      () => null
    );
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toBe(endpoints[0].url);

    // A later fallback failure must not extend the open window. Measuring
    // from lastFailure would keep the primary skipped after this sequence.
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    fetchMock.mockClear();
    await rpc.call('status', []).then(
      () => null,
      () => null
    );
    expect(String(fetchMock.mock.calls[0]?.[0])).not.toBe(endpoints[0].url);

    primaryUp = true;
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1);
    fetchMock.mockClear();
    const result = await rpc.call('status', []);
    expect(result.result).toEqual({ amount: '1' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(endpoints[0].url);
  });
});
