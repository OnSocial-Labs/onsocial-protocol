import { ed25519 } from '@noble/curves/ed25519';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { describe, expect, it, vi } from 'vitest';
import { bytesToBase64, base64ToBytes } from './bytes.js';
import { listDmDeviceRecords } from './chain.js';
import {
  DM_ACCT_CALLBACK_URL_MAX,
  DM_ACCT_CALLBACK_URL_WRITE_MAX,
  DM_DEVICE_VALUE_MAX_BYTES,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  accountPublicKey,
  assertDmDeviceCompanionWrite,
  buildDmDeviceRecord,
  canonicalAcctMessage,
  dmAcctRecipient,
  dmDeviceAuthHeaders,
  dmDevicePath,
  dmDevicePqPath,
  dmDeviceValueBytes,
  DmModule,
  generateDmDevice,
  generateDmPqDevice,
  generateMlDsa65Keypair,
  mldsaSha256Hex,
  nep413Hash,
  openDmText,
  sealDmMessage,
  verifyDmDeviceRecord,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
  type DmPublicDevice,
} from './index.js';

const network = 'testnet' as const;
const contractId = 'core.onsocial.testnet';

function peer(accountId: string, device: DmDeviceKeys): DmPublicDevice {
  return {
    accountId,
    deviceId: device.id,
    ed25519PublicKey: device.ed25519PublicKey,
    mlKemPublicKey: device.mlKemPublicKey,
  };
}

function edSigner() {
  const keys = ed25519.keygen();
  return {
    signAcct: async (input: {
      message: string;
      recipient: string;
      nonce: Uint8Array;
      callbackUrl?: string;
    }) => ({
      signature: bytesToBase64(
        ed25519.sign(
          nep413Hash(
            input.message,
            input.nonce,
            input.recipient,
            input.callbackUrl
          ),
          keys.secretKey
        )
      ),
      publicKey: accountPublicKey(keys.publicKey),
    }),
  };
}

function absentFetch(): typeof fetch {
  return (async () => {
    const payload = JSON.stringify({ value: null, deleted: true });
    const bytes = Array.from(new TextEncoder().encode(payload));
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: { result: bytes } }),
    };
  }) as typeof fetch;
}

function recordFetch(record: unknown): typeof fetch {
  return (async () => {
    const payload = JSON.stringify({ value: record, deleted: false });
    const bytes = Array.from(new TextEncoder().encode(payload));
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: { result: bytes } }),
    };
  }) as typeof fetch;
}

async function http() {
  const { HttpClient } = await import('../../internal/http.js');
  return new HttpClient({
    network: 'testnet',
    gatewayUrl: 'https://gateway.test',
    fetch: vi.fn() as unknown as typeof fetch,
  });
}

