import { ed25519 } from '@noble/curves/ed25519';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { describe, expect, it, vi } from 'vitest';
import { bytesToBase64, base64ToBytes } from './bytes.js';
import {
  DM_ACCT_CALLBACK_URL_MAX,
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
      callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX),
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

    const dropped = verifyDmDeviceRecord(
      {
        ...fitted,
        acct_sig: {
          ...fitted.acct_sig,
          callback_url: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX + 1),
        },
      },
      accountId,
      { network: 'mainnet', contractId: 'core.onsocial.testnet' }
    );
    expect(dropped.ok).toBe(true);
    if (dropped.ok)
      expect(dropped.record.acct_sig.callback_url).toBeUndefined();
  });

  it('rejects a callback over the cap before the wallet signs', async () => {
    const signAcct = vi.fn();
    const mod = new DmModule(await http());
    await expect(
      mod.registerDevice({
        accountId: 'alice.testnet',
        device: generateDmDevice(),
        signAcct,
        callbackUrl: 'h'.repeat(DM_ACCT_CALLBACK_URL_MAX + 1),
      })
    ).rejects.toMatchObject({ code: 'CALLBACK_URL_TOO_LONG' });
    expect(signAcct).not.toHaveBeenCalled();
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
