import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { base58Encode } from '../../advanced/bootstrap.js';
import { Session } from '../../advanced/session.js';
import { __resetLatestBlockCache } from '../../internal/session-bridge.js';
import { OnSocial } from '../../client.js';
import { bytesToBase64 } from './bytes.js';
import { listDmDeviceRecords, resetDmAccessPermissionCache } from './chain.js';
import {
  accountPublicKey,
  allowanceBytesForDeviceRecord,
  buildDmDeviceRecord,
  canonicalAcctMessage,
  chooseDeviceRegistrationPath,
  DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
  DM_V1_DOMAIN,
  DM_V1_MESSAGE_DOMAIN,
  DmModule,
  DmRegistrationError,
  dmAcctRecipient,
  dmDeviceStorageBytes,
  fullAccessExecuteDelegateAvailable,
  generateDmDevice,
  loadVerifiedDmDevice,
  signNep413,
  DM_STORAGE_DEPOSIT_MARGIN_BYTES,
  NEAR_STORAGE_BYTE_COST_YOCTO,
  openDmText,
  PLATFORM_ONBOARDING_ALLOWANCE_BYTES,
  sealDmMessage,
  nep413Hash,
  signNep413,
  verifyDmDeviceRecord,
  walletStorageDepositYocto,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
  type DmPublicDevice,
  type StorageQuote,
} from './index.js';

function peer(accountId: string, device: DmDeviceKeys): DmPublicDevice {
  return {
    accountId,
    deviceId: device.id,
    ed25519PublicKey: device.ed25519PublicKey,
    mlKemPublicKey: device.mlKemPublicKey,
  };
}

function walletSigner(seed?: Uint8Array) {
  const keys = seed ? ed25519.keygen(seed) : ed25519.keygen();
  return {
    keys,
    signAcct: async (input: {
      message: string;
      recipient: string;
      nonce: Uint8Array;
    }) => ({
      signature: bytesToBase64(
        signNep413({
          secretKey: keys.secretKey,
          message: input.message,
          nonce: input.nonce,
          recipient: input.recipient,
        })
      ),
      publicKey: accountPublicKey(keys.publicKey),
    }),
  };
}

function fullAccessSession(accountId: string): Session {
  const keys = ed25519.keygen();
  return new Session({
    network: 'testnet',
    accountId,
    contract: 'core',
    canAttachDeposit: true,
    methodNames: ['execute'],
    key: {
      publicKey: `ed25519:${base58Encode(keys.publicKey)}`,
      sign: async (message) => ed25519.sign(message, keys.secretKey),
    },
  });
}

function executeSession(accountId: string): Session {
  const keys = ed25519.keygen();
  return new Session({
    network: 'testnet',
    accountId,
    contract: 'core',
    canAttachDeposit: false,
    methodNames: ['execute_session'],
    key: {
      publicKey: `ed25519:${base58Encode(keys.publicKey)}`,
      sign: async (message) => ed25519.sign(message, keys.secretKey),
    },
  });
}

const ZERO_BALANCE_QUOTE: StorageQuote = {
  byteCostYocto: NEAR_STORAGE_BYTE_COST_YOCTO,
  balanceYocto: 0n,
};

async function signedRecord(
  accountId: string,
  device: DmDeviceKeys,
  wallet: ReturnType<typeof walletSigner>,
  network: 'mainnet' | 'testnet' = 'testnet',
  contractId = 'core.onsocial.testnet'
): Promise<DmDeviceRecord> {
  const nonce = new Uint8Array(32);
  crypto.getRandomValues(nonce);
  const message = canonicalAcctMessage({
    accountId,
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
    accountId,
    network,
    contractId,
    device,
    acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
  });
}

function rpcBytesFetch(value: unknown): typeof fetch {
  return (async () => {
    const payload = JSON.stringify(value);
    const bytes = Array.from(new TextEncoder().encode(payload));
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: { result: bytes } }),
    };
  }) as typeof fetch;
}

function rpcRecordFetch(record: unknown): typeof fetch {
  return rpcBytesFetch({ value: record, deleted: false });
}

