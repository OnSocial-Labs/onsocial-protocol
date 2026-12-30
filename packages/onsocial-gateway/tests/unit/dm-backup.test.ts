import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import express from 'express';
import request from 'supertest';
import {
  DM_BACKUP_DEVICE_ID,
  DM_V1_HISTORY_GRANT_DOMAIN,
  DM_V1_MAX_CIPHERTEXT_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  bytesToBase64,
  canonicalMessageBytes,
  dmDeviceAuthHeaders,
  generateDmDevice,
  generateDmPqDevice,
  sealDmMessage,
  sealHistoryGrant,
  signMlDsa65,
  type DmDeviceKeys,
} from '@onsocial/sdk';
import {
  DM_HISTORY_GRANT_LOOKUP_CAP,
  postHistoryGrants,
} from '../../src/services/dm/backup.js';
import {
  __setDmDeviceChainVerifierForTests,
  __setDmDeviceLookupLimitForTests,
  requireOnChainDmDevice,
} from '../../src/services/dm/device-chain.js';
import { dmV1Router } from '../../src/routes/dm-v1.js';
import { __resetDmMailboxForTests } from '../../src/services/dm/store.js';
import {
  purgeAckedDmMailbox,
  type DmDeviceContext,
} from '../../src/services/dm/service.js';

function createApp(accountId?: string) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => {
    if (accountId) {
      req.auth = {
        accountId,
        method: 'jwt',
        tier: 'free',
        iat: 0,
        exp: 0,
      };
    }
    req.log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
    next();
  });
  app.use('/developer', dmV1Router);
  return app;
}

function authed(
  accountId: string,
  device: DmDeviceKeys,
  method: string,
  path: string,
  body?: unknown
) {
  return dmDeviceAuthHeaders({
    accountId,
    device,
    method,
    path,
    body,
  });
}

