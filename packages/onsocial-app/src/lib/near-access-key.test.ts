import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  base58Encode,
  generateMlDsa65KeyFromSeed,
  mlDsa65PublicKeyHandle,
} from '@onsocial/sdk/advanced';

const { call } = vi.hoisted(() => ({ call: vi.fn() }));

vi.mock('@onsocial/rpc', () => ({
  createBffNearRpcClient: () => ({ call }),
  createConfiguredNearRpc: () => ({ call }),
  resolveNearRpcBffEndpoint: () => '/api/near/rpc',
}));

import {
  accountOwnsPublicKey,
  listAccessKeyPublicKeys,
} from '@/lib/near-access-key';

const SEED = new Uint8Array(32).fill(4);

describe('access key list permission and ml-dsa handles', () => {
  beforeEach(() => {
    call.mockReset();
  });

  it('keeps FullAccess and FunctionCall on the listed keys', async () => {
    call.mockResolvedValue({
      result: {
        keys: [
          {
            public_key: 'ed25519:11111111111111111111111111111111',
            access_key: { nonce: 1, permission: 'FullAccess' },
          },
          {
            public_key: 'ml-dsa-65-hash:11111111111111111111111111111111',
            access_key: {
              nonce: 2,
              permission: {
                FunctionCall: {
                  receiver_id: 'core.onsocial.testnet',
                  method_names: ['execute_session'],
                  allowance: '1',
                },
              },
            },
          },
        ],
      },
    });
    await expect(listAccessKeyPublicKeys('alice.testnet')).resolves.toEqual([
      {
        publicKey: 'ed25519:11111111111111111111111111111111',
        permission: 'FullAccess',
      },
      {
        publicKey: 'ml-dsa-65-hash:11111111111111111111111111111111',
        permission: 'FunctionCall',
      },
    ]);
  });

  it('matches a full ml-dsa-65 key to its listed handle', async () => {
    const key = await generateMlDsa65KeyFromSeed(SEED);
    const handle = `ml-dsa-65-hash:${base58Encode(mlDsa65PublicKeyHandle(decodeKey(key.publicKey)))}`;
    call.mockResolvedValue({
      result: {
        keys: [
          {
            public_key: handle,
            access_key: { permission: 'FullAccess' },
          },
        ],
      },
    });
    await expect(
      accountOwnsPublicKey('alice.testnet', key.publicKey)
    ).resolves.toBe(true);
    await expect(
      accountOwnsPublicKey(
        'alice.testnet',
        'ed25519:11111111111111111111111111111111'
      )
    ).resolves.toBe(false);
  });
});

function decodeKey(publicKey: string): Uint8Array {
  const encoded = publicKey.slice(publicKey.indexOf(':') + 1);
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const map = new Map([...alphabet].map((char, index) => [char, index]));
  let zeros = 0;
  while (zeros < encoded.length && encoded[zeros] === '1') zeros += 1;
  const size = Math.ceil((encoded.length * 733) / 1000) + 1;
  const bytes = new Uint8Array(size);
  let length = 0;
  for (let i = zeros; i < encoded.length; i += 1) {
    let carry = map.get(encoded[i] ?? '') ?? -1;
    if (carry < 0) throw new Error('bad base58');
    let j = 0;
    for (
      let k = size - 1;
      (carry !== 0 || j < length) && k >= 0;
      k -= 1, j += 1
    ) {
      carry += 58 * bytes[k];
      bytes[k] = carry & 0xff;
      carry >>= 8;
    }
    length = j;
  }
  let start = size - length;
  while (start < size && bytes[start] === 0) start += 1;
  const out = new Uint8Array(zeros + (size - start));
  out.set(bytes.subarray(start), zeros);
  return out;
}