const ABSENT_DEVICE = {
  rpcFetch: rpcBytesFetch({ value: null, deleted: true }),
  rpcUrls: ['https://rpc.test'],
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function decodeDelegate(base64: string) {
  const buf = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 0;
  const u32 = () => {
    const value = view.getUint32(off, true);
    off += 4;
    return value;
  };
  const text = () => {
    const length = u32();
    const value = new TextDecoder().decode(buf.subarray(off, off + length));
    off += length;
    return value;
  };
  const sender = text();
  const receiver = text();
  const count = u32();
  const disc = buf[off];
  off += 1;
  const methodName = text();
  const argLen = u32();
  const args = new TextDecoder().decode(buf.subarray(off, off + argLen));
  off += argLen;
  off += 8;
  const lo = view.getBigUint64(off, true);
  const hi = view.getBigUint64(off + 8, true);
  return {
    sender,
    receiver,
    count,
    disc,
    methodName,
    args,
    deposit: lo + (hi << 64n),
  };
}

describe('DM v1 crypto', () => {
  it('uses standalone ML-KEM-1024 sizes', () => {
    expect(ml_kem1024.lengths.publicKey).toBe(1568);
    expect(ml_kem1024.lengths.cipherText).toBe(1568);
    expect(ml_kem1024.lengths.secretKey).toBe(3168);
  });

  it('round-trips a text message for the sender and recipient devices', () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'hello dm',
    });
    expect(sealed.signatureDomain).toBe(DM_V1_MESSAGE_DOMAIN);
    expect(sealed.wraps).toHaveLength(2);
    const open = (reader: DmDeviceKeys) =>
      openDmText({
        envelope: {
          ...sealed,
          wraps: sealed.wraps.filter(
            (wrap) => wrap.recipientDeviceId === reader.id
          ),
        },
        reader,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      });
    expect(open(bob)).toBe('hello dm');
    expect(open(alice)).toBe('hello dm');
  });

  it('rejects a tampered ciphertext, a foreign device, and a swapped domain', () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const carol = generateDmDevice();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'hello dm',
    });
    const bobWrap = sealed.wraps.filter(
      (wrap) => wrap.recipientDeviceId === bob.id
    );
    expect(() =>
      openDmText({
        envelope: {
          ...sealed,
          ciphertext: bytesToBase64(new Uint8Array(32)),
          wraps: bobWrap,
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toThrow(/signature/i);
    expect(() =>
      openDmText({
        envelope: { ...sealed, wraps: bobWrap },
        reader: bob,
        senderEd25519PublicKey: bob.ed25519PublicKey,
      })
    ).toThrow(/sender key/i);
    expect(() =>
      openDmText({
        envelope: { ...sealed, wraps: bobWrap },
        reader: carol,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toThrow(/wrap/i);
    expect(() =>
      openDmText({
        envelope: {
          ...sealed,
          signatureDomain: 'onsocial-dm-v1:other',
          wraps: bobWrap,
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toThrow(/domain/i);
  });

  it('keeps mldsa null and rejects a record whose account signature does not match', async () => {
    const device = generateDmDevice();
    // Base58 account keys vary by one character. A fixed seed keeps the
    // storage-byte snapshot stable.
    const wallet = walletSigner(
      Uint8Array.from({ length: 32 }, (_, i) => i + 1)
    );
    const mod = new DmModule({ network: 'testnet' } as never);
    await expect(
      mod.registerDevice({
        accountId: 'alice.near',
        device,
        allowanceBytes: PLATFORM_ONBOARDING_ALLOWANCE_BYTES,
        signAcct: async () => ({
          signature: bytesToBase64(new Uint8Array(64)),
          publicKey: accountPublicKey(wallet.keys.publicKey),
        }),
        walletSigner: async () => ({ txHash: 'should-not-run' }),
      })
    ).rejects.toThrow(/verification/i);

    const signed = await signedRecord(
      'alice.near',
      device,
      wallet,
      'mainnet',
      'core.onsocial.near'
    );
    expect(signed.domain).toBe(DM_V1_DOMAIN);
    expect(signed.mldsa).toBeNull();
    expect(signed.acct_sig).not.toHaveProperty('message');
    expect(signed.acct_sig.recipient).toBe(
      'onsocial-dm-v1:mainnet:core.onsocial.near'
    );
    expect(
      verifyDmDeviceRecord(signed, 'alice.near', {
        network: 'mainnet',
        contractId: 'core.onsocial.near',
      }).ok
    ).toBe(true);
    expect(
      verifyDmDeviceRecord(signed, 'alice.near', {
        network: 'testnet',
        contractId: 'core.onsocial.testnet',
      }).ok
    ).toBe(false);
    const testnetRecord = await signedRecord('alice.testnet', device, wallet);
    expect(
      verifyDmDeviceRecord(testnetRecord, 'alice.testnet', {
        network: 'mainnet',
        contractId: 'core.onsocial.near',
      }).ok
    ).toBe(false);
    const nonce = new Uint8Array(32);
    const bound = nep413Hash('message', nonce, signed.acct_sig.recipient);
    const callback = nep413Hash(
      'message',
      nonce,
      signed.acct_sig.recipient,
      'https://example.test/callback'
    );
    expect(Buffer.from(callback).equals(Buffer.from(bound))).toBe(false);
    const storedBytes = dmDeviceStorageBytes('alice.near', signed);
    expect(storedBytes).toBe(2780);
    expect(storedBytes * 2).toBeLessThan(PLATFORM_ONBOARDING_ALLOWANCE_BYTES);
    expect(verifyDmDeviceRecord(signed, 'alice.near').ok).toBe(true);
    expect(
      verifyDmDeviceRecord(
        {
          ...signed,
          acct_sig: { ...signed.acct_sig, message: 'not stored' },
        },
        'alice.near'
      ).ok
    ).toBe(true);
    expect(
      verifyDmDeviceRecord({ ...signed, mldsa: 'present' }, 'alice.near').ok
    ).toBe(false);
    const forgedSignature = bytesToBase64(new Uint8Array(64));
    expect(
      verifyDmDeviceRecord(
        {
          ...signed,
          acct_sig: { ...signed.acct_sig, signature: forgedSignature },
        },
        'alice.near'
      ).ok
    ).toBe(false);
  });

  it('does not import the dropped hybrid or classical KEM paths', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const src = readdirSync(dir)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .map((name) => readFileSync(new URL(name, import.meta.url), 'utf8'))
      .join('\n');
    expect(src).toMatch(/ml_kem1024/);
    expect(src).toMatch(/xsalsa20poly1305/);
    expect(src).toMatch(/hkdf/);
    expect(src).toMatch(/ml_dsa65/);
    expect(src).not.toMatch(/ml_dsa44|ml_dsa87/);
    expect(src).not.toMatch(
      /\bx25519\b|\bp384\b|\bxwing\b|X-Wing|ml_kem512|ml_kem768|hybrid\.js/
    );
  });
});

describe('DM v1 device registration', () => {
  beforeEach(() => {
    __resetLatestBlockCache();
    resetDmAccessPermissionCache();
  });

  it('draws the 8,000 B onboarding allowance before a later balance', () => {
    expect(PLATFORM_ONBOARDING_ALLOWANCE_BYTES).toBe(8000);
    expect(DM_STORAGE_DEPOSIT_MARGIN_BYTES).toBe(512);
    expect(DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO).toBe(1n);
    expect(
      walletStorageDepositYocto({
        storageBytes: 2800,
        remainingAllowanceBytes: 0,
        byteCostYocto: NEAR_STORAGE_BYTE_COST_YOCTO,
        balanceYocto: 0n,
      })
    ).toBe(
      (2800n + BigInt(DM_STORAGE_DEPOSIT_MARGIN_BYTES)) *
        NEAR_STORAGE_BYTE_COST_YOCTO
    );
    expect(
      walletStorageDepositYocto({
        storageBytes: 2800,
        remainingAllowanceBytes: 70,
        byteCostYocto: NEAR_STORAGE_BYTE_COST_YOCTO,
        balanceYocto: 0n,
      })
    ).toBe(
      (2800n + BigInt(DM_STORAGE_DEPOSIT_MARGIN_BYTES)) *
        NEAR_STORAGE_BYTE_COST_YOCTO
    );
    expect(allowanceBytesForDeviceRecord(null)).toBe(8000);
    expect(
      allowanceBytesForDeviceRecord({
        current_allowance: 0,
        first_write_ns: null,
        config: { onboarding_bytes: 6000 },
      })
    ).toBe(6000);
    expect(
      allowanceBytesForDeviceRecord({
        current_allowance: 40,
        first_write_ns: 1,
      })
    ).toBe(40);
    expect(
      chooseDeviceRegistrationPath({
        storageBytes: 100,
        allowanceBytes: 6000,
        delegateAvailable: true,
      })
    ).toBe('delegate');
    expect(
      chooseDeviceRegistrationPath({
        storageBytes: 100,
        allowanceBytes: 0,
        delegateAvailable: true,
      })
    ).toBe('wallet');
    expect(
      chooseDeviceRegistrationPath({
        storageBytes: 100,
        allowanceBytes: 6000,
        delegateAvailable: false,
      })
    ).toBe('wallet');
    expect(
      fullAccessExecuteDelegateAvailable({
        supportsAttachedDeposit: true,
        methodNames: ['execute'],
      })
    ).toBe(true);
    expect(
      fullAccessExecuteDelegateAvailable({
        supportsAttachedDeposit: false,
        methodNames: ['execute'],
      })
    ).toBe(false);
    expect(
      fullAccessExecuteDelegateAvailable({
        supportsAttachedDeposit: true,
        methodNames: ['execute_session'],
      })
    ).toBe(false);
  });

  it('submits a 1-yocto FullAccess delegate to core.execute', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    let delegateBody = '';
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/relay/latest-block')) {
        return jsonResponse({ block_height: 50 });
      }
      if (target.includes('/data/platform-allowance')) {
        return jsonResponse({
          current_allowance: 0,
          first_write_ns: null,
          is_platform_sponsored: false,
          config: {
            onboarding_bytes: 6000,
            daily_refill_bytes: 1000,
            max_allowance_bytes: 6000,
          },
        });
      }
      if (target.includes('/relay/delegate')) {
        delegateBody = String(init?.body);
        return jsonResponse({ txHash: 'delegated' });
      }
      return jsonResponse({ error: `unexpected ${target}` }, 500);
    });
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
    });
    expect(result.path).toBe('delegate');
    expect(result.record.mldsa).toBeNull();
    expect(result.storageBytes).toBeLessThan(6000);
    expect(result.storageBytes).toBe(
      dmDeviceStorageBytes(accountId, result.record)
    );
    expect(result.allowanceBytes).toBe(6000);
    const posted = JSON.parse(delegateBody) as { signed_delegate: string };
    const decoded = decodeDelegate(posted.signed_delegate);
    expect(decoded.sender).toBe(accountId);
    expect(decoded.receiver).toBe('core.onsocial.testnet');
    expect(decoded.disc).toBe(2);
    expect(decoded.methodName).toBe('execute');
    expect(decoded.deposit).toBe(1n);
    expect(decoded.args).toContain('"mldsa":null');
    expect(decoded.args).toContain(`dm_device/${device.id}`);
    expect(decoded.args).toContain(DM_V1_DOMAIN);
  });

  it('falls back to a user-paid wallet transaction when allowance is exhausted', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const fetch = vi.fn(async () => jsonResponse({ txHash: 'nope' }));
    const signer = vi.fn(async () => ({ txHash: 'paid-by-wallet' }));
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 0,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
    });
    expect(result.path).toBe('wallet');
    expect(result.relay.txHash).toBe('paid-by-wallet');
    expect(fetch).not.toHaveBeenCalled();
    const call = signer.mock.calls[0]?.[0] as {
      receiverId: string;
      actions: Array<{
        methodName: string;
        deposit: string;
        args: {
          request: {
            action: { data: { [path: string]: { mldsa: null } } };
          };
        };
      }>;
    };
    expect(call.receiverId).toBe('core.onsocial.testnet');
    expect(call.actions[0]?.methodName).toBe('execute');
    const expectedDeposit = walletStorageDepositYocto({
      storageBytes: result.storageBytes,
      remainingAllowanceBytes: 0,
      byteCostYocto: ZERO_BALANCE_QUOTE.byteCostYocto,
      balanceYocto: 0n,
    }).toString();
    expect(call.actions[0]?.deposit).toBe(expectedDeposit);
    expect(call.actions[0]?.deposit).not.toBe('1');
    expect(
      (
        call.actions[0]?.args.request as {
          options?: { refund_unused_deposit?: boolean };
        }
      ).options?.refund_unused_deposit
    ).toBe(true);
    const record = Object.values(
      call.actions[0]?.args.request.action.data ?? {}
    )[0];
    expect(record?.mldsa).toBeNull();
  });

  it('falls back when delegate signing is unavailable or the relay reports allowance exhaustion', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const functionCall = new Session({
      network: 'testnet',
      accountId,
      contract: 'core',
      canAttachDeposit: false,
      methodNames: ['execute'],
      key: {
        publicKey: `ed25519:${base58Encode(ed25519.keygen().publicKey)}`,
        sign: async () => new Uint8Array(64),
      },
    });
    const signer = vi.fn(async () => ({ txHash: 'wallet-fallback' }));
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => functionCall,
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const unavailable = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
    });
    expect(unavailable.path).toBe('wallet');
    const paidDeposit = walletStorageDepositYocto({
      storageBytes: unavailable.storageBytes,
      remainingAllowanceBytes: 6000,
      byteCostYocto: ZERO_BALANCE_QUOTE.byteCostYocto,
      balanceYocto: 0n,
    }).toString();
    expect(
      (signer.mock.calls[0]?.[0] as { actions: Array<{ deposit: string }> })
        .actions[0]?.deposit
    ).toBe(paidDeposit);

    let delegateAttempts = 0;
    const { HttpClient, RelayExecutionError } = await import(
      '../../internal/http.js'
    );
    const relayFetch = vi.fn(async (url: string) => {
      const target = String(url);
      if (target.includes('/relay/latest-block')) {
        return jsonResponse({ block_height: 50 });
      }
      if (target.includes('/relay/delegate')) {
        delegateAttempts += 1;
        return jsonResponse({
          success: false,
          status: 'failure',
          error: 'Smart contract panicked: storage allowance exhausted',
          tx_hash: 'reverted-on-chain',
        });
      }
      return jsonResponse({ error: 'unexpected' }, 500);
    });
    const relayHttp = new HttpClient({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: relayFetch as unknown as typeof fetch,
    });
    await expect(
      relayHttp.post('/relay/delegate?wait=true', { signed_delegate: 'x' })
    ).rejects.toBeInstanceOf(RelayExecutionError);
    delegateAttempts = 0;
    const exhausted = new DmModule(
      relayHttp,
      () => fullAccessSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const paid = await exhausted.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
    });
    expect(delegateAttempts).toBe(1);
    expect(paid.path).toBe('wallet');
    expect(paid.relay.txHash).toBe('wallet-fallback');
    const chainFailureDeposit = walletStorageDepositYocto({
      storageBytes: paid.storageBytes,
      remainingAllowanceBytes: 0,
      byteCostYocto: ZERO_BALANCE_QUOTE.byteCostYocto,
      balanceYocto: 0n,
    }).toString();
    const lastCall = signer.mock.calls.at(-1)?.[0] as {
      actions: Array<{ deposit: string }>;
    };
    expect(lastCall.actions[0]?.deposit).toBe(chainFailureDeposit);
  });

  it('asks the wallet for a FullAccess delegate when execute_session cannot write and sponsorship covers storage', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    let delegateBody = '';
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/relay/delegate')) {
        delegateBody = String(init?.body);
        return jsonResponse({ txHash: 'wallet-delegated' });
      }
      return jsonResponse({ error: `unexpected ${target}` }, 500);
    });
    const walletSignerFn = vi.fn(async () => ({ txHash: 'should-not-run' }));
    const walletDelegateSigner = vi.fn(
      async (req: {
        receiverId: string;
        actions: Array<{
          methodName: string;
          deposit: string;
          args: { request: { action: { data: Record<string, unknown> } } };
        }>;
      }) => {
        expect(req.receiverId).toBe('core.onsocial.testnet');
        expect(req.actions[0]?.methodName).toBe('execute');
        expect(req.actions[0]?.deposit).toBe('1');
        expect(
          Object.keys(req.actions[0]?.args.request.action.data ?? {})
        ).toContain(`dm_device/${device.id}`);
        return { signedDelegate: 'd2FsbGV0LWRlbGVnYXRl' };
      }
    );
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => executeSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: walletSignerFn,
      walletDelegateSigner,
    });
    expect(result.path).toBe('delegate');
    expect(result.relay.txHash).toBe('wallet-delegated');
    expect(walletDelegateSigner).toHaveBeenCalledOnce();
    expect(walletSignerFn).not.toHaveBeenCalled();
    expect(
      fetch.mock.calls.some((call) =>
        String(call[0]).includes('/relay/latest-block')
      )
    ).toBe(false);
    expect(JSON.parse(delegateBody)).toEqual({
      signed_delegate: 'd2FsbGV0LWRlbGVnYXRl',
    });
  });

  it('keeps the wallet deposit when sponsorship covers storage but the wallet cannot sign a delegate', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const signer = vi.fn(async () => ({ txHash: 'wallet-deposit' }));
    const fetch = vi.fn(async () => jsonResponse({ txHash: 'nope' }));
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => executeSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
    });
    expect(result.path).toBe('wallet');
    expect(signer).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the wallet deposit when sponsorship does not cover storage even if the wallet can sign a delegate', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const signer = vi.fn(async () => ({ txHash: 'paid-by-wallet' }));
    const walletDelegateSigner = vi.fn(async () => ({
      signedDelegate: 'should-not-sign',
    }));
    const fetch = vi.fn(async () => jsonResponse({ txHash: 'nope' }));
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => executeSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 0,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
      walletDelegateSigner,
    });
    expect(result.path).toBe('wallet');
    expect(walletDelegateSigner).not.toHaveBeenCalled();
    expect(signer).toHaveBeenCalledOnce();
  });

  it('does not open a wallet deposit when the user rejects the sponsored delegate signature', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const signer = vi.fn(async () => ({ txHash: 'should-not-run' }));
    const walletDelegateSigner = vi.fn(async () => {
      throw new Error('User rejected the delegate');
    });
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => executeSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    await expect(
      mod.registerDevice({
        accountId,
        device,
        signAcct: wallet.signAcct,
        allowanceBytes: 6000,
        storageQuote: ZERO_BALANCE_QUOTE,
        walletSigner: signer,
        walletDelegateSigner,
      })
    ).rejects.toThrow(/rejected the delegate/i);
    expect(signer).not.toHaveBeenCalled();
  });

  it('falls back to a wallet deposit when the sponsored wallet delegate is rejected on chain', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const signer = vi.fn(async () => ({ txHash: 'wallet-after-delegate' }));
    const walletDelegateSigner = vi.fn(async () => ({
      signedDelegate: 'd2FsbGV0LWRlbGVnYXRl',
    }));
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async (url: string) => {
          if (String(url).includes('/relay/delegate')) {
            return jsonResponse({
              success: false,
              status: 'failure',
              error: 'Smart contract panicked: storage allowance exhausted',
              tx_hash: 'reverted-on-chain',
            });
          }
          return jsonResponse({ error: 'unexpected' }, 500);
        }) as unknown as typeof fetch,
      }),
      () => executeSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    const paid = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      storageQuote: ZERO_BALANCE_QUOTE,
      walletSigner: signer,
      walletDelegateSigner,
    });
    expect(walletDelegateSigner).toHaveBeenCalledOnce();
    expect(paid.path).toBe('wallet');
    expect(paid.relay.txHash).toBe('wallet-after-delegate');
  });

  it('rejects a forged account signature and a key that is not FullAccess', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    const { HttpClient } = await import('../../internal/http.js');
    const http = new HttpClient({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: vi.fn(async () =>
        jsonResponse({ value: record, deleted: false })
      ) as unknown as typeof fetch,
    });
    const functionCall = new DmModule(
      http,
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FunctionCall',
        rpcFetch: rpcRecordFetch(record),
      }
    );
    await expect(
      functionCall.getDevice(accountId, device.id)
    ).rejects.toMatchObject({
      code: 'KEY_NOT_FULL_ACCESS',
    });

    const forged = walletSigner();
    const forgedRecord = await signedRecord(accountId, device, forged);
    const missing = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async () =>
          jsonResponse({ value: forgedRecord, deleted: false })
        ) as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'missing',
        rpcFetch: rpcRecordFetch(forgedRecord),
      }
    );
    await expect(missing.getDevice(accountId, device.id)).rejects.toMatchObject(
      {
        code: 'KEY_MISSING',
      }
    );

    let lookups = 0;
    const tampered = {
      ...record,
      acct_sig: {
        ...record.acct_sig,
        signature: bytesToBase64(new Uint8Array(64)),
      },
    };
    const local = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async () =>
          jsonResponse({ value: tampered, deleted: false })
        ) as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => {
          lookups += 1;
          return 'FullAccess';
        },
        rpcFetch: rpcRecordFetch(tampered),
      }
    );
    await expect(local.getDevice(accountId, device.id)).rejects.toMatchObject({
      code: 'DEVICE_RECORD_INVALID',
    });
    expect(lookups).toBe(0);
  });

  it('reads a sender device again after the lookup settles', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    let reads = 0;
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: (async (url, init) => {
          reads += 1;
          return rpcRecordFetch(record)(url, init);
        }) as typeof fetch,
      }
    );
    const first = mod.getDevice(accountId, device.id);
    const overlapping = mod.getDevice(accountId, device.id);
    await expect(first).resolves.toMatchObject({
      device_id: device.id,
    });
    await expect(overlapping).resolves.toMatchObject({
      device_id: device.id,
    });
    const inFlightReads = reads;
    expect(inFlightReads).toBeGreaterThan(0);
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    expect(reads).toBe(inFlightReads * 2);
  });

  it('sees a device revoked outside this client on the next read', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    let revoked = false;
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: (async (url, init) => {
          return (revoked ? ABSENT_DEVICE.rpcFetch : rpcRecordFetch(record))(
            url,
            init
          );
        }) as typeof fetch,
      }
    );
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    revoked = true;
    await expect(mod.getDevice(accountId, device.id)).resolves.toBeNull();
  });

  it('reads a missing device again after it is registered', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    let registered = false;
    let reads = 0;
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: (async (url, init) => {
          reads += 1;
          return (registered ? rpcRecordFetch(record) : ABSENT_DEVICE.rpcFetch)(
            url,
            init
          );
        }) as typeof fetch,
      }
    );
    await expect(mod.getDevice(accountId, device.id)).resolves.toBeNull();
    const missingReads = reads;
    expect(missingReads).toBeGreaterThan(0);
    registered = true;
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    expect(reads).toBeGreaterThan(missingReads);
  });

  it('reads a device from the chain again after this client registers or revokes it', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    let reads = 0;
    const fetch = vi.fn(async (url: string) => {
      const target = String(url);
      if (target.includes('/relay/latest-block')) {
        return jsonResponse({ block_height: 50 });
      }
      if (target.includes('/data/platform-allowance')) {
        return jsonResponse({
          current_allowance: 0,
          first_write_ns: null,
          is_platform_sponsored: false,
          config: {
            onboarding_bytes: 6000,
            daily_refill_bytes: 1000,
            max_allowance_bytes: 6000,
          },
        });
      }
      if (target.includes('/relay/delegate')) {
        return jsonResponse({ txHash: 'device-write' });
      }
      return jsonResponse({ error: `unexpected ${target}` }, 500);
    });
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId),
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: (async (url, init) => {
          reads += 1;
          return rpcRecordFetch(record)(url, init);
        }) as typeof fetch,
      }
    );
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    const cachedReads = reads;
    await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
    });
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    expect(reads).toBeGreaterThan(cachedReads);
    const afterRegister = reads;
    await mod.revokeDevice({
      accountId,
      deviceId: device.id,
    });
    await expect(mod.getDevice(accountId, device.id)).resolves.toMatchObject({
      device_id: device.id,
    });
    expect(reads).toBeGreaterThan(afterRegister);
  });

  it('opens a message only with the registered sender key', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const wallet = walletSigner();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [peer('bob.testnet', bob)],
      plaintext: 'hello',
    });
    const bobWrap = sealed.wraps.filter(
      (wrap) => wrap.recipientDeviceId === bob.id
    );
    const record = await signedRecord('alice.testnet', alice, wallet);
    const message: DmMailboxMessage = {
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
      wrap: bobWrap[0]!,
      acks: [],
    };
    const { HttpClient } = await import('../../internal/http.js');
    const httpFor = () =>
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      });
    const opened = new DmModule(
      httpFor(),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: rpcRecordFetch(record),
      }
    );
    await expect(opened.openText(message, bob)).resolves.toBe('hello');
    expect(await opened.open(message, bob)).toBeInstanceOf(Uint8Array);
    await expect(opened.openTextWithStatus(message, bob)).resolves.toEqual({
      text: 'hello',
      senderUnverified: false,
    });
    await expect(opened.openWithStatus(message, bob)).resolves.toMatchObject({
      senderUnverified: false,
    });

    const other = await signedRecord('alice.testnet', bob, wallet);
    const mismatched = new DmModule(
      httpFor(),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FullAccess',
        rpcFetch: rpcRecordFetch(other),
      }
    );
    await expect(mismatched.openText(message, bob)).rejects.toMatchObject({
      code: 'DEVICE_RECORD_INVALID',
    });

    const notFullAccess = new DmModule(
      httpFor(),
      () => null,
      () => undefined,
      () => undefined,
      {
        fullAccessVerifier: async () => 'FunctionCall',
        rpcFetch: rpcRecordFetch(record),
      }
    );
    await expect(notFullAccess.open(message, bob)).rejects.toMatchObject({
      code: 'KEY_NOT_FULL_ACCESS',
    });
  });

  it('does not fall back to a wallet when the relay error has no typed code', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const signer = vi.fn(async () => ({ txHash: 'should-not-run' }));
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async (url: string) => {
          if (String(url).includes('/relay/latest-block')) {
            return jsonResponse({ block_height: 50 });
          }
          return jsonResponse({ error: 'storage allowance exhausted' }, 400);
        }) as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId),
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    await expect(
      mod.registerDevice({
        accountId,
        device,
        signAcct: wallet.signAcct,
        allowanceBytes: 6000,
        storageQuote: ZERO_BALANCE_QUOTE,
        walletSigner: signer,
      })
    ).rejects.toThrow(/allowance/i);
    expect(signer).not.toHaveBeenCalled();
  });

  it('reads the next RPC url when the first one fails', async () => {
    const accountId = 'alice.testnet';
    const device = generateDmDevice();
    const wallet = walletSigner();
    const record = await signedRecord(accountId, device, wallet);
    const seen: string[] = [];
    const loaded = await loadVerifiedDmDevice({
      accountId,
      deviceId: device.id,
      network: 'testnet',
      rpcUrls: ['https://first.invalid', 'https://second.example'],
      verifier: async () => 'FullAccess',
      fetchImpl: (async (url: string) => {
        seen.push(String(url));
        if (String(url).includes('first.invalid')) {
          throw new Error('rpc down');
        }
        return rpcRecordFetch(record)(url);
      }) as typeof fetch,
    });
    expect(loaded.device_id).toBe(device.id);
    expect(seen[0]).toContain('first.invalid');
    expect(seen.some((url) => url.includes('second.example'))).toBe(true);
  });

  it('refuses to register when neither delegate nor wallet signing is available', async () => {
    const device = generateDmDevice();
    const wallet = walletSigner();
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      ABSENT_DEVICE
    );
    await expect(
      mod.registerDevice({
        accountId: 'alice.near',
        device,
        signAcct: wallet.signAcct,
        allowanceBytes: 0,
      })
    ).rejects.toBeInstanceOf(DmRegistrationError);
  });
});

