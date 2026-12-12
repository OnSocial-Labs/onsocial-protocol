import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from './bytes.js';
import {
  acceptLiveHistoryGrants,
  backupDeviceFromPhrase,
  createQrLinkPayload,
  deriveBackupRoot,
  dmDeviceFingerprint,
  encodeQrLink,
  generateRecoveryPhrase,
  historyGrantForMessage,
  openHistoryGrant,
  parseQrLink,
  passkeyPrfSalt,
  qrLinkLive,
  restoreBackupDevice,
  sealHistoryGrant,
  unwrapBackupRoot,
  validateRecoveryPhrase,
  verifyQrTransferTarget,
  wrapBackupRoot,
} from './backup.js';
import { generateDmDevice, signNep413 } from './crypto.js';
import {
  DM_BACKUP_DEVICE_ID,
  DM_QR_TTL_MS,
  DM_V1_PRF_SALT,
  canonicalAcctMessage,
  dmAcctRecipient,
} from './domain.js';
import {
  accountPublicKey,
  buildDmBackupDeviceRecord,
  buildDmDeviceRecord,
  DM_BACKUP_KDF,
  verifyDmDeviceRecord,
  type DmKdfParams,
} from './record.js';
import { sealDmMessage } from './seal.js';
import { sha256 } from '@noble/hashes/sha2';
import { utf8ToBytes } from '@noble/hashes/utils';

const TINY_KDF: DmKdfParams = { alg: 'argon2id', m: 8, t: 1, p: 1 };

function walletSign(message: string, nonce: Uint8Array, recipient: string) {
  const wallet = generateDmDevice();
  return {
    publicKey: accountPublicKey(wallet.ed25519PublicKey),
    signature: bytesToBase64(
      signNep413({
        secretKey: wallet.ed25519SecretKey,
        message,
        nonce,
        recipient,
      })
    ),
  };
}

describe('DM v1 recovery phrase and backup device', () => {
  it('encodes 128-bit entropy as the BIP-39 12-word vector', () => {
    const phrase = generateRecoveryPhrase(new Uint8Array(16));
    expect(phrase).toBe(
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
    );
    expect(validateRecoveryPhrase(phrase)).toBe(true);
    expect(
      validateRecoveryPhrase(
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon zoo'
      )
    ).toBe(false);
  });

  it('uses Argon2id 64 MiB by default and honors a stored kdf on restore', async () => {
    expect(DM_BACKUP_KDF).toEqual({
      alg: 'argon2id',
      m: 64 * 1024,
      t: 3,
      p: 1,
    });
    const accountId = 'alice.testnet';
    const phrase = generateRecoveryPhrase();
    const { device } = await backupDeviceFromPhrase({
      accountId,
      phrase,
      kdf: TINY_KDF,
    });
    expect(device.id).toBe(DM_BACKUP_DEVICE_ID);
    const nonce = new Uint8Array(32);
    const network = 'testnet' as const;
    const contractId = 'core.onsocial.testnet';
    const message = canonicalAcctMessage({
      accountId,
      deviceId: DM_BACKUP_DEVICE_ID,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
      role: 'backup',
      kdf: TINY_KDF,
    });
    const acct = walletSign(
      message,
      nonce,
      dmAcctRecipient(network, contractId)
    );
    const record = buildDmBackupDeviceRecord({
      accountId,
      network,
      contractId,
      device,
      kdf: TINY_KDF,
      acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
    });
    expect(verifyDmDeviceRecord(record, accountId).ok).toBe(true);
    expect(record.role).toBe('backup');
    expect(record.device_id).toBe('backup');
    const restored = await restoreBackupDevice({
      accountId,
      phrase,
      record,
    });
    expect(bytesToBase64(restored.ed25519PublicKey)).toBe(record.ed25519);
    await expect(
      restoreBackupDevice({
        accountId,
        phrase: generateRecoveryPhrase(),
        record,
      })
    ).rejects.toThrow('Wrong words.');
  });

  it('wraps the root with the passkey PRF and keeps the phrase out of the clear', () => {
    const root = new Uint8Array(32).fill(7);
    const prf = new Uint8Array(32).fill(9);
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const blob = wrapBackupRoot({ root, prfOut: prf, phrase });
    expect(passkeyPrfSalt()).toEqual(sha256(utf8ToBytes(DM_V1_PRF_SALT)));
    expect(blob.ciphertext.includes('abandon')).toBe(false);
    expect(unwrapBackupRoot({ blob, prfOut: prf })).toEqual({
      root,
      phrase,
    });
    expect(deriveBackupRoot).toBeTypeOf('function');
  });
});

