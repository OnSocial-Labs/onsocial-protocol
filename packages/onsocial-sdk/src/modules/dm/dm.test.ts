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
import {
  accountPublicKey,
  allowanceBytesForDeviceRecord,
  chooseDeviceRegistrationPath,
  DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO,
  DM_V1_DOMAIN,
  DM_V1_MESSAGE_DOMAIN,
  DmModule,
  DmRegistrationError,
  dmDeviceStorageBytes,
  fullAccessExecuteDelegateAvailable,
  generateDmDevice,
  openDmText,
  PLATFORM_ONBOARDING_ALLOWANCE_BYTES,
  sealDmMessage,
  signNep413,
  verifyDmDeviceRecord,
  type DmDeviceKeys,
  type DmPublicDevice,
} from './index.js';

function peer(accountId: string, device: DmDeviceKeys): DmPublicDevice {
  return {
    accountId,
    deviceId: device.id,
    ed25519PublicKey: device.ed25519PublicKey,
    mlKemPublicKey: device.mlKemPublicKey,
  };
}

function walletSigner() {
  const keys = ed25519.keygen();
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
    const wallet = walletSigner();
    const mod = new DmModule({} as never);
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

    const signed = await (async () => {
      const nonce = new Uint8Array(32);
      crypto.getRandomValues(nonce);
      const { buildDmDeviceRecord } = await import('./record.js');
      const { canonicalAcctMessage } = await import('./domain.js');
      const message = canonicalAcctMessage({
        accountId: 'alice.near',
        deviceId: device.id,
        ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
        mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      });
      const acct = await wallet.signAcct({
        message,
        recipient: 'onsocial-dm-v1',
        nonce,
      });
      return buildDmDeviceRecord({
        accountId: 'alice.near',
        device,
        acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
      });
    })();
    expect(signed.domain).toBe(DM_V1_DOMAIN);
    expect(signed.mldsa).toBeNull();
    expect(verifyDmDeviceRecord(signed, 'alice.near').ok).toBe(true);
    expect(
      verifyDmDeviceRecord({ ...signed, mldsa: 'present' }, 'alice.near').ok
    ).toBe(false);
    expect(
      verifyDmDeviceRecord(
        {
          ...signed,
          acct_sig: {
            ...signed.acct_sig,
            message: 'onsocial-dm-v1:acct\nv:1\nnope',
          },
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
    expect(src).not.toMatch(
      /\bx25519\b|\bp384\b|\bxwing\b|X-Wing|ml_kem512|ml_kem768|ml_dsa|hybrid\.js/
    );
  });
});

describe('DM v1 device registration', () => {
  beforeEach(() => {
    __resetLatestBlockCache();
  });

  it('draws the 6,000 B onboarding allowance before a later balance', () => {
    expect(PLATFORM_ONBOARDING_ALLOWANCE_BYTES).toBe(6000);
    expect(DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO).toBe(1n);
    expect(allowanceBytesForDeviceRecord(null)).toBe(6000);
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
      () => fullAccessSession(accountId)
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
      () => fullAccessSession(accountId)
    );
    const result = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 1,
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
    expect(call.actions[0]?.deposit).toBe('1');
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
      () => functionCall
    );
    const unavailable = await mod.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      walletSigner: signer,
    });
    expect(unavailable.path).toBe('wallet');

    let delegateAttempts = 0;
    const exhausted = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn(async (url: string) => {
          const target = String(url);
          if (target.includes('/relay/latest-block')) {
            return jsonResponse({ block_height: 50 });
          }
          if (target.includes('/relay/delegate')) {
            delegateAttempts += 1;
            return jsonResponse({ error: 'storage allowance exhausted' }, 400);
          }
          return jsonResponse({ error: 'unexpected' }, 500);
        }) as unknown as typeof fetch,
      }),
      () => fullAccessSession(accountId)
    );
    const paid = await exhausted.registerDevice({
      accountId,
      device,
      signAcct: wallet.signAcct,
      allowanceBytes: 6000,
      walletSigner: signer,
    });
    expect(delegateAttempts).toBe(1);
    expect(paid.path).toBe('wallet');
    expect(paid.relay.txHash).toBe('wallet-fallback');
  });

  it('refuses to register when neither delegate nor wallet signing is available', async () => {
    const device = generateDmDevice();
    const wallet = walletSigner();
    const mod = new DmModule(
      new (await import('../../internal/http.js')).HttpClient({
        network: 'testnet',
        gatewayUrl: 'https://gateway.test',
        fetch: vi.fn() as unknown as typeof fetch,
      })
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
    await mod.ack({
      accountId: 'alice.near',
      device: alice,
      messageId: '0123456789abcdef',
    });
    expect(
      new OnSocial({ fetch: fetch as unknown as typeof fetch }).dm
    ).toBeInstanceOf(DmModule);
  });
});
