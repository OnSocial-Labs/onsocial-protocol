import { describe, expect, it, vi } from 'vitest';
import {
  bytesToBase64,
  generateDmDevice,
  historyGrantForMessage,
  sealDmMessage,
} from '@onsocial/sdk';
import { publishPasskeyBackup } from './dm-backup-actions';
import { eachMailboxPage, ingestQrGrants } from './dm-qr-transfer';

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
    });
    const taken = await ingestQrGrants({
      grants: [grant],
      reader,
      token,
      nowMs: now,
      senderKey: async () => sender.ed25519PublicKey,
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