describe('DM v1 QR transfer and history grants', () => {
  it('carries no secrets and expires after five minutes', () => {
    const now = 1_700_000_000_000;
    const device = generateDmDevice();
    const fp = dmDeviceFingerprint({
      accountId: 'alice.testnet',
      deviceId: device.id,
      ed25519: bytesToBase64(device.ed25519PublicKey),
      mlKem1024: bytesToBase64(device.mlKemPublicKey),
    });
    const payload = createQrLinkPayload({
      account: 'Alice.testnet',
      deviceId: device.id,
      fingerprint: fp,
      nowMs: now,
    });
    expect(payload.exp - now).toBe(DM_QR_TTL_MS);
    expect(payload.account).toBe('alice.testnet');
    const encoded = encodeQrLink(payload);
    expect(encoded).not.toMatch(/secret|seed|phrase|root/i);
    expect(parseQrLink(encoded)).toEqual(payload);
    expect(
      parseQrLink(JSON.stringify({ ...payload, root: 'nope' }))
    ).toBeNull();
    expect(qrLinkLive(payload, payload.exp - 1)).toBe(true);
    expect(qrLinkLive(payload, payload.exp)).toBe(false);
  });

  it('signs a history grant for a live token and opens it on the target device', () => {
    const sender = generateDmDevice();
    const target = generateDmDevice();
    const now = 1_700_000_000_000;
    const token = 'ab'.repeat(32);
    const grant = sealHistoryGrant({
      sender,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: '0123456789abcdef',
      messageKey: new Uint8Array(32).fill(4),
      token,
      exp: now + 60_000,
    });
    expect(
      openHistoryGrant({
        grant,
        reader: target,
        senderPublicKey: sender.ed25519PublicKey,
        nowMs: now,
        token,
      })
    ).toEqual(new Uint8Array(32).fill(4));
    expect(
      acceptLiveHistoryGrants([grant], {
        token,
        nowMs: now,
        targetDeviceId: target.id,
      })
    ).toEqual([grant]);
    expect(
      acceptLiveHistoryGrants([grant], {
        token: 'cd'.repeat(32),
        nowMs: now,
        targetDeviceId: target.id,
      })
    ).toEqual([]);
    expect(() =>
      openHistoryGrant({
        grant,
        reader: target,
        senderPublicKey: sender.ed25519PublicKey,
        nowMs: grant.exp,
        token,
      })
    ).toThrow(/expired/i);
  });

  it('re-wraps an existing device wrap into a history grant', () => {
    const sender = generateDmDevice();
    const target = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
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
      plaintext: 'history',
    });
    const wrap = envelope.wraps.find(
      (item) => item.recipientDeviceId === sender.id
    );
    expect(wrap).toBeTruthy();
    const grant = historyGrantForMessage({
      sender,
      accountId: 'alice.testnet',
      target: {
        accountId: 'alice.testnet',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: envelope.id,
      wrap: wrap!,
      token: '11'.repeat(32),
      exp: Date.now() + 60_000,
    });
    expect(grant.targetDeviceId).toBe(target.id);
    expect(grant.signatureDomain).toBe('onsocial-dm-v1:history-grant');
  });

  it('rejects a QR fingerprint that does not match the on-chain device', () => {
    const device = generateDmDevice();
    const nonce = new Uint8Array(32);
    const network = 'testnet' as const;
    const contractId = 'core.onsocial.testnet';
    const message = canonicalAcctMessage({
      accountId: 'alice.testnet',
      deviceId: device.id,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
    });
    const acct = walletSign(
      message,
      nonce,
      dmAcctRecipient(network, contractId)
    );
    const record = buildDmDeviceRecord({
      accountId: 'alice.testnet',
      network,
      contractId,
      device,
      acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
    });
    const payload = createQrLinkPayload({
      account: 'alice.testnet',
      deviceId: device.id,
      fingerprint: 'ab'.repeat(32),
    });
    expect(verifyQrTransferTarget(record, payload)).toEqual({
      ok: false,
      reason: 'fp',
    });
  });

  it('binds role and kdf into the account signature', () => {
    const device = generateDmDevice();
    const nonce = new Uint8Array(32);
    const network = 'testnet' as const;
    const contractId = 'core.onsocial.testnet';
    const kdf = TINY_KDF;
    const message = canonicalAcctMessage({
      accountId: 'alice.testnet',
      deviceId: DM_BACKUP_DEVICE_ID,
      ed25519PublicKeyB64: bytesToBase64(device.ed25519PublicKey),
      mlKemPublicKeyB64: bytesToBase64(device.mlKemPublicKey),
      network,
      contractId,
      role: 'backup',
      kdf,
    });
    expect(message).toContain('role:backup');
    expect(message).toContain('kdf:argon2id:8:1:1');
    const acct = walletSign(
      message,
      nonce,
      dmAcctRecipient(network, contractId)
    );
    const record = buildDmBackupDeviceRecord({
      accountId: 'alice.testnet',
      network,
      contractId,
      device,
      kdf,
      acct: { nonce, publicKey: acct.publicKey, signature: acct.signature },
    });
    expect(verifyDmDeviceRecord(record, 'alice.testnet').ok).toBe(true);
    const tampered = {
      ...record,
      kdf: { ...kdf, m: 65536 },
    };
    expect(verifyDmDeviceRecord(tampered, 'alice.testnet').ok).toBe(false);
  });
});
