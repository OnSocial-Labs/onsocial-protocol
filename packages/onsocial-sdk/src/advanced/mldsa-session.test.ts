import { describe, expect, it } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import {
  MemoryKeyStore,
  generateEd25519Key,
  generateMlDsa65Key,
  generateMlDsa65KeyFromSeed,
  localStorageKeyStore,
  persistSessionFromKey,
  restoreMlDsa65Key,
  restoreSession,
  restoreSessionKey,
} from './bootstrap.js';
import type { StoredSession } from './session-store.js';

const SEED = new Uint8Array(32).fill(9);

describe('ml-dsa-65 session seed storage', () => {
  it('stores only the 32-byte seed and re-derives the same public key', async () => {
    const generated = await generateMlDsa65KeyFromSeed(SEED);
    expect(generated.publicKey.startsWith('ml-dsa-65:')).toBe(true);
    expect(generated.secretSeedB64u).toHaveLength(43);
    expect(generated.secretSeedB64u.length).toBeLessThan(80);

    const restored = await restoreMlDsa65Key(
      generated.secretSeedB64u,
      generated.publicKey
    );
    expect(restored.publicKey).toBe(generated.publicKey);
    const message = new TextEncoder().encode('nep366');
    const signature = await restored.sign(message);
    expect(signature).toHaveLength(3309);
    const raw = generated.publicKey.slice('ml-dsa-65:'.length);
    const publicKey = base58Decode(raw);
    expect(ml_dsa65.verify(signature, message, publicKey)).toBe(true);

    const again = await generateMlDsa65KeyFromSeed(SEED);
    expect(again.publicKey).toBe(generated.publicKey);
    expect(again.secretSeedB64u).toBe(generated.secretSeedB64u);
  });

  it('rejects a seed that does not re-derive the stored public key', async () => {
    const generated = await generateMlDsa65KeyFromSeed(SEED);
    const other = await generateMlDsa65KeyFromSeed(new Uint8Array(32).fill(3));
    await expect(
      restoreMlDsa65Key(other.secretSeedB64u, generated.publicKey)
    ).rejects.toThrow(/does not match the stored seed/);
  });

  it('keeps an existing ed25519 session on the ed25519 restore path', async () => {
    const ed = await generateEd25519Key();
    const restored = await restoreSessionKey(ed.secretSeedB64u, ed.publicKey);
    expect(restored.publicKey).toBe(ed.publicKey);
    expect(await restored.sign(new Uint8Array([1]))).toHaveLength(64);

    const store = new MemoryKeyStore();
    const session = await persistSessionFromKey({
      network: 'testnet',
      accountId: 'alice.testnet',
      contract: 'core',
      path: 'alice.testnet/',
      functionCallKey: {
        methodNames: ['execute_session'],
        allowanceYocto: '1000',
      },
      storageDepositYocto: '0',
      firstParty: true,
      sessionKey: ed,
      store,
      now: Date.now(),
      ttlMs: 60_000,
    });
    expect(session.key.publicKey.startsWith('ed25519:')).toBe(true);
    const roundTrip = await restoreSession({
      store,
      accountId: 'alice.testnet',
      contract: 'core',
      path: 'alice.testnet/',
    });
    expect(roundTrip?.key.publicKey).toBe(ed.publicKey);
  });

  it('refuses to persist an expanded ml-dsa secret as the seed', async () => {
    const generated = await generateMlDsa65KeyFromSeed(SEED);
    const expanded = ml_dsa65.keygen(SEED).secretKey;
    await expect(
      persistSessionFromKey({
        network: 'testnet',
        accountId: 'alice.testnet',
        contract: 'core',
        path: 'alice.testnet/',
        functionCallKey: {
          methodNames: ['execute_session'],
          allowanceYocto: null,
        },
        storageDepositYocto: '0',
        firstParty: true,
        sessionKey: {
          ...generated,
          secretSeedB64u: base64Url(expanded),
        },
      })
    ).rejects.toThrow(/32-byte seed/);
  });

  it('round-trips an ml-dsa session through the store with the full public key', async () => {
    const generated = await generateMlDsa65Key();
    const store = new MemoryKeyStore();
    await persistSessionFromKey({
      network: 'testnet',
      accountId: 'alice.testnet',
      contract: 'core',
      path: 'alice.testnet/',
      functionCallKey: {
        methodNames: ['execute_session'],
        allowanceYocto: '1000',
      },
      storageDepositYocto: '0',
      firstParty: true,
      sessionKey: generated,
      store,
      now: Date.now(),
      ttlMs: 60_000,
    });
    const stored = await store.get('alice.testnet|core|alice.testnet/');
    expect(stored?.publicKey).toBe(generated.publicKey);
    expect(stored?.publicKey.length).toBeGreaterThan(2500);
    expect(stored?.secretSeedB64u).toHaveLength(43);
    const restored = await restoreSession({
      store,
      accountId: 'alice.testnet',
      contract: 'core',
      path: 'alice.testnet/',
    });
    expect(restored?.key.publicKey).toBe(generated.publicKey);
  });
});

describe('localStorageKeyStore guards', () => {
  it('treats a throwing storage getter as unavailable', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage'
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      expect(() => localStorageKeyStore()).toThrow(/not available/);
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });

  it('catches getItem, setItem, and removeItem failures', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage'
    );
    const storage = {
      getItem() {
        throw new Error('get denied');
      },
      setItem() {
        throw new Error('set denied');
      },
      removeItem() {
        throw new Error('remove denied');
      },
      key() {
        return null;
      },
      length: 0,
      clear() {},
    } as Storage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: storage,
    });
    try {
      const store = localStorageKeyStore('test.');
      await expect(store.get('id')).resolves.toBeNull();
      await expect(store.set('id', { v: 2 } as StoredSession)).rejects.toThrow(
        /set denied/
      );
      await expect(store.delete('id')).resolves.toBeUndefined();
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });
});

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base58Decode(value: string): Uint8Array {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const map = new Map([...alphabet].map((char, index) => [char, index]));
  let zeros = 0;
  while (zeros < value.length && value[zeros] === '1') zeros += 1;
  const size = Math.ceil((value.length * 733) / 1000) + 1;
  const bytes = new Uint8Array(size);
  let length = 0;
  for (let i = zeros; i < value.length; i += 1) {
    let carry = map.get(value[i] ?? '') ?? -1;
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