describe('DM v1 device list and revoke', () => {
  it('lists verified dm_device records and skips null, tombstoned, and invalid entries', async () => {
    const accountId = 'alice.testnet';
    const wallet = walletSigner();
    const active = generateDmDevice();
    const invalid = generateDmDevice();
    const activeRecord = await signedRecord(accountId, active, wallet);
    const invalidRecord = await signedRecord(accountId, invalid, wallet);
    invalidRecord.acct_sig = {
      ...invalidRecord.acct_sig,
      signature: bytesToBase64(new Uint8Array(64)),
    };
    const prefix = `${accountId}/dm_device/`;
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: rpcBytesFetch([
          {
            key: `${prefix}${active.id}`,
            block_height: '10',
            value: activeRecord,
          },
          {
            key: `${prefix}${invalid.id}`,
            block_height: '11',
            value: invalidRecord,
          },
          {
            key: `${prefix}${'ab'.repeat(32)}`,
            block_height: '12',
            value: null,
          },
          {
            key: `${prefix}${'cd'.repeat(32)}`,
            block_height: '13',
          },
        ]),
        fullAccessVerifier: async () => 'FullAccess',
      }
    );

    const listed = await mod.listDevices(accountId);
    expect(listed.map((record) => record.device_id)).toEqual([active.id]);
    const batched = await mod.listDevicesForAccounts([
      accountId,
      accountId,
      'bob.testnet',
    ]);
    expect(Object.keys(batched).sort()).toEqual([accountId, 'bob.testnet']);
    expect(batched[accountId]?.map((record) => record.device_id)).toEqual([
      active.id,
    ]);
  });

  it('revokes a device by writing null through the delegate, then the wallet', async () => {
    const accountId = 'alice.testnet';
    const deviceId = 'ab'.repeat(32);
    let delegateBody = '';
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/relay/latest-block')) {
        return jsonResponse({ block_height: 50 });
      }
      if (target.includes('/data/platform-allowance')) {
        return jsonResponse({
          current_allowance: 0,
          first_write_ns: null,
          config: { onboarding_bytes: 6000 },
        });
      }
      if (target.includes('/relay/delegate')) {
        delegateBody = String(init?.body);
        return jsonResponse({ txHash: 'revoked-delegate' });
      }
      return jsonResponse({ error: `unexpected ${target}` }, 500);
    });
    const { HttpClient } = await import('../../internal/http.js');
    const delegated = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId)
    );
    const viaDelegate = await delegated.revokeDevice({
      accountId,
      deviceId,
    });
    expect(viaDelegate.path).toBe('delegate');
    expect(viaDelegate.deviceId).toBe(deviceId);
    const posted = JSON.parse(delegateBody) as { signed_delegate: string };
    const decoded = decodeDelegate(posted.signed_delegate);
    expect(decoded.methodName).toBe('execute');
    expect(decoded.deposit).toBe(1n);
    expect(decoded.args).toContain(`"dm_device/${deviceId}":null`);
    expect(decoded.args).toContain(`"dm_device_pq/${deviceId}":null`);

    const signer = vi.fn(async () => ({ txHash: 'revoked-wallet' }));
    const paid = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null
    );
    const viaWallet = await paid.revokeDevice({
      accountId,
      deviceId,
      signerAccountId: accountId,
      walletSigner: signer,
    });
    expect(viaWallet.path).toBe('wallet');
    expect(viaWallet.relay.txHash).toBe('revoked-wallet');
    const call = signer.mock.calls[0]?.[0] as {
      actions: Array<{
        args: { request: { action: { data: Record<string, unknown> } } };
      }>;
    };
    expect(call.actions[0]?.args.request.action.data).toEqual({
      [`dm_device/${deviceId}`]: null,
      [`dm_device_pq/${deviceId}`]: null,
    });
    expect(
      (signer.mock.calls[0]?.[0] as { actions: Array<{ deposit: string }> })
        .actions[0]?.deposit
    ).toBe('1');
    expect(viaWallet.storageBytes).toBe(0);
  });

  it('drops devices whose account key is missing or FunctionCall-only and caches the lookup', async () => {
    const accountId = 'alice.testnet';
    const wallet = walletSigner();
    const kept = generateDmDevice();
    const dropped = generateDmDevice();
    const alsoKept = generateDmDevice();
    const keptRecord = await signedRecord(accountId, kept, wallet);
    const sharedRecord = await signedRecord(accountId, alsoKept, wallet);
    const droppedRecord = await signedRecord(
      accountId,
      dropped,
      walletSigner()
    );
    const prefix = `${accountId}/dm_device/`;
    let lookups = 0;
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: rpcBytesFetch([
          { key: `${prefix}${kept.id}`, value: keptRecord },
          { key: `${prefix}${alsoKept.id}`, value: sharedRecord },
          { key: `${prefix}${dropped.id}`, value: droppedRecord },
        ]),
        fullAccessVerifier: async ({ publicKey }) => {
          lookups += 1;
          return publicKey === droppedRecord.acct_sig.public_key
            ? 'FunctionCall'
            : 'FullAccess';
        },
      }
    );
    const listed = await mod.listDevices(accountId);
    expect(listed.map((record) => record.device_id).sort()).toEqual(
      [kept.id, alsoKept.id].sort()
    );
    expect(lookups).toBe(2);
    await mod.listDevices(accountId);
    expect(lookups).toBe(2);
    resetDmAccessPermissionCache();

    const missing = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: rpcBytesFetch([
          { key: `${prefix}${kept.id}`, value: keptRecord },
        ]),
        fullAccessVerifier: async () => 'missing',
      }
    );
    await expect(missing.listDevices(accountId)).resolves.toEqual([]);
    resetDmAccessPermissionCache();

    const failed = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: rpcBytesFetch([
          { key: `${prefix}${kept.id}`, value: keptRecord },
        ]),
        fullAccessVerifier: async () => {
          throw new DmRegistrationError('rpc down', 'RPC_FAILED');
        },
      }
    );
    await expect(failed.listDevices(accountId)).rejects.toMatchObject({
      code: 'RPC_FAILED',
    });
  });

  it('pages past 50 devices and skips a mismatched id, a string that is not the account, and a foreign account', async () => {
    const accountId = 'alice.testnet';
    const wallet = walletSigner();
    const devices = Array.from({ length: 51 }, () => generateDmDevice());
    const records = await Promise.all(
      devices.map((device) => signedRecord(accountId, device, wallet))
    );
    const foreign = await signedRecord(
      'bob.testnet',
      generateDmDevice(),
      wallet
    );
    const mismatched = records[0]!;
    const prefix = `${accountId}/dm_device/`;
    const pageOne = records.slice(0, 50).map((record, index) => ({
      key: `${prefix}${record.device_id}`,
      value: index === 0 ? JSON.stringify(record) : record,
    }));
    const { HttpClient } = await import('../../internal/http.js');
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        params?: { args_base64?: string };
      };
      const args = JSON.parse(
        Buffer.from(body.params?.args_base64 ?? '', 'base64').toString('utf8')
      ) as { from_key?: string | null };
      const entries = args.from_key
        ? [
            {
              key: `${prefix}${records[50]!.device_id}`,
              value: records[50],
            },
            {
              key: `${prefix}${'ee'.repeat(32)}`,
              value: mismatched,
            },
            {
              key: `${prefix}${foreign.device_id}`,
              value: foreign,
            },
          ]
        : pageOne;
      const bytes = Array.from(
        new TextEncoder().encode(JSON.stringify(entries))
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: { result: bytes } }),
      };
    });
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: fetch as unknown as typeof fetch,
        fullAccessVerifier: async () => 'FullAccess',
      }
    );
    const listed = await mod.listDevices(accountId);
    expect(listed).toHaveLength(51);
    expect(listed.map((record) => record.device_id)).toContain(
      records[50]!.device_id
    );
    expect(listed.map((record) => record.device_id)).not.toContain(
      foreign.device_id
    );
    expect(listed.map((record) => record.device_id)).not.toContain(
      'ee'.repeat(32)
    );
  });

  it('rejects an invalid device id and a session for a different account', async () => {
    const { HttpClient } = await import('../../internal/http.js');
    const http = new HttpClient({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: vi.fn() as unknown as typeof fetch,
    });
    const mod = new DmModule(http, () => fullAccessSession('bob.testnet'));
    await expect(
      mod.revokeDevice({
        accountId: 'alice.testnet',
        deviceId: 'not-a-device',
      })
    ).rejects.toMatchObject({ code: 'DEVICE_NOT_REGISTERED' });
    await expect(
      mod.revokeDevice({
        accountId: 'alice.testnet',
        deviceId: 'ab'.repeat(32),
      })
    ).rejects.toThrow(/account must match/i);
  });

  it('falls back to a 1-yocto wallet revoke when the relay reports execution failure', async () => {
    const accountId = 'alice.testnet';
    const deviceId = 'ab'.repeat(32);
    const { HttpClient } = await import('../../internal/http.js');
    const signer = vi.fn(async () => ({ txHash: 'revoked-after-relay' }));
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async (url: string) => {
          const target = String(url);
          if (target.includes('/relay/latest-block')) {
            return jsonResponse({ block_height: 50 });
          }
          if (target.includes('/relay/delegate')) {
            return jsonResponse({
              success: false,
              status: 'failure',
              error: 'Smart contract panicked: storage allowance exhausted',
              tx_hash: 'reverted-on-chain',
            });
          }
          return jsonResponse({ error: 'unexpected' }, 500);
        }) as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId)
    );
    const paid = await mod.revokeDevice({
      accountId,
      deviceId,
      signerAccountId: accountId,
      walletSigner: signer,
    });
    expect(paid.path).toBe('wallet');
    expect(paid.storageBytes).toBe(0);
    expect(paid.relay.txHash).toBe('revoked-after-relay');
    const call = signer.mock.calls[0]?.[0] as {
      actions: Array<{ deposit: string }>;
    };
    expect(call.actions[0]?.deposit).toBe('1');
  });

  it('rejects a wallet revoke whose signer account differs', async () => {
    const { HttpClient } = await import('../../internal/http.js');
    const signer = vi.fn(async () => ({ txHash: 'unused' }));
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      }),
      () => null
    );
    await expect(
      mod.revokeDevice({
        accountId: 'alice.testnet',
        deviceId: 'ab'.repeat(32),
        signerAccountId: 'bob.testnet',
        walletSigner: signer,
      })
    ).rejects.toMatchObject({ code: 'ACCOUNT_MISMATCH' });
    expect(signer).not.toHaveBeenCalled();
  });

  it('throws when device keys fill the 20-page cap', async () => {
    let pages = 0;
    const fetch = vi.fn(async () => {
      pages += 1;
      const entries = Array.from({ length: 50 }, (_, index) => ({
        key: `alice.testnet/dm_device/page-${pages}-key-${index}`,
        value: null,
      }));
      const bytes = Array.from(
        new TextEncoder().encode(JSON.stringify(entries))
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: { result: bytes } }),
      };
    });
    await expect(
      listDmDeviceRecords({
        accountId: 'alice.testnet',
        network: 'testnet',
        fetchImpl: fetch as unknown as typeof fetch,
        verifier: async () => 'FullAccess',
      })
    ).rejects.toMatchObject({ code: 'DEVICE_LIST_TRUNCATED' });
    expect(pages).toBe(20);
  });

  it('throws instead of verifying more than 32 distinct account keys', async () => {
    const accountId = 'alice.testnet';
    const devices = Array.from({ length: 33 }, () => generateDmDevice());
    const records = await Promise.all(
      devices.map(async (device) =>
        signedRecord(accountId, device, walletSigner())
      )
    );
    const prefix = `${accountId}/dm_device/`;
    await expect(
      listDmDeviceRecords({
        accountId,
        network: 'testnet',
        fetchImpl: rpcBytesFetch(
          records.map((record) => ({
            key: `${prefix}${record.device_id}`,
            value: record,
          }))
        ),
        verifier: async () => 'FullAccess',
      })
    ).rejects.toMatchObject({ code: 'DEVICE_KEY_FANOUT' });
  });

  it('looks up account keys with bounded concurrency and a timeout', async () => {
    const accountId = 'alice.testnet';
    const devices = Array.from({ length: 8 }, () => generateDmDevice());
    const records = await Promise.all(
      devices.map(async (device) =>
        signedRecord(accountId, device, walletSigner())
      )
    );
    const prefix = `${accountId}/dm_device/`;
    let active = 0;
    let maxActive = 0;
    const listed = await listDmDeviceRecords({
      accountId,
      network: 'testnet',
      fetchImpl: rpcBytesFetch(
        records.map((record) => ({
          key: `${prefix}${record.device_id}`,
          value: record,
        }))
      ),
      verifier: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 30));
        active -= 1;
        return 'FullAccess';
      },
    });
    expect(listed).toHaveLength(8);
    expect(maxActive).toBeGreaterThan(1);
    expect(maxActive).toBeLessThanOrEqual(4);

    const slow = await signedRecord(
      accountId,
      generateDmDevice(),
      walletSigner()
    );
    await expect(
      listDmDeviceRecords({
        accountId,
        network: 'testnet',
        lookupTimeoutMs: 20,
        fetchImpl: rpcBytesFetch([
          { key: `${prefix}${slow.device_id}`, value: slow },
        ]),
        verifier: () =>
          new Promise((resolve) => {
            setTimeout(() => resolve('FullAccess'), 200);
          }),
      })
    ).rejects.toMatchObject({ code: 'RPC_FAILED' });
  });
});