function signMlRecord(input: {
  accountId: string;
  contractId: string;
  device: DmDeviceKeys;
  hash?: string;
  callbackUrl?: string;
  secretKey: Uint8Array;
  publicKey: Uint8Array;
}): DmDeviceRecord {
  const nonce = new Uint8Array(32).fill(9);
  const message = canonicalAcctMessage({
    accountId: input.accountId,
    deviceId: input.device.id,
    ed25519PublicKeyB64: bytesToBase64(input.device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(input.device.mlKemPublicKey),
    network: 'mainnet',
    contractId: input.contractId,
    ...(input.hash ? { mldsaSha256: input.hash } : {}),
  });
  const recipient = dmAcctRecipient('mainnet', input.contractId);
  const signature = ml_dsa65.sign(
    nep413Hash(message, nonce, recipient, input.callbackUrl),
    input.secretKey
  );
  return buildDmDeviceRecord({
    accountId: input.accountId,
    network: 'mainnet',
    contractId: input.contractId,
    device: input.device,
    callbackUrl: input.callbackUrl,
    ...(input.hash ? { mldsaSha256: input.hash } : {}),
    acct: {
      nonce,
      publicKey: accountPublicKey(input.publicKey),
      signature: bytesToBase64(signature),
    },
  });
}

function maxPublicKeyText(): string {
  return accountPublicKey(
    new Uint8Array(ML_DSA_65_PUBLIC_KEY_BYTES).fill(0xff)
  );
}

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

describe('DM v1 ML-DSA-65 writers', () => {
  it('opens a deleted PQ sender unverified and still checks a legacy signature', async () => {
    const alice = generateDmPqDevice();
    const bob = generateDmDevice();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [peer('bob.testnet', bob)],
      plaintext: 'revoked pq',
    });
    expect(base64ToBytes(sealed.signature)?.length).toBe(
      ML_DSA_65_SIGNATURE_BYTES
    );
    const message = mailbox(sealed, bob.id);
    const mod = new DmModule(
      await http(),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: absentFetch(),
        rpcUrls: ['https://rpc.test'],
      }
    );
    await expect(mod.openText(message, bob)).rejects.toThrow(/not registered/i);
    expect(
      await mod.openTextWithStatus(message, bob, { allowRevokedSender: true })
    ).toEqual({ text: 'revoked pq', senderUnverified: true });

    const legacy = generateDmDevice();
    const legacySealed = sealDmMessage({
      id: 'fedcba9876543210',
      sender: legacy,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [peer('bob.testnet', bob)],
      plaintext: 'revoked ed',
    });
    const legacyMessage = mailbox(legacySealed, bob.id);
    expect(
      await mod.openTextWithStatus(legacyMessage, bob, {
        allowRevokedSender: true,
      })
    ).toEqual({ text: 'revoked ed', senderUnverified: true });
    expect(base64ToBytes(legacySealed.signature)?.length).toBe(
      ED25519_SIGNATURE_BYTES
    );
  });

  it('gives a new PQ device a fresh id and refuses an in-place upgrade', async () => {
    const legacy = generateDmDevice();
    const fresh = generateDmPqDevice();
    expect(fresh.id).not.toBe(legacy.id);
    expect(fresh.mldsaPublicKey?.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
    const pq = generateMlDsa65Keypair();
    const upgraded: DmDeviceKeys = {
      ...legacy,
      mldsaPublicKey: pq.publicKey,
      mldsaSecretKey: pq.secretKey,
    };
    expect(upgraded.id).toBe(legacy.id);
    const hash = mldsaSha256Hex(pq.publicKey);
    expect(() =>
      assertDmDeviceCompanionWrite({
        existing: { mldsa_sha256: undefined },
        nextHash: hash,
      })
    ).toThrow(/in place/i);
    expect(() =>
      assertDmDeviceCompanionWrite({ existing: null, nextHash: hash })
    ).not.toThrow();
  });

  it('refuses a PQ to null overwrite and writes both keys for a fresh device', async () => {
    const device = generateDmPqDevice();
    const hash = mldsaSha256Hex(device.mldsaPublicKey!);
    expect(() =>
      assertDmDeviceCompanionWrite({
        existing: { mldsa_sha256: hash },
        nextHash: null,
      })
    ).toThrow(/cannot be replaced/i);
    expect(() =>
      assertDmDeviceCompanionWrite({
        existing: { mldsa_sha256: hash },
        nextHash: hash,
      })
    ).not.toThrow();

    const wallet = edSigner();
    const signer = vi.fn(async () => ({ txHash: 'wrote-pq' }));
    const mod = new DmModule(
      await http(),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: absentFetch(),
        rpcUrls: ['https://rpc.test'],
        storageQuote: { byteCostYocto: 10n ** 19n, balanceYocto: 10n ** 24n },
      }
    );
    const written = await mod.registerDevice({
      accountId: 'alice.testnet',
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 0,
      walletSigner: signer,
    });
    expect(written.record.mldsa).toBeNull();
    expect(written.record.mldsa_sha256).toBe(hash);
    expect(signer).toHaveBeenCalledOnce();
    const data = (
      signer.mock.calls[0]?.[0] as {
        actions: Array<{
          args: { request: { action: { data: Record<string, unknown> } } };
        }>;
      }
    ).actions[0]?.args.request.action.data;
    expect(data?.[dmDevicePath(device.id)]).toMatchObject({
      mldsa: null,
      mldsa_sha256: hash,
    });
    expect(data?.[dmDevicePqPath(device.id)]).toMatchObject({
      v: 1,
      device_id: device.id,
    });

    const existing = written.record;
    const stripped: DmDeviceKeys = {
      id: device.id,
      ed25519PublicKey: device.ed25519PublicKey,
      ed25519SecretKey: device.ed25519SecretKey,
      mlKemPublicKey: device.mlKemPublicKey,
      mlKemSecretKey: device.mlKemSecretKey,
    };
    const blocked = new DmModule(
      await http(),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: recordFetch(existing),
        rpcUrls: ['https://rpc.test'],
      }
    );
    const broadcast = vi.fn(async () => ({ txHash: 'nope' }));
    await expect(
      blocked.registerDevice({
        accountId: 'alice.testnet',
        device: stripped,
        signAcct: wallet.signAcct,
        allowanceBytes: 0,
        walletSigner: broadcast,
      })
    ).rejects.toMatchObject({ code: 'PQ_KEY_OVERWRITE' });
    expect(broadcast).not.toHaveBeenCalled();

    const legacy = generateDmDevice();
    const legacyOnChain = await signedLegacy(legacy, wallet);
    const upgrade = new DmModule(
      await http(),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: recordFetch(legacyOnChain),
        rpcUrls: ['https://rpc.test'],
      }
    );
    const again = vi.fn(async () => ({ txHash: 'nope' }));
    await expect(
      upgrade.registerDevice({
        accountId: 'alice.testnet',
        device: {
          ...legacy,
          mldsaPublicKey: device.mldsaPublicKey,
          mldsaSecretKey: device.mldsaSecretKey,
        },
        signAcct: wallet.signAcct,
        allowanceBytes: 0,
        walletSigner: again,
      })
    ).rejects.toMatchObject({ code: 'PQ_KEY_UPGRADE' });
    expect(again).not.toHaveBeenCalled();
  });

  it('rejects an over-cap callback and keeps an ML-DSA wallet record under 10,240 bytes', () => {
    const wallet = ml_dsa65.keygen();
    const device = generateDmPqDevice();
    const hash = mldsaSha256Hex(device.mldsaPublicKey!);
    const accountId = 'a'.repeat(64);
    const fitted = signMlRecord({
      accountId,
      contractId: 'core.onsocial.testnet',
      device,
      hash,
      secretKey: wallet.secretKey,
      publicKey: wallet.publicKey,
    });
    const sized = {
      ...fitted,
      acct_sig: { ...fitted.acct_sig, public_key: maxPublicKeyText() },
    };
    const headroom = DM_DEVICE_VALUE_MAX_BYTES - dmDeviceValueBytes(sized);
    expect(headroom).toBeGreaterThanOrEqual(490);
    expect(headroom).toBeLessThanOrEqual(575);

    const capped = signMlRecord({
      accountId,
      contractId: 'c'.repeat(64),
      device,
      hash,
      callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_WRITE_MAX),
      secretKey: wallet.secretKey,
      publicKey: wallet.publicKey,
    });
    const worst = {
      ...capped,
      acct_sig: { ...capped.acct_sig, public_key: maxPublicKeyText() },
    };
    expect(dmDeviceValueBytes(worst)).toBeLessThanOrEqual(
      DM_DEVICE_VALUE_MAX_BYTES
    );
    const oldCap = {
      ...worst,
      acct_sig: { ...worst.acct_sig, callback_url: 'h'.repeat(2048) },
    };
    expect(dmDeviceValueBytes(oldCap)).toBeGreaterThan(
      DM_DEVICE_VALUE_MAX_BYTES
    );

    const readable = signMlRecord({
      accountId,
      contractId: 'core.onsocial.testnet',
      device,
      hash,
      callbackUrl: 'h'.repeat(100),
      secretKey: wallet.secretKey,
      publicKey: wallet.publicKey,
    });
    expect(readable.acct_sig.callback_url).toHaveLength(100);
    expect(
      verifyDmDeviceRecord(readable, accountId, {
        network: 'mainnet',
        contractId: 'core.onsocial.testnet',
      }).ok
    ).toBe(true);
    const oversized = {
      ...fitted,
      acct_sig: {
        ...fitted.acct_sig,
        callback_url: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX + 1),
      },
    };
    const rejected = verifyDmDeviceRecord(oversized, accountId, {
      network: 'mainnet',
      contractId: 'core.onsocial.testnet',
    });
    expect(rejected.ok).toBe(false);
    expect(oversized.acct_sig.callback_url).toHaveLength(
      DM_ACCT_CALLBACK_URL_MAX + 1
    );
  });

  it('rejects a callback over the write cap before the wallet signs', async () => {
    const signAcct = vi.fn();
    const mod = new DmModule(await http());
    await expect(
      mod.registerDevice({
        accountId: 'alice.testnet',
        device: generateDmDevice(),
        signAcct,
        callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_WRITE_MAX + 1),
      })
    ).rejects.toMatchObject({ code: 'CALLBACK_URL_TOO_LONG' });
    expect(signAcct).not.toHaveBeenCalled();
  });

  it('reads companions only after the FullAccess filter and the 32-key cap', async () => {
    const accountId = 'alice.testnet';
    const pq = generateMlDsa65Keypair();
    const hash = mldsaSha256Hex(pq.publicKey);
    const make = () => {
      const device = generateDmDevice();
      const signer = ed25519.keygen();
      const nonce = new Uint8Array(32);
      const message = canonicalAcctMessage({
        accountId,
        deviceId: device.id,
        ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
        mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
        network,
        contractId,
        mldsaSha256: hash,
      });
      return buildDmDeviceRecord({
        accountId,
        network,
        contractId,
        device,
        mldsaSha256: hash,
        acct: {
          nonce,
          publicKey: accountPublicKey(signer.publicKey),
          signature: bytesToBase64(
            ed25519.sign(
              nep413Hash(message, nonce, dmAcctRecipient(network, contractId)),
              signer.secretKey
            )
          ),
        },
      });
    };
    const full = Array.from({ length: 8 }, () => make());
    const other = Array.from({ length: 8 }, () => make());
    const prefix = `${accountId}/dm_device/`;
    const rows = [...full, ...other].map((record) => ({
      key: `${prefix}${record.device_id}`,
      value: record,
    }));
    const allowed = new Set(full.map((record) => record.acct_sig.public_key));
    let companionReads = 0;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        params?: { method_name?: string; args_base64?: string };
      };
      const args = JSON.parse(
        Buffer.from(body.params?.args_base64 ?? '', 'base64').toString('utf8')
      ) as { key?: string };
      const method = body.params?.method_name;
      const payload =
        method === 'get_one' && String(args.key).startsWith('dm_device_pq/')
          ? {
              value: {
                v: 1,
                device_id: String(args.key).slice('dm_device_pq/'.length),
                mldsa: bytesToBase64(pq.publicKey),
              },
              deleted: false,
            }
          : rows;
      if (
        method === 'get_one' &&
        String(args.key).startsWith('dm_device_pq/')
      ) {
        companionReads += 1;
      }
      const bytes = Array.from(
        new TextEncoder().encode(JSON.stringify(payload))
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: { result: bytes } }),
      };
    }) as typeof fetch;
    const listed = await listDmDeviceRecords({
      accountId,
      network,
      contractId,
      rpcUrls: ['https://rpc.test'],
      fetchImpl,
      verifier: async ({ publicKey }) =>
        allowed.has(publicKey) ? 'FullAccess' : 'FunctionCall',
    });
    expect(listed.map((record) => record.device_id).sort()).toEqual(
      full.map((record) => record.device_id).sort()
    );
    expect(companionReads).toBe(full.length);
    expect(companionReads).toBeLessThanOrEqual(32);

    const tooMany = Array.from({ length: 33 }, () => make());
    let fanoutReads = 0;
    const fanoutFetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        params?: { method_name?: string; args_base64?: string };
      };
      const args = JSON.parse(
        Buffer.from(body.params?.args_base64 ?? '', 'base64').toString('utf8')
      ) as { key?: string };
      if (
        body.params?.method_name === 'get_one' &&
        String(args.key).startsWith('dm_device_pq/')
      ) {
        fanoutReads += 1;
      }
      const bytes = Array.from(
        new TextEncoder().encode(
          JSON.stringify(
            tooMany.map((record) => ({
              key: `${prefix}${record.device_id}`,
              value: record,
            }))
          )
        )
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: { result: bytes } }),
      };
    }) as typeof fetch;
    await expect(
      listDmDeviceRecords({
        accountId,
        network,
        contractId,
        rpcUrls: ['https://rpc.test'],
        fetchImpl: fanoutFetch,
        verifier: async () => 'FullAccess',
      })
    ).rejects.toMatchObject({ code: 'DEVICE_KEY_FANOUT' });
    expect(fanoutReads).toBe(0);

    const shared = ed25519.keygen();
    const oneKey = Array.from({ length: 33 }, () => {
      const device = generateDmDevice();
      const nonce = new Uint8Array(32);
      const message = canonicalAcctMessage({
        accountId,
        deviceId: device.id,
        ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
        mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
        network,
        contractId,
        mldsaSha256: hash,
      });
      return buildDmDeviceRecord({
        accountId,
        network,
        contractId,
        device,
        mldsaSha256: hash,
        acct: {
          nonce,
          publicKey: accountPublicKey(shared.publicKey),
          signature: bytesToBase64(
            ed25519.sign(
              nep413Hash(message, nonce, dmAcctRecipient(network, contractId)),
              shared.secretKey
            )
          ),
        },
      });
    });
    let sharedReads = 0;
    const sharedFetch = (async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        params?: { method_name?: string; args_base64?: string };
      };
      const args = JSON.parse(
        Buffer.from(body.params?.args_base64 ?? '', 'base64').toString('utf8')
      ) as { key?: string };
      if (
        body.params?.method_name === 'get_one' &&
        String(args.key).startsWith('dm_device_pq/')
      ) {
        sharedReads += 1;
      }
      const bytes = Array.from(
        new TextEncoder().encode(
          JSON.stringify(
            oneKey.map((record) => ({
              key: `${prefix}${record.device_id}`,
              value: record,
            }))
          )
        )
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: { result: bytes } }),
      };
    }) as typeof fetch;
    await expect(
      listDmDeviceRecords({
        accountId,
        network,
        contractId,
        rpcUrls: ['https://rpc.test'],
        fetchImpl: sharedFetch,
        verifier: async () => 'FullAccess',
      })
    ).rejects.toMatchObject({ code: 'DEVICE_KEY_FANOUT' });
    expect(sharedReads).toBe(0);
    expect(
      new Set(oneKey.map((record) => record.acct_sig.public_key)).size
    ).toBe(1);
  });

  it('round-trips PQ and legacy devices in one fleet and keeps device auth on Ed25519', () => {
    const legacy = generateDmDevice();
    const pq = generateDmPqDevice();
    const toLegacy = sealDmMessage({
      id: '0011223344556677',
      sender: pq,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [peer('bob.testnet', legacy)],
      plaintext: 'pq to legacy',
    });
    expect(base64ToBytes(toLegacy.signature)?.length).toBe(
      ML_DSA_65_SIGNATURE_BYTES
    );
    expect(
      openDmText({
        envelope: toLegacy,
        reader: legacy,
        senderEd25519PublicKey: pq.ed25519PublicKey,
        senderMldsaPublicKey: pq.mldsaPublicKey,
      })
    ).toBe('pq to legacy');

    const toPq = sealDmMessage({
      id: '8899aabbccddeeff',
      sender: legacy,
      senderAccountId: 'bob.testnet',
      recipientAccountId: 'alice.testnet',
      recipientDevices: [peer('alice.testnet', pq)],
      plaintext: 'legacy to pq',
    });
    expect(base64ToBytes(toPq.signature)?.length).toBe(ED25519_SIGNATURE_BYTES);
    expect(
      openDmText({
        envelope: toPq,
        reader: pq,
        senderEd25519PublicKey: legacy.ed25519PublicKey,
      })
    ).toBe('legacy to pq');

    const headers = dmDeviceAuthHeaders({
      accountId: 'alice.testnet',
      device: pq,
      method: 'POST',
      path: '/developer/dm/v1/messages',
      body: { ok: true },
    });
    expect(base64ToBytes(headers['x-onsocial-dm-sig'] ?? '')?.length).toBe(
      ED25519_SIGNATURE_BYTES
    );
  });
});

async function signedLegacy(
  device: DmDeviceKeys,
  wallet: ReturnType<typeof edSigner>
): Promise<DmDeviceRecord> {
  const nonce = new Uint8Array(32).fill(4);
  const message = canonicalAcctMessage({
    accountId: 'alice.testnet',
    deviceId: device.id,
    ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
    mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
    network,
    contractId,
  });
  const acct = await wallet.signAcct({
    message,
    recipient: dmAcctRecipient(network, contractId),
    nonce,
  });
  return buildDmDeviceRecord({
    accountId: 'alice.testnet',
    network,
    contractId,
    device,
    acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
  });
}
