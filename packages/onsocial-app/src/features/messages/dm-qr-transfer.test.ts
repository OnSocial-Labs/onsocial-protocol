import { describe, expect, it, vi } from 'vitest';
import {
  ML_DSA_65_SIGNATURE_BYTES,
  base64ToBytes,
  bytesToBase64,
  canonicalMessageBytes,
  generateDmDevice,
  generateMlDsa65Keypair,
  historyGrantForMessage,
  sealDmMessage,
  signMlDsa65,
} from '@onsocial/sdk';
import { publishPasskeyBackup } from './dm-backup-actions';
import { mergeRestoredItems } from './dm-history-store';
import {
  eachMailboxPage,
  ingestQrGrants,
  recordQrIntake,
} from './dm-qr-transfer';

describe('QR history transfer', () => {
  it('pages every mailbox page, then decrypts, stores, and acks the grant', async () => {
    const sender = generateDmDevice();
    const target = generateDmDevice();
    const first = sealDmMessage({
      id: 'aaaaaaaaaaaaaaaa',
      sender,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: target.id,
          ed25519PublicKey: target.ed25519PublicKey,
          mlKemPublicKey: target.mlKemPublicKey,
        },
      ],
      plaintext: 'page one',
    });
    const second = sealDmMessage({
      id: 'bbbbbbbbbbbbbbbb',
      sender,
      senderAccountId: 'alice.testnet',
      recipientAccountId: 'bob.testnet',
      recipientDevices: [
        {
          accountId: 'bob.testnet',
          deviceId: target.id,
          ed25519PublicKey: target.ed25519PublicKey,
          mlKemPublicKey: target.mlKemPublicKey,
        },
      ],
      plaintext: 'page two',
    });
    const listed = await eachMailboxPage(async (cursor) => {
      if (!cursor) {
        return {
          messages: [
            {
              ...mailbox(first, sender.id),
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          nextCursor: 'next',
        };
      }
      return {
        messages: [
          {
            ...mailbox(second, sender.id),
            createdAt: '2026-01-01T00:01:00.000Z',
          },
        ],
        nextCursor: null,
      };
    });
    expect(listed.map((message) => message.id)).toEqual([
      'aaaaaaaaaaaaaaaa',
      'bbbbbbbbbbbbbbbb',
    ]);

    const now = Date.now();
    const token = 'ab'.repeat(32);
    const reader = { ...target, id: target.id };
    const grant = historyGrantForMessage({
      sender,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: reader.id,
        ed25519PublicKey: reader.ed25519PublicKey,
        mlKemPublicKey: reader.mlKemPublicKey,
      },
      messageId: first.id,
      wrap: first.wraps.find((item) => item.recipientDeviceId === sender.id)!,
      token,
      exp: now + 60_000,
      ciphertext: first.ciphertext,
      messageNonce: first.nonce,
      recipientAccountId: 'bob.testnet',
      conversationId: 'alice.testnet::bob.testnet',
      messageCreatedAt: '2026-01-01T00:00:00.000Z',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: sender.id,
      messageSignature: first.signature,
      messageWrapHashes: first.wrapHashes,
      totalGrants: 1,
    });
    const taken = await ingestQrGrants({
      grants: [grant],
      reader,
      token,
      nowMs: now,
      senderKey: async () => ({
        key: sender.ed25519PublicKey,
        unverified: false,
      }),
    });
    expect(taken.items.map((item) => item.text)).toEqual(['page one']);
    expect(taken.ackIds).toEqual([grant.id]);
    expect(taken.skipped).toBe(0);
    expect(bytesToBase64(sender.ed25519PublicKey).length).toBeGreaterThan(0);
  });

  it('does not store a passkey blob when the chain write fails', async () => {
    const putBackupBlob = vi.fn(async () => undefined);
    await expect(
      publishPasskeyBackup({
        registerBackupDevice: async () => {
          throw new Error('wallet declined');
        },
        putBackupBlob,
      })
    ).rejects.toThrow('wallet declined');
    expect(putBackupBlob).not.toHaveBeenCalled();
  });

  it('retries the blob upload once after the backup key is on chain', async () => {
    const putBackupBlob = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(undefined);
    await publishPasskeyBackup({
      registerBackupDevice: async () => undefined,
      putBackupBlob,
    });
    expect(putBackupBlob).toHaveBeenCalledTimes(2);
  });

  it('says the chain key was saved when the blob upload fails twice', async () => {
    const putBackupBlob = vi.fn(async () => {
      throw new Error('network');
    });
    await expect(
      publishPasskeyBackup({
        registerBackupDevice: async () => undefined,
        putBackupBlob,
      })
    ).rejects.toThrow(/saved on chain/i);
    expect(putBackupBlob).toHaveBeenCalledTimes(2);
  });

  it('stores a peer-sent message under the original sender', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const next = generateDmDevice();
    const sealed = sealDmMessage({
      id: 'cccccccccccccccc',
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
      plaintext: 'from alice',
    });
    const now = Date.now();
    const token = 'cd'.repeat(32);
    const grant = historyGrantForMessage({
      sender: bob,
      accountId: 'bob.testnet',
      target: {
        accountId: 'bob.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === bob.id)!,
      token,
      exp: now + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      conversationId: 'alice.testnet::bob.testnet',
      messageCreatedAt: '2026-01-01T00:00:00.000Z',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: sealed.signature,
      messageWrapHashes: sealed.wrapHashes,
      totalGrants: 1,
    });
    const taken = await ingestQrGrants({
      grants: [grant],
      reader: next,
      token,
      nowMs: now,
      senderKey: async (accountId, deviceId) => {
        if (accountId === 'bob.testnet' && deviceId === bob.id) {
          return { key: bob.ed25519PublicKey, unverified: false };
        }
        if (accountId === 'alice.testnet' && deviceId === alice.id) {
          return { key: alice.ed25519PublicKey, unverified: false };
        }
        return null;
      },
    });
    expect(taken.items).toHaveLength(1);
    expect(taken.items[0]?.senderAccountId).toBe('alice.testnet');
    expect(taken.items[0]?.text).toBe('from alice');
    expect(taken.items[0]?.senderUnverified).toBeUndefined();
    expect(taken.ackIds).toEqual([grant.id]);
  });

  it('rejects a grant whose message signature was tampered', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const next = generateDmDevice();
    const sealed = sealDmMessage({
      id: 'dddddddddddddddd',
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
      plaintext: 'from alice',
    });
    const now = Date.now();
    const token = 'ef'.repeat(32);
    const grant = historyGrantForMessage({
      sender: bob,
      accountId: 'bob.testnet',
      target: {
        accountId: 'bob.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === bob.id)!,
      token,
      exp: now + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      conversationId: 'alice.testnet::bob.testnet',
      messageCreatedAt: '2026-01-01T00:00:00.000Z',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: bytesToBase64(new Uint8Array(64).fill(9)),
      messageWrapHashes: sealed.wrapHashes,
      totalGrants: 1,
    });
    const taken = await ingestQrGrants({
      grants: [grant],
      reader: next,
      token,
      nowMs: now,
      senderKey: async (accountId, deviceId) => {
        if (accountId === 'bob.testnet' && deviceId === bob.id) {
          return { key: bob.ed25519PublicKey, unverified: false };
        }
        return { key: alice.ed25519PublicKey, unverified: false };
      },
    });
    expect(taken.items).toEqual([]);
    expect(taken.ackIds).toEqual([]);
    expect(taken.skipped).toBe(1);
  });

  it('verifies a PQ sender from the device record and rejects an Ed25519 downgrade', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const next = generateDmDevice();
    const pq = generateMlDsa65Keypair();
    const sealed = sealDmMessage({
      id: 'eeeeeeeeeeeeeeee',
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
      plaintext: 'from pq',
    });
    const pqSignature = bytesToBase64(
      signMlDsa65(
        canonicalMessageBytes({
          id: sealed.id,
          senderAccountId: sealed.senderAccountId,
          senderDeviceId: sealed.senderDeviceId,
          recipientAccountId: sealed.recipientAccountId,
          nonce: sealed.nonce,
          ciphertext: sealed.ciphertext,
          wrapCommitments: sealed.wrapHashes,
          alg: 'ml-dsa-65',
        }),
        pq.secretKey
      )
    );
    expect(Buffer.from(pqSignature, 'base64').length).toBe(
      ML_DSA_65_SIGNATURE_BYTES
    );
    const now = Date.now();
    const token = 'aa'.repeat(32);
    const grantFor = (messageSignature: string) =>
      historyGrantForMessage({
        sender: bob,
        accountId: 'bob.testnet',
        target: {
          accountId: 'bob.testnet',
          deviceId: next.id,
          ed25519PublicKey: next.ed25519PublicKey,
          mlKemPublicKey: next.mlKemPublicKey,
        },
        messageId: sealed.id,
        wrap: sealed.wraps.find((item) => item.recipientDeviceId === bob.id)!,
        token,
        exp: now + 60_000,
        ciphertext: sealed.ciphertext,
        messageNonce: sealed.nonce,
        recipientAccountId: 'bob.testnet',
        conversationId: 'alice.testnet::bob.testnet',
        messageCreatedAt: '2026-01-01T00:00:00.000Z',
        messageSenderAccountId: 'alice.testnet',
        messageSenderDeviceId: alice.id,
        messageSignature,
        messageWrapHashes: sealed.wrapHashes,
        totalGrants: 1,
      });
    const senderKey = async (accountId: string, deviceId: string) => {
      if (accountId === 'bob.testnet' && deviceId === bob.id) {
        return { key: bob.ed25519PublicKey, unverified: false };
      }
      return {
        key: alice.ed25519PublicKey,
        mldsa: pq.publicKey,
        pq: true,
        unverified: false,
      };
    };
    const taken = await ingestQrGrants({
      grants: [grantFor(pqSignature)],
      reader: next,
      token,
      nowMs: now,
      senderKey,
    });
    expect(taken.items.map((item) => item.text)).toEqual(['from pq']);
    expect(taken.skipped).toBe(0);
    const downgrade = await ingestQrGrants({
      grants: [grantFor(sealed.signature)],
      reader: next,
      token,
      nowMs: now,
      senderKey,
    });
    expect(downgrade.items).toEqual([]);
    expect(downgrade.skipped).toBe(1);
    const missingKey = await ingestQrGrants({
      grants: [grantFor(sealed.signature)],
      reader: next,
      token,
      nowMs: now,
      senderKey: async (accountId, deviceId) => {
        if (accountId === 'bob.testnet' && deviceId === bob.id) {
          return { key: bob.ed25519PublicKey, unverified: false };
        }
        return {
          key: alice.ed25519PublicKey,
          mldsa: null,
          pq: true,
          unverified: true,
        };
      },
    });
    expect(missingKey.items).toEqual([]);
    expect(missingKey.skipped).toBe(1);
  });

  it('opens a deleted PQ sender unverified instead of checking Ed25519', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const next = generateDmDevice();
    const pq = generateMlDsa65Keypair();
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
      plaintext: 'deleted pq',
    });
    const pqSignature = bytesToBase64(
      signMlDsa65(
        canonicalMessageBytes({
          id: sealed.id,
          senderAccountId: sealed.senderAccountId,
          senderDeviceId: sealed.senderDeviceId,
          recipientAccountId: sealed.recipientAccountId,
          nonce: sealed.nonce,
          ciphertext: sealed.ciphertext,
          wrapCommitments: sealed.wrapHashes,
          alg: 'ml-dsa-65',
        }),
        pq.secretKey
      )
    );
    expect(base64ToBytes(pqSignature)?.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    const now = Date.now();
    const token = 'bb'.repeat(32);
    const grant = historyGrantForMessage({
      sender: bob,
      accountId: 'bob.testnet',
      target: {
        accountId: 'bob.testnet',
        deviceId: next.id,
        ed25519PublicKey: next.ed25519PublicKey,
        mlKemPublicKey: next.mlKemPublicKey,
      },
      messageId: sealed.id,
      wrap: sealed.wraps.find((item) => item.recipientDeviceId === bob.id)!,
      token,
      exp: now + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: 'bob.testnet',
      conversationId: 'alice.testnet::bob.testnet',
      messageCreatedAt: '2026-01-01T00:00:00.000Z',
      messageSenderAccountId: 'alice.testnet',
      messageSenderDeviceId: alice.id,
      messageSignature: pqSignature,
      messageWrapHashes: sealed.wrapHashes,
      totalGrants: 1,
    });
    const taken = await ingestQrGrants({
      grants: [grant],
      reader: next,
      token,
      nowMs: now,
      senderKey: async (accountId, deviceId) => {
        if (accountId === 'bob.testnet' && deviceId === bob.id) {
          return { key: bob.ed25519PublicKey, unverified: false };
        }
        return { key: alice.ed25519PublicKey, unverified: true };
      },
    });
    expect(taken.items.map((item) => item.text)).toEqual(['deleted pq']);
    expect(taken.items[0]?.senderUnverified).toBe(true);
    expect(taken.skipped).toBe(0);
  });

  it('keeps accepting grants until the signed total arrives', () => {
    const seen = new Set<string>();
    const first = Array.from({ length: 100 }, (_, index) => `g${index}`);
    expect(recordQrIntake(seen, first, 150, false)).toEqual({
      count: 100,
      done: false,
    });
    const rest = Array.from({ length: 50 }, (_, index) => `h${index}`);
    expect(recordQrIntake(seen, rest, 150, false)).toEqual({
      count: 150,
      done: true,
    });
    expect(recordQrIntake(seen, ['late'], 150, true)).toEqual({
      count: 151,
      done: true,
    });
  });

  it('merges restored messages without dropping earlier rows', () => {
    const merged = mergeRestoredItems(
      [
        {
          id: 'older',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: 'alice.testnet',
          recipientAccountId: 'bob.testnet',
          createdAt: '2026-01-01T00:00:00.000Z',
          text: 'keep',
        },
      ],
      [
        {
          id: 'newer',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: 'bob.testnet',
          recipientAccountId: 'alice.testnet',
          createdAt: '2026-01-02T00:00:00.000Z',
          text: 'add',
        },
        {
          id: 'older',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: 'alice.testnet',
          recipientAccountId: 'bob.testnet',
          createdAt: '2026-01-01T00:00:00.000Z',
          text: 'replaced',
        },
      ]
    );
    expect(merged.map((item) => item.id)).toEqual(['older', 'newer']);
    expect(merged[0]?.text).toBe('replaced');
    expect(merged[1]?.text).toBe('add');
  });
});

function mailbox(sealed: ReturnType<typeof sealDmMessage>, deviceId: string) {
  return {
    id: sealed.id,
    conversationId: 'alice.testnet::bob.testnet',
    senderAccountId: 'alice.testnet',
    recipientAccountId: 'bob.testnet',
    senderDeviceId: sealed.senderDeviceId,
    ciphertext: sealed.ciphertext,
    nonce: sealed.nonce,
    signature: sealed.signature,
    signatureDomain: sealed.signatureDomain,
    wrapHashes: sealed.wrapHashes,
    wrap: sealed.wraps.find((item) => item.recipientDeviceId === deviceId)!,
    acks: [],
  };
}