describe('DM v1 backup blob and history grants', () => {
  const backupKeys = generateDmDevice();
  const backup = { ...backupKeys, id: DM_BACKUP_DEVICE_ID };

  beforeEach(() => {
    __resetDmMailboxForTests();
    __setDmDeviceLookupLimitForTests(30);
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      if (deviceId === DM_BACKUP_DEVICE_ID) {
        return {
          ok: true,
          role: 'backup' as const,
          ed25519: bytesToBase64(backup.ed25519PublicKey),
        };
      }
      return { ok: true };
    });
  });

  it('stores a passkey blob with seq+1 and deletes it', async () => {
    const alice = generateDmDevice();
    const path = '/developer/dm/v1/backup';
    const first = {
      credentialId: 'cred-1',
      seq: 1,
      nonce: bytesToBase64(new Uint8Array(24).fill(1)),
      ciphertext: bytesToBase64(new Uint8Array(48).fill(2)),
    };
    const saved = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, first))
      .send(first);
    expect(saved.status).toBe(200);
    expect(saved.body.blob.seq).toBe(1);
    expect(JSON.stringify(saved.body)).not.toContain('plaintext');

    const read = await request(createApp('alice.near')).get(path);
    expect(read.status).toBe(200);
    expect(read.body.blob.credentialId).toBe('cred-1');

    const replay = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, first))
      .send(first);
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('BACKUP_SEQ');

    const next = { ...first, seq: 2, credentialId: 'cred-2' };
    const rotated = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, next))
      .send(next);
    expect(rotated.status).toBe(200);
    expect(rotated.body.blob.seq).toBe(2);

    const removed = await request(createApp('alice.near'))
      .delete(path)
      .set(authed('alice.near', alice, 'DELETE', path));
    expect(removed.status).toBe(204);
    const after = await request(createApp('alice.near')).get(path);
    expect(after.body.blob).toBeNull();
  });

  it('lets device=backup fetch with sig_B and rejects a backup write', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [
        {
          accountId: 'bob.near',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      copyDevices: [
        {
          accountId: 'alice.near',
          deviceId: DM_BACKUP_DEVICE_ID,
          ed25519PublicKey: backup.ed25519PublicKey,
          mlKemPublicKey: backup.mlKemPublicKey,
        },
      ],
      plaintext: 'kept for backup',
    });
    const body = {
      id: envelope.id,
      recipientAccountId: envelope.recipientAccountId,
      ciphertext: envelope.ciphertext,
      nonce: envelope.nonce,
      signature: envelope.signature,
      signatureDomain: envelope.signatureDomain,
      wraps: envelope.wraps,
    };
    const postPath = '/developer/dm/v1/messages';
    const sent = await request(createApp('alice.near'))
      .post(postPath)
      .set(authed('alice.near', alice, 'POST', postPath, body))
      .send(body);
    expect(sent.status).toBe(201);

    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('alice.near'))
      .get(listPath)
      .set(authed('alice.near', backup, 'GET', listPath));
    expect(listed.status).toBe(200);
    expect(listed.body.messages).toHaveLength(1);
    expect(listed.body.messages[0].wrap.recipientDeviceId).toBe('backup');

    let lookups = 0;
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      lookups += 1;
      if (deviceId === DM_BACKUP_DEVICE_ID) {
        return {
          ok: true,
          role: 'backup' as const,
          ed25519: bytesToBase64(backup.ed25519PublicKey),
        };
      }
      return { ok: true };
    });
    const before = lookups;
    const writes: Array<
      () => Promise<{ status: number; body: { code?: string } }>
    > = [
      () =>
        request(createApp('alice.near'))
          .post(postPath)
          .set(authed('alice.near', backup, 'POST', postPath, body))
          .send(body),
      () => {
        const ack = {
          messageId: envelope.id,
          signature: 'aa',
          signatureDomain: 'onsocial-dm-v1:ack',
        };
        const path = '/developer/dm/v1/acks';
        return request(createApp('alice.near'))
          .post(path)
          .set(authed('alice.near', backup, 'POST', path, ack))
          .send(ack);
      },
      () => {
        const blob = {
          credentialId: 'cred',
          seq: 1,
          nonce: bytesToBase64(new Uint8Array(24)),
          ciphertext: bytesToBase64(new Uint8Array(16)),
        };
        const path = '/developer/dm/v1/backup';
        return request(createApp('alice.near'))
          .post(path)
          .set(authed('alice.near', backup, 'POST', path, blob))
          .send(blob);
      },
      () => {
        const path = '/developer/dm/v1/backup';
        return request(createApp('alice.near'))
          .delete(path)
          .set(authed('alice.near', backup, 'DELETE', path));
      },
      () => {
        const path = '/developer/dm/v1/history-grants';
        const payload = { grants: [] };
        return request(createApp('alice.near'))
          .post(path)
          .set(authed('alice.near', backup, 'POST', path, payload))
          .send(payload);
      },
      () => {
        const path = '/developer/dm/v1/history-grants/ack';
        const payload = { ids: ['0123456789abcdef'] };
        return request(createApp('alice.near'))
          .post(path)
          .set(authed('alice.near', backup, 'POST', path, payload))
          .send(payload);
      },
      () => {
        const path = '/developer/dm/v1/media';
        return request(createApp('alice.near'))
          .post(path)
          .set(authed('alice.near', backup, 'POST', path))
          .attach('file', Buffer.from('cipher'), 'photo.bin');
      },
    ];
    for (const write of writes) {
      const denied = await write();
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('BACKUP_FETCH_ONLY');
    }
    expect(lookups).toBe(before);
  });

  it('keeps backup wraps when other devices are past the 24h ack purge', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const send = async (id: string, withBackup: boolean) => {
      const envelope = sealDmMessage({
        id,
        sender: alice,
        senderAccountId: 'alice.near',
        recipientAccountId: 'bob.near',
        recipientDevices: [
          {
            accountId: 'bob.near',
            deviceId: bob.id,
            ed25519PublicKey: bob.ed25519PublicKey,
            mlKemPublicKey: bob.mlKemPublicKey,
          },
        ],
        ...(withBackup
          ? {
              copyDevices: [
                {
                  accountId: 'alice.near',
                  deviceId: DM_BACKUP_DEVICE_ID,
                  ed25519PublicKey: backup.ed25519PublicKey,
                  mlKemPublicKey: backup.mlKemPublicKey,
                },
              ],
            }
          : {}),
        plaintext: id,
      });
      const body = {
        id: envelope.id,
        recipientAccountId: envelope.recipientAccountId,
        ciphertext: envelope.ciphertext,
        nonce: envelope.nonce,
        signature: envelope.signature,
        signatureDomain: envelope.signatureDomain,
        wraps: envelope.wraps,
      };
      const path = '/developer/dm/v1/messages';
      const sent = await request(createApp('alice.near'))
        .post(path)
        .set(authed('alice.near', alice, 'POST', path, body))
        .send(body);
      expect(sent.status).toBe(201);
    };
    await send('aaaaaaaaaaaaaaaa', true);
    await send('bbbbbbbbbbbbbbbb', false);
    const { signEd25519, canonicalAckBytes } = await import('@onsocial/sdk');
    const readers = [
      { accountId: 'alice.near', device: alice },
      { accountId: 'bob.near', device: bob },
    ];
    for (const reader of readers) {
      for (const messageId of ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']) {
        const ack = {
          messageId,
          signature: bytesToBase64(
            signEd25519(
              canonicalAckBytes({
                messageId,
                accountId: reader.accountId,
                deviceId: reader.device.id,
              }),
              reader.device.ed25519SecretKey
            )
          ),
          signatureDomain: 'onsocial-dm-v1:ack',
        };
        const path = '/developer/dm/v1/acks';
        const acked = await request(createApp(reader.accountId))
          .post(path)
          .set(authed(reader.accountId, reader.device, 'POST', path, ack))
          .send(ack);
        expect(acked.status).toBe(201);
      }
    }
    const future = Date.now() + 25 * 60 * 60 * 1000;
    const removedBob = await purgeAckedDmMailbox(future, 'bob.near');
    const removedAlice = await purgeAckedDmMailbox(future, 'alice.near');
    expect(removedBob + removedAlice).toBeGreaterThan(0);
    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(listed.body.messages).toEqual([]);
    const backupList = await request(createApp('alice.near'))
      .get(listPath)
      .set(authed('alice.near', backup, 'GET', listPath));
    expect(
      backupList.body.messages.map((row: { id: string }) => row.id)
    ).toEqual(['aaaaaaaaaaaaaaaa']);
  });

  it('drops history grants when the sender unsends the message', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const target = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [
        {
          accountId: 'bob.near',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      plaintext: 'grant me',
    });
    const sendPath = '/developer/dm/v1/messages';
    const body = {
      id: envelope.id,
      recipientAccountId: envelope.recipientAccountId,
      ciphertext: envelope.ciphertext,
      nonce: envelope.nonce,
      signature: envelope.signature,
      signatureDomain: envelope.signatureDomain,
      wraps: envelope.wraps,
    };
    const sent = await request(createApp('alice.near'))
      .post(sendPath)
      .set(authed('alice.near', alice, 'POST', sendPath, body))
      .send(body);
    expect(sent.status).toBe(201);

    const now = Date.now();
    const grant = sealHistoryGrant({
      sender: alice,
      accountId: 'alice.near',
      target: {
        accountId: 'alice.near',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: envelope.id,
      messageKey: new Uint8Array(32).fill(3),
      exp: now + 60_000,
    });
    const grantPath = '/developer/dm/v1/history-grants';
    const posted = await request(createApp('alice.near'))
      .post(grantPath)
      .set(authed('alice.near', alice, 'POST', grantPath, { grants: [grant] }))
      .send({ grants: [grant] });
    expect(posted.status).toBe(201);

    const deletePath = `/developer/dm/v1/messages/${envelope.id}`;
    const removed = await request(createApp('alice.near'))
      .delete(deletePath)
      .set(authed('alice.near', alice, 'DELETE', deletePath));
    expect(removed.status).toBe(200);

    const listed = await request(createApp('alice.near'))
      .get(grantPath)
      .set(authed('alice.near', target, 'GET', grantPath));
    expect(listed.status).toBe(200);
    expect(listed.body.grants).toEqual([]);

    const again = await request(createApp('alice.near'))
      .post(grantPath)
      .set(authed('alice.near', alice, 'POST', grantPath, { grants: [grant] }))
      .send({ grants: [grant] });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('DELETED');
  });

  it('accepts a live history grant token and drops an expired one', async () => {
    const alice = generateDmDevice();
    const target = generateDmDevice();
    const now = Date.now();
    const token = 'ab'.repeat(32);
    const live = sealHistoryGrant({
      sender: alice,
      accountId: 'alice.near',
      target: {
        accountId: 'alice.near',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: '0123456789abcdef',
      messageKey: new Uint8Array(32).fill(3),
      token,
      exp: now + 60_000,
    });
    const path = '/developer/dm/v1/history-grants';
    const posted = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [live] }))
      .send({ grants: [live] });
    expect(posted.status).toBe(201);
    expect(posted.body.grants[0].signatureDomain).toBe(
      DM_V1_HISTORY_GRANT_DOMAIN
    );

    const expired = sealHistoryGrant({
      ...{
        sender: alice,
        accountId: 'alice.near',
        target: {
          accountId: 'alice.near',
          deviceId: target.id,
          ed25519PublicKey: target.ed25519PublicKey,
          mlKemPublicKey: target.mlKemPublicKey,
        },
        messageId: 'fedcba9876543210',
        messageKey: new Uint8Array(32).fill(5),
        token,
        exp: now - 1_000,
        id: 'fedcba9876543210',
      },
    });
    const rejected = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [expired] }))
      .send({ grants: [expired] });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe('GRANT_EXPIRED');

    const listPath = `/developer/dm/v1/history-grants?t=${token}`;
    const listed = await request(createApp('alice.near'))
      .get(listPath)
      .set(authed('alice.near', target, 'GET', listPath));
    expect(listed.status).toBe(200);
    expect(listed.body.grants).toHaveLength(1);
    expect(listed.body.grants[0].token).toBe(token);

    const otherPath = `/developer/dm/v1/history-grants?t=${'cd'.repeat(32)}`;
    const others = await request(createApp('alice.near'))
      .get(otherPath)
      .set(authed('alice.near', target, 'GET', otherPath));
    expect(others.body.grants).toEqual([]);
  });

  it('rejects an oversized history-grant ciphertext and a short message nonce', async () => {
    const alice = generateDmDevice();
    const target = generateDmDevice();
    const now = Date.now();
    const token = 'ab'.repeat(32);
    const live = sealHistoryGrant({
      sender: alice,
      accountId: 'alice.near',
      target: {
        accountId: 'alice.near',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: '0123456789abcdef',
      messageKey: new Uint8Array(32).fill(3),
      token,
      exp: now + 60_000,
    });
    const path = '/developer/dm/v1/history-grants';
    const huge = {
      ...live,
      id: 'ciphertexttoolarge',
      ciphertext: bytesToBase64(new Uint8Array(DM_V1_MAX_CIPHERTEXT_BYTES + 1)),
    };
    const oversized = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [huge] }))
      .send({ grants: [huge] });
    expect(oversized.status).toBe(413);
    expect(oversized.body.code).toBe('CIPHERTEXT_TOO_LARGE');

    const shortNonce = {
      ...live,
      id: 'shortnoncegrant01',
      messageNonce: bytesToBase64(new Uint8Array(8)),
    };
    const nonce = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [shortNonce] }))
      .send({ grants: [shortNonce] });
    expect(nonce.status).toBe(400);
    expect(nonce.body.code).toBe('MALFORMED');
  });

  it('accepts a 3309-byte message signature and verifies the sender algorithm', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const pq = ml_dsa65.keygen();
    const sealed = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [
        {
          accountId: 'bob.near',
          deviceId: bob.id,
          ed25519PublicKey: bob.ed25519PublicKey,
          mlKemPublicKey: bob.mlKemPublicKey,
        },
      ],
      plaintext: 'granted',
    });
    const pqSignature = bytesToBase64(
      ml_dsa65.sign(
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
    const token = 'ab'.repeat(32);
    const target = generateDmDevice();
    const live = sealHistoryGrant({
      sender: alice,
      accountId: 'alice.near',
      target: {
        accountId: 'alice.near',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: sealed.id,
      messageKey: new Uint8Array(32).fill(4),
      token,
      exp: now + 60_000,
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: sealed.recipientAccountId,
      messageSenderAccountId: sealed.senderAccountId,
      messageSenderDeviceId: sealed.senderDeviceId,
      messageSignature: pqSignature,
      messageWrapHashes: sealed.wrapHashes,
    });
    __setDmDeviceChainVerifierForTests(async () => ({
      ok: true,
      ed25519: bytesToBase64(alice.ed25519PublicKey),
      mldsa: bytesToBase64(pq.publicKey),
    }));
    const path = '/developer/dm/v1/history-grants';
    const posted = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [live] }))
      .send({ grants: [live] });
    expect(posted.status).toBe(201);
    expect(posted.body.grants[0].messageSignature).toBe(pqSignature);

    const downgraded = sealHistoryGrant({
      sender: alice,
      accountId: 'alice.near',
      target: {
        accountId: 'alice.near',
        deviceId: target.id,
        ed25519PublicKey: target.ed25519PublicKey,
        mlKemPublicKey: target.mlKemPublicKey,
      },
      messageId: 'fedcba9876543210',
      messageKey: new Uint8Array(32).fill(5),
      token,
      exp: now + 60_000,
      id: 'fedcba9876543210',
      ciphertext: sealed.ciphertext,
      messageNonce: sealed.nonce,
      recipientAccountId: sealed.recipientAccountId,
      messageSenderAccountId: sealed.senderAccountId,
      messageSenderDeviceId: sealed.senderDeviceId,
      messageSignature: sealed.signature,
      messageWrapHashes: sealed.wrapHashes,
    });
    const rejected = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, { grants: [downgraded] }))
      .send({ grants: [downgraded] });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe('BAD_SIGNATURE');
  });

  it('accepts a 100-grant batch of ML-DSA-65 message signatures', async () => {
    const poster = generateDmDevice();
    const author = generateDmPqDevice();
    const target = generateDmDevice();
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      if (deviceId === author.id) {
        return {
          ok: true,
          ed25519: bytesToBase64(author.ed25519PublicKey),
          mldsa: bytesToBase64(author.mldsaPublicKey!),
        };
      }
      if (deviceId === poster.id) {
        return {
          ok: true,
          ed25519: bytesToBase64(poster.ed25519PublicKey),
        };
      }
      return { ok: true };
    });
    const now = Date.now();
    const grants = Array.from({ length: 100 }, (_, index) => {
      const messageId = `pqbatch${index.toString(16).padStart(4, '0')}`;
      const ciphertext = bytesToBase64(new Uint8Array(32).fill(index + 1));
      const messageNonce = bytesToBase64(new Uint8Array(24).fill(2));
      const wrap = 'ab'.repeat(32);
      const signature = bytesToBase64(
        signMlDsa65(
          canonicalMessageBytes({
            id: messageId,
            senderAccountId: 'alice.near',
            senderDeviceId: author.id,
            recipientAccountId: 'bob.near',
            nonce: messageNonce,
            ciphertext,
            wrapCommitments: [wrap],
            alg: 'ml-dsa-65',
          }),
          author.mldsaSecretKey!
        )
      );
      return sealHistoryGrant({
        sender: poster,
        accountId: 'alice.near',
        target: {
          accountId: 'alice.near',
          deviceId: target.id,
          ed25519PublicKey: target.ed25519PublicKey,
          mlKemPublicKey: target.mlKemPublicKey,
        },
        messageId,
        messageKey: new Uint8Array(32).fill(4),
        exp: now + 60_000,
        ciphertext,
        messageNonce,
        recipientAccountId: 'bob.near',
        messageSenderAccountId: 'alice.near',
        messageSenderDeviceId: author.id,
        messageSignature: signature,
        messageWrapHashes: [wrap],
        totalGrants: 100,
      });
    });
    const path = '/developer/dm/v1/history-grants';
    const posted = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', poster, 'POST', path, { grants }))
      .send({ grants });
    expect(posted.status).toBe(201);
    expect(posted.body.grants).toHaveLength(100);
    expect(
      Buffer.from(posted.body.grants[0].messageSignature, 'base64').length
    ).toBe(ML_DSA_65_SIGNATURE_BYTES);
  });

  it('bills grant sender lookups to the poster, not the named account', async () => {
    __setDmDeviceLookupLimitForTests(1);
    const seen: string[] = [];
    __setDmDeviceChainVerifierForTests(async ({ accountId, deviceId }) => {
      seen.push(`${accountId}\n${deviceId}`);
      return { ok: false, reason: 'missing' };
    });
    const alice = generateDmDevice();
    const target = generateDmDevice();
    const victimDevice = hexDevice(1);
    await postHistoryGrants(
      deviceContext(alice, 'alice.near'),
      {
        grants: [
          signedGrant({
            sender: alice,
            target,
            messageId: 'senderlookup0001',
            messageSenderAccountId: 'victim.testnet',
            messageSenderDeviceId: victimDevice,
            recipientAccountId: 'alice.near',
          }),
        ],
      },
      Date.now(),
      { clientIp: '203.0.113.9' }
    );
    expect(seen).toEqual([`victim.testnet\n${victimDevice}`]);
    await expect(
      requireOnChainDmDevice('victim.testnet', hexDevice(2), '198.51.100.7')
    ).rejects.toMatchObject({
      status: 401,
      code: 'DEVICE_NOT_REGISTERED',
    });
    await expect(
      postHistoryGrants(
        deviceContext(alice, 'alice.near'),
        {
          grants: [
            signedGrant({
              sender: alice,
              target,
              messageId: 'senderlookup0002',
              messageSenderAccountId: 'victim.testnet',
              messageSenderDeviceId: hexDevice(3),
              recipientAccountId: 'alice.near',
            }),
          ],
        },
        Date.now(),
        { clientIp: '203.0.113.9' }
      )
    ).rejects.toMatchObject({ status: 429, code: 'DEVICE_LOOKUP_LIMIT' });
  });

  it('rejects a message sender that is neither the poster nor the peer', async () => {
    const calls: string[] = [];
    __setDmDeviceChainVerifierForTests(async ({ accountId }) => {
      calls.push(accountId);
      return { ok: false, reason: 'missing' };
    });
    const alice = generateDmDevice();
    const target = generateDmDevice();
    await expect(
      postHistoryGrants(deviceContext(alice, 'alice.near'), {
        grants: [
          signedGrant({
            sender: alice,
            target,
            messageId: 'thirdpartysender',
            messageSenderAccountId: 'victim.testnet',
            messageSenderDeviceId: hexDevice(4),
            recipientAccountId: 'carol.testnet',
          }),
        ],
      })
    ).rejects.toMatchObject({ status: 400, code: 'MALFORMED' });
    expect(calls).toEqual([]);
  });

  it('looks up one repeated sender device once per grant batch', async () => {
    const seen: string[] = [];
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      seen.push(deviceId);
      return { ok: false, reason: 'missing' };
    });
    const alice = generateDmDevice();
    const target = generateDmDevice();
    const senderDevice = hexDevice(5);
    const grants = Array.from({ length: 5 }, (_, index) =>
      signedGrant({
        sender: alice,
        target,
        messageId: `repeatgrant${index}aaaa`,
        messageSenderAccountId: 'bob.near',
        messageSenderDeviceId: senderDevice,
        recipientAccountId: 'alice.near',
      })
    );
    const stored = await postHistoryGrants(
      deviceContext(alice, 'alice.near'),
      { grants },
      Date.now(),
      { clientIp: '203.0.113.10' }
    );
    expect(stored).toHaveLength(5);
    expect(seen).toEqual([senderDevice]);
  });

  it('rejects a grant batch that would start too many uncached lookups', async () => {
    const seen: string[] = [];
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      seen.push(deviceId);
      return { ok: false, reason: 'missing' };
    });
    const alice = generateDmDevice();
    const target = generateDmDevice();
    const grants = Array.from(
      { length: DM_HISTORY_GRANT_LOOKUP_CAP + 1 },
      (_, index) =>
        signedGrant({
          sender: alice,
          target,
          messageId: `capgrant${index.toString(16).padStart(4, '0')}`,
          messageSenderAccountId: 'alice.near',
          messageSenderDeviceId: hexDevice(index + 10),
          recipientAccountId: 'bob.near',
        })
    );
    await expect(
      postHistoryGrants(
        deviceContext(alice, 'alice.near'),
        { grants },
        Date.now(),
        { clientIp: '203.0.113.11' }
      )
    ).rejects.toMatchObject({ status: 429, code: 'DEVICE_LOOKUP_LIMIT' });
    expect(seen).toEqual([]);
  });
});

