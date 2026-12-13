import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from './bytes.js';
import { loadVerifiedDmDevice, listDmDeviceRecords } from './chain.js';
import { signNep413 } from './crypto.js';
import {
  DM_ACCT_CALLBACK_URL_MAX,
  DM_ACCT_CALLBACK_URL_WRITE_MAX,
  DM_V1_DOMAIN,
  DM_V1_MESSAGE_DOMAIN,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  bytesToHex,
  canonicalAcctMessage,
  canonicalMessageBytes,
  dmAcctRecipient,
  dmDevicePath,
  dmDevicePqPath,
} from './domain.js';
import {
  DmModule,
  accountPublicKey,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  generateDmDevice,
  mldsaSha256Hex,
  openDmText,
  sealDmMessage,
  verifyDmDeviceRecord,
  verifyDmEnvelopeSignature,
  verifyDmPqCompanion,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
} from './index.js';
import {
  historyGrantForMessage,
  openHistoryGrantText,
  verifyRestoredMessageSignature,
} from './backup.js';

const network = 'testnet' as const;
const contractId = 'core.onsocial.testnet';

function wallet() {
  const device = generateDmDevice();
  return device;
}

function signRecord(input: {
  accountId: string;
  device: DmDeviceKeys;
  mldsaSha256?: string;
  callbackUrl?: string;
}): DmDeviceRecord {
  const nonce = new Uint8Array(32);
  const signer = wallet();
  const message = canonicalAcctMessage({
    accountId: input.accountId,
    deviceId: input.device.id,
    ed25519PublicKeyB64: bytesToBase64(input.device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(input.device.mlKemPublicKey),
    network,
    contractId,
    ...(input.mldsaSha256 ? { mldsaSha256: input.mldsaSha256 } : {}),
  });
  return buildDmDeviceRecord({
    accountId: input.accountId,
    network,
    contractId,
    device: input.device,
    callbackUrl: input.callbackUrl,
    ...(input.mldsaSha256 ? { mldsaSha256: input.mldsaSha256 } : {}),
    acct: {
      nonce,
      publicKey: accountPublicKey(signer.ed25519PublicKey),
      signature: bytesToBase64(
        signNep413({
          secretKey: signer.ed25519SecretKey,
          message,
          nonce,
          recipient: dmAcctRecipient(network, contractId),
          callbackUrl: input.callbackUrl,
        })
      ),
    },
  });
}

function companion(deviceId: string, publicKey: Uint8Array) {
  return {
    v: 1 as const,
    device_id: deviceId,
    mldsa: bytesToBase64(publicKey),
  };
}

function routeFetch(
  handler: (args: Record<string, unknown>) => unknown
): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      params?: { args_base64?: string };
    };
    const args = JSON.parse(
      Buffer.from(body.params?.args_base64 ?? '', 'base64').toString('utf8')
    ) as Record<string, unknown>;
    const payload = JSON.stringify(handler(args));
    const bytes = Array.from(new TextEncoder().encode(payload));
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: { result: bytes } }),
    };
  }) as typeof fetch;
}

function fieldsOf(sealed: ReturnType<typeof sealDmMessage>) {
  return {
    id: sealed.id,
    senderAccountId: sealed.senderAccountId,
    senderDeviceId: sealed.senderDeviceId,
    recipientAccountId: sealed.recipientAccountId,
    nonce: sealed.nonce,
    ciphertext: sealed.ciphertext,
    wrapCommitments: sealed.wrapHashes,
  };
}

function pqSignature(
  sealed: ReturnType<typeof sealDmMessage>,
  secretKey: Uint8Array
): string {
  return bytesToBase64(
    ml_dsa65.sign(
      canonicalMessageBytes({ ...fieldsOf(sealed), alg: 'ml-dsa-65' }),
      secretKey
    )
  );
}