describe('DM v1 mailbox client', () => {
  it('posts ciphertext with device-auth headers and reads it back', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-onsocial-dm-device']).toBe(alice.id);
      expect(headers['x-onsocial-dm-sig']).toBeTypeOf('string');
      if (
        init?.method === 'POST' &&
        target.endsWith('/developer/dm/v1/messages')
      ) {
        const body = JSON.parse(String(init.body)) as {
          plaintext?: string;
          ciphertext: string;
          signatureDomain: string;
        };
        expect(body.plaintext).toBeUndefined();
        expect(body.signatureDomain).toBe(DM_V1_MESSAGE_DOMAIN);
        expect(body.ciphertext.length).toBeGreaterThan(0);
        return jsonResponse({
          message: {
            id: '0123456789abcdef',
            createdAt: '2026-01-01T00:00:00.000Z',
            conversationId: 'alice.near::bob.near',
          },
        });
      }
      if (target.includes('/developer/dm/v1/messages/wait')) {
        return jsonResponse({ changed: false, latestId: null });
      }
      if (target.includes('/developer/dm/v1/messages?')) {
        return jsonResponse({ messages: [], nextCursor: null });
      }
      if (target.endsWith('/developer/dm/v1/acks')) {
        const body = JSON.parse(String(init?.body)) as {
          signatureDomain: string;
        };
        expect(body.signatureDomain).toBe('onsocial-dm-v1:ack');
        return jsonResponse({
          ack: {
            messageId: '0123456789abcdef',
            accountId: 'alice.near',
            deviceId: alice.id,
            ackedAt: '2026-01-01T00:00:00.000Z',
            signature: 'sig',
            signatureDomain: 'onsocial-dm-v1:ack',
          },
        });
      }
      return jsonResponse({ error: target }, 500);
    });
    const { HttpClient } = await import('../../internal/http.js');
    const mod = new DmModule(
      new HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: fetch as unknown as typeof fetch,
      })
    );
    const sent = await mod.send({
      senderAccountId: 'alice.near',
      device: alice,
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'sealed',
      id: '0123456789abcdef',
    });
    expect(sent.message.id).toBe('0123456789abcdef');
    expect(
      openDmText({
        envelope: {
          ...sent.envelope,
          wraps: sent.envelope.wraps.filter(
            (wrap) => wrap.recipientDeviceId === bob.id
          ),
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toBe('sealed');
    await mod.list({ accountId: 'alice.near', device: alice });
    await expect(
      mod.wait({ accountId: 'alice.near', device: alice })
    ).resolves.toEqual({ changed: false, latestId: null });
    await mod.ack({
      accountId: 'alice.near',
      device: alice,
      messageId: '0123456789abcdef',
    });
    fetch.mockImplementationOnce(async (url: string, init?: RequestInit) => {
      expect(String(url)).toContain(
        '/developer/dm/v1/messages/0123456789abcdef'
      );
      expect(init?.method).toBe('DELETE');
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-onsocial-dm-device']).toBe(alice.id);
      return jsonResponse({ deleted: true });
    });
    await expect(
      mod.deleteMessage({
        accountId: 'alice.near',
        device: alice,
        messageId: '0123456789abcdef',
      })
    ).resolves.toEqual({ deleted: true });
    expect(
      new OnSocial({ fetch: fetch as unknown as typeof fetch }).dm
    ).toBeInstanceOf(DmModule);
  });
});

