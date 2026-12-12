import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { randomBytes } from '@noble/hashes/utils';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToBase64 } from './bytes.js';
import {
  assertFullAccessKey,
  queryAccessKeyPermission,
  resetDmAccessPermissionCache,
} from './chain.js';
import {
  generateDmDevice,
  nep413Hash,
  signNep413,
  verifyNep413,
} from './crypto.js';
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  canonicalAcctMessage,
  dmAcctRecipient,
} from './domain.js';
import {
  accountPublicKey,
  buildDmDeviceRecord,
  canonicalAccountPublicKey,
  parseAccountPublicKey,
  verifyDmDeviceRecord,
} from './record.js';
function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

function missingKeyBody(publicKey: string) {
  return {
    jsonrpc: '2.0',
    id: 'onsocial-dm-access-key',
    result: {
      error: `access key ${publicKey} does not exist while viewing`,
      block_hash: '11111111111111111111111111111111',
      block_height: 1,
    },
  };
}

describe('queryAccessKeyPermission missing key', () => {
  beforeEach(() => {
    resetDmAccessPermissionCache();
  });

  it('treats HTTP 200 result.error as missing instead of RPC_FAILED', async () => {
    const publicKey = 'ed25519:11111111111111111111111111111111';
    const fetchImpl = vi.fn(async () =>
      jsonResponse(missingKeyBody(publicKey))
    );
    await expect(
      queryAccessKeyPermission({
        rpcUrl: 'https://rpc.example/missing-key',
        accountId: 'alice.testnet',
        publicKey,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toBe('missing');
  });

  it('treats an ML-DSA HTTP 200 result.error as missing', async () => {
    const publicKey = 'ml-dsa-65:2';
    const fetchImpl = vi.fn(async () =>
      jsonResponse(missingKeyBody(publicKey))
    );
    await expect(
      queryAccessKeyPermission({
        rpcUrl: 'https://rpc.example/missing-ml',
        accountId: 'alice.testnet',
        publicKey,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toBe('missing');
  });

  it('still treats a top-level JSON-RPC missing-key error as missing', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        error: {
          message: 'Access key ed25519:abc does not exist',
        },
      })
    );
    await expect(
      queryAccessKeyPermission({
        rpcUrl: 'https://rpc.example/body-error',
        accountId: 'alice.testnet',
        publicKey: 'ed25519:abc',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toBe('missing');
  });

  it('still returns FullAccess when the key is present', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        jsonrpc: '2.0',
        result: { permission: 'FullAccess' },
      })
    );
    await expect(
      queryAccessKeyPermission({
        rpcUrl: 'https://rpc.example/full',
        accountId: 'alice.testnet',
        publicKey: 'ed25519:abc',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toBe('FullAccess');
  });
});

describe('NEP-413 account keys', () => {
  const accountId = 'alice.testnet';
  const network = 'testnet' as const;
  const contractId = 'core.onsocial.testnet';
  let mlSecret: Uint8Array;
  let mlPublic: Uint8Array;

  beforeAll(() => {
    const key = ml_dsa65.keygen();
    mlSecret = key.secretKey;
    mlPublic = key.publicKey;
  });

  it('verifies an ed25519 NEP-413 signature and rejects a tampered one', () => {
    const keys = ed25519.keygen();
    const nonce = randomBytes(32);
    const signature = signNep413({
      secretKey: keys.secretKey,
      message: 'hello',
      nonce,
      recipient: 'onsocial-dm-v1:testnet:core.onsocial.testnet',
    });
    expect(
      verifyNep413({
        publicKey: keys.publicKey,
        message: 'hello',
        nonce,
        recipient: 'onsocial-dm-v1:testnet:core.onsocial.testnet',
        signature,
      })
    ).toBe(true);
    const tampered = new Uint8Array(signature);
    tampered[0] ^= 0xff;
    expect(
      verifyNep413({
        publicKey: keys.publicKey,
        message: 'hello',
        nonce,
        recipient: 'onsocial-dm-v1:testnet:core.onsocial.testnet',
        signature: tampered,
      })
    ).toBe(false);
  });

  it('verifies an ml-dsa-65 NEP-413 signature and rejects tamper, wrong key, and bad length', () => {
    expect(mlPublic.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
    const nonce = randomBytes(32);
    const recipient = dmAcctRecipient(network, contractId);
    const hash = nep413Hash('bind', nonce, recipient);
    const signature = ml_dsa65.sign(hash, mlSecret);
    expect(signature.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    expect(
      verifyNep413({
        publicKey: mlPublic,
        message: 'bind',
        nonce,
        recipient,
        signature,
      })
    ).toBe(true);
    expect(
      verifyNep413({
        publicKey: mlPublic,
        message: 'bind-tampered',
        nonce,
        recipient,
        signature,
      })
    ).toBe(false);
    const other = ml_dsa65.keygen();
    expect(
      verifyNep413({
        publicKey: other.publicKey,
        message: 'bind',
        nonce,
        recipient,
        signature,
      })
    ).toBe(false);
    expect(
      verifyNep413({
        publicKey: mlPublic.subarray(0, 32),
        message: 'bind',
        nonce,
        recipient,
        signature,
      })
    ).toBe(false);
    expect(parseAccountPublicKey('ml-dsa-65:111')).toBeNull();
    expect(parseAccountPublicKey('secp256k1:abcd')).toBeNull();
    const encoded = accountPublicKey(mlPublic);
    expect(encoded.startsWith('ml-dsa-65:')).toBe(true);
    expect(
      canonicalAccountPublicKey(
        `ML-DSA-65:${encoded.slice('ml-dsa-65:'.length)}`
      )
    ).toBe(encoded);
    expect(parseAccountPublicKey(encoded)).toEqual(mlPublic);
  });

  it('accepts an ml-dsa-65 acct_sig and keeps device mldsa null', () => {
    const device = generateDmDevice();
    const nonce = randomBytes(32);
    const recipient = dmAcctRecipient(network, contractId);
    const message = canonicalAcctMessage({
      accountId,
      deviceId: device.id,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
    });
    const signature = ml_dsa65.sign(
      nep413Hash(message, nonce, recipient),
      mlSecret
    );
    const record = buildDmDeviceRecord({
      accountId,
      network,
      contractId,
      device,
      acct: {
        nonce,
        publicKey: `ML-DSA-65:${accountPublicKey(mlPublic).slice('ml-dsa-65:'.length)}`,
        signature: bytesToBase64(signature),
      },
    });
    expect(record.mldsa).toBeNull();
    expect(record.acct_sig.public_key.startsWith('ml-dsa-65:')).toBe(true);
    expect(
      verifyDmDeviceRecord(record, accountId, { network, contractId }).ok
    ).toBe(true);
    const forged = bytesToBase64(new Uint8Array(ML_DSA_65_SIGNATURE_BYTES));
    expect(
      verifyDmDeviceRecord(
        {
          ...record,
          acct_sig: { ...record.acct_sig, signature: forged },
        },
        accountId
      ).ok
    ).toBe(false);
  });

  it('treats a FullAccess ml-dsa-65 key as an account key', async () => {
    const publicKey = accountPublicKey(mlPublic);
    await expect(
      assertFullAccessKey({
        accountId,
        publicKey: `ML-DSA-65:${publicKey.slice('ml-dsa-65:'.length)}`,
        network,
        verifier: async (input) => {
          expect(input.publicKey).toBe(publicKey);
          return 'FullAccess';
        },
      })
    ).resolves.toBeUndefined();
  });
});