describe('DM v1 ML-DSA-65 readers', () => {
  const pq = ml_dsa65.keygen();
  const hash = mldsaSha256Hex(pq.publicKey);

  it('verifies a companion key and skips a missing, malformed, or mismatched one', () => {
    expect(pq.publicKey.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
    const device = generateDmDevice();
    const record = signRecord({
      accountId: 'alice.testnet',
      device,
      mldsaSha256: hash,
    });
    expect(record.mldsa).toBeNull();
    expect(record.mldsa_sha256).toBe(hash);
    const bound = verifyDmPqCompanion(
      record,
      companion(device.id, pq.publicKey)
    );
    expect(bound.ok).toBe(true);
    if (bound.ok)
      expect(bytesToHex(bound.mldsa)).toBe(bytesToHex(pq.publicKey));
    expect(verifyDmPqCompanion(record, null).ok).toBe(false);
    expect(
      verifyDmPqCompanion(record, {
        v: 1,
        device_id: 'ab'.repeat(32),
        mldsa: bytesToBase64(pq.publicKey),
      }).ok
    ).toBe(false);
    expect(
      verifyDmPqCompanion(record, {
        v: 1,
        device_id: device.id,
        mldsa: bytesToBase64(pq.publicKey.subarray(0, 32)),
      }).ok
    ).toBe(false);
    const other = ml_dsa65.keygen();
    expect(
      verifyDmPqCompanion(record, companion(device.id, other.publicKey)).ok
    ).toBe(false);
  });

  it('keeps a legacy account message byte-for-byte and rejects an oversized callback', () => {
    const device = generateDmDevice();
    const legacy = canonicalAcctMessage({
      accountId: 'alice.testnet',
      deviceId: device.id,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
    });
    expect(legacy).toBe(
      [
        'onsocial-dm-v1:acct',
        'v:1',
        'account:alice.testnet',
        `device:${device.id}`,
        'network:testnet',
        `contract:${contractId}`,
        `ed25519:${bytesToBase64(device.ed25519PublicKey)}`,
        `ml_kem1024:${bytesToBase64(device.mlKemPublicKey)}`,
      ].join('\n')
    );
    expect(legacy).not.toContain('mldsa_sha256');
    const withHash = canonicalAcctMessage({
      accountId: 'alice.testnet',
      deviceId: device.id,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
      mldsaSha256: hash,
    });
    expect(withHash).toBe(`${legacy}\nmldsa_sha256:${hash}`);

    const signed = signRecord({ accountId: 'alice.testnet', device });
    expect(verifyDmDeviceRecord(signed, 'alice.testnet').ok).toBe(true);
    const stored = signRecord({
      accountId: 'alice.testnet',
      device,
      callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_WRITE_MAX + 1),
    });
    expect(stored.acct_sig.callback_url).toHaveLength(
      DM_ACCT_CALLBACK_URL_WRITE_MAX + 1
    );
    expect(verifyDmDeviceRecord(stored, 'alice.testnet').ok).toBe(true);
    const atReadCap = signRecord({
      accountId: 'alice.testnet',
      device,
      callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX),
    });
    expect(verifyDmDeviceRecord(atReadCap, 'alice.testnet').ok).toBe(true);
    const huge = {
      ...signed,
      acct_sig: {
        ...signed.acct_sig,
        callback_url: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX + 1),
      },
    };
    const rejected = verifyDmDeviceRecord(huge, 'alice.testnet');
    expect(rejected.ok).toBe(false);
    expect(huge.acct_sig.callback_url).toHaveLength(
      DM_ACCT_CALLBACK_URL_MAX + 1
    );

    const callbackUrl = 'https://wallet.test/callback';
    const withCallback = signRecord({
      accountId: 'alice.testnet',
      device,
      callbackUrl,
    });
    expect(withCallback.acct_sig.callback_url).toBe(callbackUrl);
    expect(verifyDmDeviceRecord(withCallback, 'alice.testnet').ok).toBe(true);
  });

  it('picks the message algorithm from the device record, not the signature length', () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      plaintext: 'mixed',
    });
    expect(base64ToBytes(sealed.signature)?.length).toBe(
      ED25519_SIGNATURE_BYTES
    );
    const legacyBytes = canonicalMessageBytes(fieldsOf(sealed));
    const pqBytes = canonicalMessageBytes({
      ...fieldsOf(sealed),
      alg: 'ml-dsa-65',
    });
    expect(new TextDecoder().decode(legacyBytes)).not.toContain('alg:');
    expect(new TextDecoder().decode(pqBytes)).toContain('\nalg:ml-dsa-65\n');
    const mldsaSig = base64ToBytes(pqSignature(sealed, pq.secretKey));
    expect(mldsaSig?.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    expect(
      verifyDmEnvelopeSignature({
        ...fieldsOf(sealed),
        signature: mldsaSig!,
        alg: 'ml-dsa-65',
        ed25519PublicKey: alice.ed25519PublicKey,
        mldsaPublicKey: pq.publicKey,
      })
    ).toBe(true);
    expect(
      verifyDmEnvelopeSignature({
        ...fieldsOf(sealed),
        signature: base64ToBytes(sealed.signature)!,
        alg: 'ml-dsa-65',
        ed25519PublicKey: alice.ed25519PublicKey,
        mldsaPublicKey: pq.publicKey,
      })
    ).toBe(false);
    expect(
      verifyDmEnvelopeSignature({
        ...fieldsOf(sealed),
        signature: mldsaSig!,
        alg: 'ed25519',
        ed25519PublicKey: alice.ed25519PublicKey,
        mldsaPublicKey: null,
      })
    ).toBe(false);
    expect(() =>
      openDmText({
        envelope: {
          ...sealed,
          signature: pqSignature(sealed, pq.secretKey),
          wraps: sealed.wraps.filter(
            (wrap) => wrap.recipientDeviceId === bob.id
          ),
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
        senderMldsaPublicKey: pq.publicKey,
      })
    ).not.toThrow();
    expect(() =>
      openDmText({
        envelope: {
          ...sealed,
          wraps: sealed.wraps.filter(
            (wrap) => wrap.recipientDeviceId === bob.id
          ),
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
        senderMldsaPublicKey: pq.publicKey,
      })
    ).toThrow(/signature/i);
    expect(
      openDmText({
        envelope: {
          ...sealed,
          wraps: sealed.wraps.filter(
            (wrap) => wrap.recipientDeviceId === bob.id
          ),
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toBe('mixed');
  });

  it('loads the companion when mldsa_sha256 is set and skips a bad one in a list', async () => {
    const accountId = 'alice.testnet';
    const legacyDevice = generateDmDevice();
    const pqDevice = generateDmDevice();
    const broken = generateDmDevice();
    const legacy = signRecord({ accountId, device: legacyDevice });
    const pqRecord = signRecord({
      accountId,
      device: pqDevice,
      mldsaSha256: hash,
    });
    const brokenRecord = signRecord({
      accountId,
      device: broken,
      mldsaSha256: hash,
    });
    const prefix = `${accountId}/dm_device/`;
    const fetchImpl = routeFetch((args) => {
      const key = typeof args.key === 'string' ? args.key : '';
      if (key === dmDevicePqPath(pqDevice.id)) {
        return { value: companion(pqDevice.id, pq.publicKey), deleted: false };
      }
      if (key === dmDevicePqPath(broken.id)) {
        return {
          value: companion(broken.id, ml_dsa65.keygen().publicKey),
          deleted: false,
        };
      }
      if (typeof args.prefix === 'string') {
        return [
          { key: `${prefix}${legacy.device_id}`, value: legacy },
          { key: `${prefix}${pqRecord.device_id}`, value: pqRecord },
          { key: `${prefix}${brokenRecord.device_id}`, value: brokenRecord },
        ];
      }
      return { value: null, deleted: true };
    });
    const listed = await listDmDeviceRecords({
      accountId,
      network,
      contractId,
      fetchImpl,
      rpcUrls: ['https://rpc.test'],
      verifier: async () => 'FullAccess',
    });
    expect(listed.map((record) => record.device_id).sort()).toEqual(
      [legacy.device_id, pqRecord.device_id].sort()
    );
    expect(
      listed.find((record) => record.device_id === legacy.device_id)?.mldsaKey
    ).toBeNull();
    expect(
      listed.find((record) => record.device_id === pqRecord.device_id)?.mldsaKey
        ?.length
    ).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);

    const loaded = await loadVerifiedDmDevice({
      accountId,
      deviceId: pqDevice.id,
      network,
      contractId,
      rpcUrls: ['https://rpc.test'],
      verifier: async () => 'FullAccess',
      fetchImpl: routeFetch((args) => {
        if (args.key === dmDevicePath(pqDevice.id)) {
          return { value: pqRecord, deleted: false };
        }
        if (args.key === dmDevicePqPath(pqDevice.id)) {
          return {
            value: companion(pqDevice.id, pq.publicKey),
            deleted: false,
          };
        }
        return { value: null, deleted: true };
      }),
    });
    expect(loaded.mldsa).toBeNull();
    expect(loaded.mldsaKey?.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
  });

  it('flags a missing PQ sender unverified and does not use the Ed25519 device id', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const record = signRecord({
      accountId: 'alice.testnet',
      device: alice,
      mldsaSha256: hash,
    });
    const sealed = sealDmMessage({
      id: 'fedcba9876543210',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      plaintext: 'still here',
    });
    const message = mailbox(sealed, bob.id);
    const { HttpClient } = await import('../../internal/http.js');
    const http = new HttpClient({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({}),
      })) as unknown as typeof fetch,
    });
    const mod = new DmModule(
      http,
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcUrls: ['https://rpc.test'],
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: routeFetch((args) => {
          if (args.key === dmDevicePath(alice.id)) {
            return { value: record, deleted: false };
          }
          return { value: null, deleted: true };
        }),
      }
    );
    await expect(mod.openText(message, bob)).rejects.toThrow(/not registered/i);
    const garbage = {
      ...message,
      signature: bytesToBase64(new Uint8Array(ED25519_SIGNATURE_BYTES).fill(9)),
    };
    expect(
      await mod.openTextWithStatus(garbage, bob, { allowRevokedSender: true })
    ).toEqual({ text: 'still here', senderUnverified: true });
    expect(
      await mod.openTextWithStatus(message, bob, { allowRevokedSender: true })
    ).toEqual({ text: 'still here', senderUnverified: true });

    const live = new DmModule(
      http,
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcUrls: ['https://rpc.test'],
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: routeFetch((args) => {
          if (args.key === dmDevicePath(alice.id)) {
            return { value: record, deleted: false };
          }
          if (args.key === dmDevicePqPath(alice.id)) {
            return { value: companion(alice.id, pq.publicKey), deleted: false };
          }
          return { value: null, deleted: true };
        }),
      }
    );
    const pqMessage = {
      ...message,
      signature: pqSignature(sealed, pq.secretKey),
    };
    expect(await live.openTextWithStatus(pqMessage, bob)).toEqual({
      text: 'still here',
      senderUnverified: false,
    });
    await expect(live.openText(message, bob)).rejects.toThrow(/signature/i);
  });

  it('keeps backup mldsa null and verifies the original sender on restore', () => {
    const backup = generateDmDevice();
    backup.id = 'backup';
    const nonce = new Uint8Array(32);
    const signer = wallet();
    const message = canonicalAcctMessage({
      accountId: 'alice.testnet',
      deviceId: 'backup',
      ed25519PublicKeyB64: bytesToBase64(backup.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(backup.mlKemPublicKey),
      network,
      contractId,
      role: 'backup',
      kdf: { alg: 'argon2id', m: 65536, t: 3, p: 1 },
    });
    const record = buildDmBackupDeviceRecord({
      accountId: 'alice.testnet',
      network,
      contractId,
      device: backup,
      acct: {
        nonce,
        publicKey: accountPublicKey(signer.ed25519PublicKey),
        signature: bytesToBase64(
          signNep413({
            secretKey: signer.ed25519SecretKey,
            message,
            nonce,
            recipient: dmAcctRecipient(network, contractId),
          })
        ),
      },
    });
    expect(record.mldsa).toBeNull();
    expect(record.mldsa_sha256).toBeUndefined();
    expect(
      verifyDmDeviceRecord({ ...record, mldsa_sha256: hash }, 'alice.testnet')
        .ok
    ).toBe(false);

    const alice = generateDmDevice();
    const next = generateDmDevice();
    const sealed = sealDmMessage({
      id: 'abcdef0123456789',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: alice.id,
          ed25519PublicKey: alice.ed25519PublicKey,
          mlKemPublicKey: alice.mlKemPublicKey,
        },
      ],
      plaintext: 'restored',
    });
    const grant = historyGrantForMessage({
      sender: alice,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === alice.id)!,
      exp: Date.now() + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: pqSignature(sealed, pq.secretKey),
      messageWrapHashes: sealed.wrapHashes,
    });
    expect(base64ToBytes(grant.messageSignature ?? '')?.length).toBe(
      ML_DSA_65_SIGNATURE_BYTES
    );
    expect(
      verifyRestoredMessageSignature({
        grant,
        author: {
          ed25519PublicKey: alice.ed25519PublicKey,
          mldsaPublicKey: pq.publicKey,
        },
        alg: 'ml-dsa-65',
      })
    ).toBe(true);
    expect(
      openHistoryGrantText({
        grant,
        reader: next,
        senderPublicKey: alice.ed25519PublicKey,
        messageAuthor: {
          ed25519PublicKey: alice.ed25519PublicKey,
          mldsaPublicKey: pq.publicKey,
        },
        messageAlg: 'ml-dsa-65',
      })
    ).toBe('restored');
    const downgraded = historyGrantForMessage({
      sender: alice,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === alice.id)!,
      exp: Date.now() + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: sealed.signature,
      messageWrapHashes: sealed.wrapHashes,
    });
    expect(() =>
      openHistoryGrantText({
        grant: downgraded,
        reader: next,
        senderPublicKey: alice.ed25519PublicKey,
        messageAuthor: {
          ed25519PublicKey: alice.ed25519PublicKey,
          mldsaPublicKey: pq.publicKey,
        },
        messageAlg: 'ml-dsa-65',
      })
    ).toThrow(/message signature/i);

    const legacyGrant = historyGrantForMessage({
      sender: alice,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === alice.id)!,
      exp: Date.now() + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: sealed.signature,
      messageWrapHashes: sealed.wrapHashes,
    });
    expect(
      openHistoryGrantText({
        grant: legacyGrant,
        reader: next,
        senderPublicKey: alice.ed25519PublicKey,
        messageAuthor: {
          ed25519PublicKey: alice.ed25519PublicKey,
          mldsaPublicKey: null,
        },
        messageAlg: 'ed25519',
      })
    ).toBe('restored');
  });

  it('verifies a legacy device and a PQ device together while writers stay Ed25519', () => {
    const legacyDevice = generateDmDevice();
    const pqDevice = generateDmDevice();
    const legacy = signRecord({
      accountId: 'alice.testnet',
      device: legacyDevice,
    });
    const pqRecord = signRecord({
      accountId: 'alice.testnet',
      device: pqDevice,
      mldsaSha256: hash,
    });
    expect(legacy.mldsa).toBeNull();
    expect(legacy.mldsa_sha256).toBeUndefined();
    expect(legacy.domain).toBe(DM_V1_DOMAIN);
    expect(pqRecord.mldsa).toBeNull();
    expect(pqRecord.mldsa_sha256).toBe(hash);
    expect(verifyDmDeviceRecord(legacy, 'alice.testnet').ok).toBe(true);
    expect(verifyDmDeviceRecord(pqRecord, 'alice.testnet').ok).toBe(true);
    const bob = generateDmDevice();
    const sealed = sealDmMessage({
      id: '0011223344556677',
      sender: legacyDevice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      plaintext: 'fleet',
    });
    expect(sealed.signatureDomain).toBe(DM_V1_MESSAGE_DOMAIN);
    expect(base64ToBytes(sealed.signature)?.length).toBe(
      ED25519_SIGNATURE_BYTES
    );
    expect(
      verifyDmEnvelopeSignature({
        ...fieldsOf(sealed),
        signature: base64ToBytes(sealed.signature)!,
        alg: 'ed25519',
        ed25519PublicKey: legacyDevice.ed25519PublicKey,
        mldsaPublicKey: null,
      })
    ).toBe(true);
    const pqSealed = {
      ...sealed,
      senderDeviceId: pqDevice.id,
    };
    const sig = base64ToBytes(
      bytesToBase64(
        ml_dsa65.sign(
          canonicalMessageBytes({
            ...fieldsOf(pqSealed),
            senderDeviceId: pqDevice.id,
            alg: 'ml-dsa-65',
          }),
          pq.secretKey
        )
      )
    );
    expect(
      verifyDmEnvelopeSignature({
        ...fieldsOf(pqSealed),
        senderDeviceId: pqDevice.id,
        signature: sig!,
        alg: 'ml-dsa-65',
        ed25519PublicKey: pqDevice.ed25519PublicKey,
        mldsaPublicKey: pq.publicKey,
      })
    ).toBe(true);
    expect(
      verifyDmPqCompanion(pqRecord, companion(pqDevice.id, pq.publicKey)).ok
    ).toBe(true);
  });
});

function mailbox(
  sealed: ReturnType<typeof sealDmMessage>,
  readerId: string
): DmMailboxMessage {
  return {
    id: sealed.id,
    conversationId: 'alice.testnet::bob.testnet',
    senderAccountId: sealed.senderAccountId,
    recipientAccountId: sealed.recipientAccountId,
    senderDeviceId: sealed.senderDeviceId,
    createdAt: '2026-01-01T00:00:00.000Z',
    ciphertext: sealed.ciphertext,
    nonce: sealed.nonce,
    signature: sealed.signature,
    signatureDomain: sealed.signatureDomain,
    wrapHashes: sealed.wrapHashes,
    wrap: sealed.wraps.find((item) => item.recipientDeviceId === readerId)!,
    acks: [],
  };
}