describe('DM v1 backup device record', () => {
  it('keeps a normal device record free of the backup role', () => {
    const device = generateDmDevice();
    const accountId = 'alice.testnet';
    const nonce = new Uint8Array(32);
    const network = 'testnet' as const;
    const contractId = 'core.onsocial.testnet';
    const message = canonicalAcctMessage({
      accountId,
      deviceId: device.id,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
    });
    const wallet = generateDmDevice();
    const record = buildDmDeviceRecord({
      accountId,
      network,
      contractId,
      device,
      acct: {
        nonce,
        publicKey: accountPublicKey(wallet.ed25519PublicKey),
        signature: bytesToBase64(
          signNep413({
            secretKey: wallet.ed25519SecretKey,
            message,
            nonce,
            recipient: dmAcctRecipient(network, contractId),
          })
        ),
      },
    });
    expect(record.role).toBeUndefined();
    expect(record.kdf).toBeUndefined();
    expect(verifyDmDeviceRecord(record, accountId).ok).toBe(true);
    expect(
      verifyDmDeviceRecord({ ...record, device_id: 'backup' }, accountId).ok
    ).toBe(false);
  });

  it('opens a message whose sender device was revoked', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [peer('bob.testnet', bob)],
      plaintext: 'still here',
    });
    const message = {
      id: envelope.id,
      conversationId: 'alice.testnet::bob.testnet',
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      senderDeviceId: alice.id,
      createdAt: '2026-01-01T00:00:00.000Z',
      ciphertext: envelope.ciphertext,
      nonce: envelope.nonce,
      signature: envelope.signature,
      signatureDomain: envelope.signatureDomain,
      wrapHashes: envelope.wrapHashes,
      wrap: envelope.wraps.find((item) => item.recipientDeviceId === bob.id)!,
      acks: [],
    };
    const { HttpClient } = await import('../../internal/http.js');
    const http = new HttpClient({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: (async () => jsonResponse({})) as unknown as typeof fetch,
    });
    const mod = new DmModule(
      http,
      () => null,
      () => undefined,
      () => undefined,
      {
        rpcFetch: rpcBytesFetch({ value: null, deleted: true }),
        rpcUrls: ['https://rpc.test'],
      }
    );
    await expect(mod.openText(message, bob)).rejects.toThrow(/not registered/i);
    await expect(mod.open(message, bob)).rejects.toThrow(/not registered/i);
    expect(
      await mod.openTextWithStatus(message, bob, { allowRevokedSender: true })
    ).toEqual({
      text: 'still here',
      senderUnverified: true,
    });
    const revoked = await mod.openWithStatus(message, bob, {
      allowRevokedSender: true,
    });
    expect(revoked.senderUnverified).toBe(true);
    expect(new TextDecoder().decode(revoked.plaintext)).toBe('still here');
  });
});