function deviceContext(
  device: DmDeviceKeys,
  accountId: string
): DmDeviceContext {
  return {
    accountId,
    deviceId: device.id,
    publicKey: device.ed25519PublicKey,
    mldsaPublicKey: null,
  };
}

function hexDevice(n: number): string {
  return `${n.toString(16).padStart(4, '0')}${'ab'.repeat(30)}`.slice(0, 64);
}

function signedGrant(input: {
  sender: DmDeviceKeys;
  target: DmDeviceKeys;
  messageId: string;
  messageSenderAccountId: string;
  messageSenderDeviceId: string;
  recipientAccountId: string;
}) {
  return sealHistoryGrant({
    sender: input.sender,
    accountId: 'alice.near',
    target: {
      accountId: 'alice.near',
      deviceId: input.target.id,
      ed25519PublicKey: input.target.ed25519PublicKey,
      mlKemPublicKey: input.target.mlKemPublicKey,
    },
    messageId: input.messageId,
    messageKey: new Uint8Array(32).fill(7),
    exp: Date.now() + 60_000,
    ciphertext: bytesToBase64(new Uint8Array(32).fill(1)),
    messageNonce: bytesToBase64(new Uint8Array(24).fill(2)),
    recipientAccountId: input.recipientAccountId,
    messageSenderAccountId: input.messageSenderAccountId,
    messageSenderDeviceId: input.messageSenderDeviceId,
    messageSignature: bytesToBase64(new Uint8Array(64).fill(3)),
    messageWrapHashes: ['cd'.repeat(32)],
  });
}

describe('DM v1 backup migration', () => {
  const sql = readFileSync(
    new URL('../../migrations/024_dm_v1_backup.sql', import.meta.url),
    'utf8'
  );
  const runner = readFileSync(
    new URL('../../src/scripts/apply-migrations.ts', import.meta.url),
    'utf8'
  );

  it('creates the blob and history grant tables off chain', () => {
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_backup_blobs');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_history_grants');
    expect(sql).toContain("signature_domain = 'onsocial-dm-v1:history-grant'");
    expect(sql).toContain('Never published on chain');
    expect(sql).not.toMatch(/\bplaintext\s+TEXT\b/i);
    expect(runner).toContain("'dm_v1.dm_backup_blobs'");
    expect(runner).toContain("'dm_v1.dm_history_grants'");
  });
});
