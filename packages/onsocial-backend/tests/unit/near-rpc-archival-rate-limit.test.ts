import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNearRpc } from '../../../onsocial-rpc/src/index.ts';
import { isFleetRateLimitError } from '../../src/services/governance-dao-proposal-fleet-queue.js';

const PRIMARY = 'http://primary.example/rpc';
const ARCHIVAL = 'https://archival-rpc.testnet.near.org';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createNearRpc archival 429', () => {
  const previousArchival = process.env.NEAR_ARCHIVAL_RPC_URL;

  afterEach(() => {
    if (previousArchival == null) delete process.env.NEAR_ARCHIVAL_RPC_URL;
    else process.env.NEAR_ARCHIVAL_RPC_URL = previousArchival;
  });

  it('rethrows an archival 429 instead of the primary garbage-collected result', async () => {
    process.env.NEAR_ARCHIVAL_RPC_URL = ARCHIVAL;
    const fetchMock = vi.fn(async (url: unknown) => {
      if (String(url) === PRIMARY) {
        return jsonResponse({
          jsonrpc: '2.0',
          id: 'onsocial',
          error: {
            code: -32000,
            message: 'Server error',
            cause: { name: 'GARBAGE_COLLECTED_BLOCK' },
          },
        });
      }
      if (String(url) === ARCHIVAL) {
        return jsonResponse(
          { jsonrpc: '2.0', id: 'onsocial', error: { code: 429, message: '' } },
          429
        );
      }
      throw new Error(`unexpected fetch ${String(url)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const rpc = createNearRpc({
      network: 'testnet',
      primaryUrl: PRIMARY,
      endpoints: [{ url: PRIMARY }],
      maxRetries: 0,
      baseDelayMs: 0,
      timeoutMs: 1_000,
    });

    const error = await rpc
      .call('query', {
        request_type: 'call_function',
        block_id: 120,
        account_id: 'dao.testnet',
        method_name: 'get_policy',
        args_base64: '',
      })
      .then(
        () => null,
        (err: unknown) => err
      );

    expect(isFleetRateLimitError(error)).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/GARBAGE_COLLECTED/);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toContain(
      ARCHIVAL
    );
  });

  it('does not fail the primary over when archival returns 429', async () => {
    process.env.NEAR_ARCHIVAL_RPC_URL = ARCHIVAL;
    const endpoints = [
      'http://p0.example/rpc',
      'http://p1.example/rpc',
      'http://p2.example/rpc',
    ];
    const fetchMock = vi.fn(async (url: unknown) => {
      const target = String(url);
      if (target === endpoints[0]) {
        return jsonResponse({
          jsonrpc: '2.0',
          id: 'onsocial',
          error: {
            code: -32000,
            message: 'Server error',
            cause: { name: 'GARBAGE_COLLECTED_BLOCK' },
          },
        });
      }
      if (target === ARCHIVAL) {
        return jsonResponse(
          { jsonrpc: '2.0', id: 'onsocial', error: { code: 429, message: '' } },
          429
        );
      }
      throw new Error(`unexpected fetch ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const rpc = createNearRpc({
      network: 'testnet',
      primaryUrl: endpoints[0],
      endpoints: endpoints.map((url) => ({ url })),
      maxRetries: 0,
      baseDelayMs: 0,
      timeoutMs: 1_000,
    });

    const error = await rpc
      .call('query', {
        request_type: 'call_function',
        block_id: 120,
        account_id: 'dao.testnet',
        method_name: 'get_policy',
        args_base64: '',
      })
      .then(
        () => null,
        (err: unknown) => err
      );

    expect(isFleetRateLimitError(error)).toBe(true);
    expect((error as Error).message).toMatch(/HTTP 429/);
    expect(rpc.getActiveUrl()).toBe(endpoints[0]);
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]) === ARCHIVAL)
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]) === endpoints[1])
    ).toBe(false);
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]) === endpoints[2])
    ).toBe(false);

    fetchMock.mockImplementation(async (url: unknown) => {
      if (String(url) !== endpoints[0]) {
        throw new Error(`tip read left p0 for ${String(url)}`);
      }
      return jsonResponse({
        jsonrpc: '2.0',
        id: 'onsocial',
        result: { amount: '1' },
      });
    });

    await rpc.call('query', {
      request_type: 'view_account',
      finality: 'final',
      account_id: 'dao.testnet',
    });

    expect(rpc.getActiveUrl()).toBe(endpoints[0]);
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]) === ARCHIVAL)
    ).toHaveLength(1);
  });
});
