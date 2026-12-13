import { describe, expect, it, vi } from 'vitest';
import {
  MissingAccessKeyError,
  fetchAccessKeyNextNonce,
} from './near-access-key.js';

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

describe('fetchAccessKeyNextNonce missing key', () => {
  it('maps HTTP 200 result.error to a missing-key error', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        result: {
          error: 'access key ml-dsa-65:abc does not exist while viewing',
          block_height: 1,
        },
      })
    );
    await expect(
      fetchAccessKeyNextNonce(
        'alice.testnet',
        'ml-dsa-65:abc',
        'testnet',
        fetchImpl as unknown as typeof fetch
      )
    ).rejects.toBeInstanceOf(MissingAccessKeyError);
  });

  it('maps a top-level missing-key JSON-RPC error the same way', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        error: { message: 'Access key ed25519:abc does not exist' },
      })
    );
    await expect(
      fetchAccessKeyNextNonce(
        'alice.testnet',
        'ed25519:abc',
        'testnet',
        fetchImpl as unknown as typeof fetch
      )
    ).rejects.toThrow(/does not exist/);
  });

  it('still returns the next nonce when the key is present', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        result: { nonce: 4 },
      })
    );
    await expect(
      fetchAccessKeyNextNonce(
        'alice.testnet',
        'ed25519:abc',
        'testnet',
        fetchImpl as unknown as typeof fetch
      )
    ).resolves.toBe(4);
  });
});
