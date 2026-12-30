import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import express from 'express';
import request from 'supertest';
import {
  DM_V1_ACK_DOMAIN,
  ML_DSA_65_SIGNATURE_BYTES,
  bytesToBase64,
  canonicalMessageBytes,
  dmDeviceAuthHeaders,
  generateDmDevice,
  openDmText,
  sealDmMessage,
  type DmDeviceKeys,
} from '@onsocial/sdk';
import { dmRouter } from '../../src/routes/dm.js';
import { dmV1Router } from '../../src/routes/dm-v1.js';
import { __setDmDeviceChainVerifierForTests } from '../../src/services/dm/device-chain.js';
import {
  DM_DELETE_LIST_MAX,
  dmStore,
  __resetDmDeletePurgeForTests,
  __resetDmMailboxForTests,
} from '../../src/services/dm/store.js';
import {
  __resetDmWaitHubForTests,
  __setDmWaitLimitsForTests,
} from '../../src/services/dm/wait-hub.js';
import {
  emitDmNotification,
  scheduleDmNotification,
} from '../../src/services/notifications/dm-alert.js';

vi.mock('../../src/services/notifications/dm-alert.js', () => {
  const emitDmNotification = vi.fn(async () => undefined);
  return {
    emitDmNotification,
    scheduleDmNotification: vi.fn((input: unknown) => {
      void Promise.resolve(emitDmNotification(input)).catch(() => undefined);
    }),
  };
});

function peer(accountId: string, device: DmDeviceKeys) {
  return {
    accountId,
    deviceId: device.id,
    ed25519PublicKey: device.ed25519PublicKey,
    mlKemPublicKey: device.mlKemPublicKey,
  };
}

function createApp(accountId?: string) {
  const app = express();
  app.use(express.json());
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
  app.use('/developer', dmRouter);
  return app;
}

function bodyOf(envelope: ReturnType<typeof sealDmMessage>) {
  return {
    id: envelope.id,
    recipientAccountId: envelope.recipientAccountId,
    ciphertext: envelope.ciphertext,
    nonce: envelope.nonce,
    signature: envelope.signature,
    signatureDomain: envelope.signatureDomain,
    wraps: envelope.wraps,
  };
}

function authed(
  accountId: string,
  device: DmDeviceKeys,
  method: string,
  path: string,
  body?: unknown,
  nowMs?: number
) {
  return dmDeviceAuthHeaders({
    accountId,
    device,
    method,
    path,
    body,
    nowMs,
  });
}

beforeEach(() => {
  vi.mocked(emitDmNotification).mockReset();
  vi.mocked(emitDmNotification).mockResolvedValue(undefined);
  vi.mocked(scheduleDmNotification).mockReset();
  vi.mocked(scheduleDmNotification).mockImplementation((input) => {
    void Promise.resolve(emitDmNotification(input)).catch(() => undefined);
  });
});

describe('DM v1 mailbox', () => {
  beforeEach(() => {
    __resetDmMailboxForTests();
    __resetDmWaitHubForTests();
    __resetDmDeletePurgeForTests();
    __setDmDeviceChainVerifierForTests(async () => ({ ok: true }));
  });

  it('stores ciphertext, returns one wrap, and still opens', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'mailbox hello',
    });
    const body = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    const sent = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    expect(sent.status).toBe(201);
    expect(sent.body.message.conversationId).toBe('alice.near::bob.near');
    expect(JSON.stringify(sent.body)).not.toContain('mailbox hello');
    expect(emitDmNotification).toHaveBeenCalledTimes(1);
    expect(emitDmNotification).toHaveBeenCalledWith({
      messageId: envelope.id,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      conversationId: 'alice.near::bob.near',
      createdAt: sent.body.message.createdAt,
    });
    expect(
      JSON.stringify(vi.mocked(emitDmNotification).mock.calls)
    ).not.toContain('mailbox hello');

    const replay = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.message.id).toBe(envelope.id);
    expect(emitDmNotification).toHaveBeenCalledTimes(1);

    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(listed.status).toBe(200);
    expect(listed.body.messages).toHaveLength(1);
    const message = listed.body.messages[0];
    expect(message.wrap.recipientDeviceId).toBe(bob.id);
    expect(message.wrapHashes.length).toBe(2);
    expect(message.ciphertext).toBe(envelope.ciphertext);
    expect(
      openDmText({
        envelope: {
          id: message.id,
          senderAccountId: message.senderAccountId,
          senderDeviceId: message.senderDeviceId,
          recipientAccountId: message.recipientAccountId,
          ciphertext: message.ciphertext,
          nonce: message.nonce,
          signature: message.signature,
          signatureDomain: message.signatureDomain,
          wraps: [message.wrap],
          wrapHashes: message.wrapHashes,
        },
        reader: bob,
        senderEd25519PublicKey: alice.ed25519PublicKey,
      })
    ).toBe('mailbox hello');

    const onePath = `/developer/dm/v1/messages/${envelope.id}`;
    const one = await request(createApp('alice.near'))
      .get(onePath)
      .set(authed('alice.near', alice, 'GET', onePath));
    expect(one.status).toBe(200);
    expect(one.body.message.wrap.recipientDeviceId).toBe(alice.id);

    const { signEd25519, canonicalAckBytes, bytesToBase64 } = await import(
      '@onsocial/sdk'
    );
    const ack = {
      messageId: envelope.id,
      signature: bytesToBase64(
        signEd25519(
          canonicalAckBytes({
            messageId: envelope.id,
            accountId: 'bob.near',
            deviceId: bob.id,
          }),
          bob.ed25519SecretKey
        )
      ),
      signatureDomain: DM_V1_ACK_DOMAIN,
    };
    const ackPath = '/developer/dm/v1/acks';
    const acked = await request(createApp('bob.near'))
      .post(ackPath)
      .set(authed('bob.near', bob, 'POST', ackPath, ack))
      .send(ack);
    expect(acked.status).toBe(201);
    expect(acked.body.ack.signatureDomain).toBe(DM_V1_ACK_DOMAIN);
    const again = await request(createApp('bob.near'))
      .post(ackPath)
      .set(authed('bob.near', bob, 'POST', ackPath, ack))
      .send(ack);
    expect(again.status).toBe(200);

    const after = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(after.body.messages[0].acks).toHaveLength(1);
  });

  it('hides the message from a device without a wrap and from another account', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const carol = generateDmDevice();
    const envelope = sealDmMessage({
      id: 'abcdef0123456789',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'private',
    });
    const body = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);

    const listPath = '/developer/dm/v1/messages';
    const carolList = await request(createApp('carol.near'))
      .get(listPath)
      .set(authed('carol.near', carol, 'GET', listPath));
    expect(carolList.status).toBe(200);
    expect(carolList.body.messages).toEqual([]);

    const bobOther = generateDmDevice();
    const otherList = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bobOther, 'GET', listPath));
    expect(otherList.body.messages).toEqual([]);

    const missing = await request(createApp('bob.near'))
      .get(`/developer/dm/v1/messages/${envelope.id}`)
      .set(
        authed(
          'bob.near',
          bobOther,
          'GET',
          `/developer/dm/v1/messages/${envelope.id}`
        )
      );
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('NOT_FOUND');
  });

  it('rejects missing device auth, a stale timestamp, plaintext, a bad domain, and a bad wrap', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: 'fedcba9876543210',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'no',
    });
    const path = '/developer/dm/v1/messages';
    const app = createApp('alice.near');

    const missing = await request(app).post(path).send(bodyOf(envelope));
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe('DEVICE_AUTH_REQUIRED');

    const unauthenticated = await request(createApp())
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, bodyOf(envelope)))
      .send(bodyOf(envelope));
    expect(unauthenticated.status).toBe(401);

    const staleBody = bodyOf(envelope);
    const stale = await request(app)
      .post(path)
      .set(
        authed(
          'alice.near',
          alice,
          'POST',
          path,
          staleBody,
          Date.now() - 10 * 60 * 1000
        )
      )
      .send(staleBody);
    expect(stale.status).toBe(401);
    expect(stale.body.code).toBe('DEVICE_AUTH_INVALID');

    const plain = { ...bodyOf(envelope), plaintext: 'visible' };
    const plainRes = await request(app)
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, plain))
      .send(plain);
    expect(plainRes.status).toBe(400);
    expect(plainRes.body.code).toBe('PLAINTEXT_REJECTED');

    const wrongDomain = {
      ...bodyOf(envelope),
      signatureDomain: 'onsocial-dm-v1:other',
    };
    const domainRes = await request(app)
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, wrongDomain))
      .send(wrongDomain);
    expect(domainRes.status).toBe(400);
    expect(domainRes.body.code).toBe('DOMAIN_MISMATCH');

    const badWrap = {
      ...bodyOf(envelope),
      wraps: envelope.wraps.map((wrap, index) =>
        index === 0 ? { ...wrap, kemCiphertext: 'AAAA' } : wrap
      ),
    };
    const wrapRes = await request(app)
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, badWrap))
      .send(badWrap);
    expect(wrapRes.status).toBe(400);
    expect(wrapRes.body.code).toBe('INVALID_WRAP');

    const tampered = { ...bodyOf(envelope), signature: envelope.nonce };
    const tamperRes = await request(app)
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, tampered))
      .send(tampered);
    expect(tamperRes.status).toBe(400);
    expect(tamperRes.body.code).toBe('BAD_SIGNATURE');

    const self = sealDmMessage({
      id: '0011223344556677',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'x',
    });
    const selfBody = { ...bodyOf(self), recipientAccountId: 'alice.near' };
    const selfRes = await request(app)
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, selfBody))
      .send(selfBody);
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.code).toBe('SELF_MESSAGE');
  });

  it('leaves the v2 mailbox routes at 410', async () => {
    const app = createApp('alice.near');
    for (const path of [
      '/developer/dm/threads',
      '/developer/dm/send',
      '/developer/dm/read',
    ]) {
      const res = await request(app).post(path).send({});
      expect(res.status, path).toBe(410);
      expect(res.body.code).toBe('GONE');
    }
    const v1 = await request(app).get('/developer/dm/v1/messages');
    expect(v1.status).toBe(401);
    expect(v1.body.code).not.toBe('GONE');
  });

  it('returns a mailbox wait as soon as a newer message is there', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'wait hello',
    });
    const body = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    const sent = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    expect(sent.status).toBe(201);

    const waitPath = '/developer/dm/v1/messages/wait';
    const waiting = await request(createApp('bob.near'))
      .get(waitPath)
      .set(authed('bob.near', bob, 'GET', waitPath));
    expect(waiting.status).toBe(200);
    expect(waiting.body).toEqual({
      changed: true,
      latestId: envelope.id,
    });

    const samePath = `/developer/dm/v1/messages/wait?after=${envelope.id}`;
    const { waitForDmMailbox } = await import(
      '../../src/services/dm/service.js'
    );
    const same = await waitForDmMailbox(
      {
        accountId: 'bob.near',
        deviceId: bob.id,
        publicKey: bob.ed25519PublicKey,
        mldsaPublicKey: null,
      },
      { after: envelope.id },
      { timeoutMs: 20, tickMs: 10 }
    );
    expect(same).toEqual({ changed: false, latestId: envelope.id });
    expect(samePath).toContain(envelope.id);
  });

  it('lets the sender delete a message for both mailboxes', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: 'dddddddddddddddd',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'delete me',
    });
    const body = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    const sent = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    expect(sent.status).toBe(201);

    const deletePath = `/developer/dm/v1/messages/${envelope.id}`;
    const denied = await request(createApp('bob.near'))
      .delete(deletePath)
      .set(authed('bob.near', bob, 'DELETE', deletePath));
    expect(denied.status).toBe(403);

    const removed = await request(createApp('alice.near'))
      .delete(deletePath)
      .set(authed('alice.near', alice, 'DELETE', deletePath));
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ deleted: true });

    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(listed.body.messages).toHaveLength(0);
    expect(listed.body.deletedIds).toContain(envelope.id);
    expect(listed.body.deletedNextCursor).toBeNull();

    const replay = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('DELETED');
    const again = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(again.body.messages).toHaveLength(0);
    expect(scheduleDmNotification).toHaveBeenCalledTimes(1);
  });

  it('pages every unsend id and keeps each response bounded', async () => {
    const store = dmStore();
    for (let i = 0; i < 2001; i += 1) {
      const id = `del${String(i).padStart(13, '0')}`;
      await store.insertMessage(
        {
          id,
          conversationId: 'alice.near:bob.near',
          senderAccountId: 'alice.near',
          recipientAccountId: 'bob.near',
          senderDeviceId: 'a'.repeat(64),
          createdAt: new Date(1_700_000_000_000 + i).toISOString(),
          ciphertext: 'YQ==',
          nonce: 'YQ==',
          signature: 'YQ==',
          signatureDomain: 'onsocial-dm-v1:message',
          wrapHashes: ['h'],
        },
        [
          {
            messageId: id,
            recipientAccountId: 'bob.near',
            recipientDeviceId: 'b'.repeat(64),
            kemCiphertext: 'YQ==',
            wrappedKey: 'YQ==',
            wrapNonce: 'YQ==',
          },
        ]
      );
      await store.deleteMessage({
        messageId: id,
        accountId: 'alice.near',
        deletedAt: new Date(1_700_000_100_000 + i).toISOString(),
      });
    }
    const seen = new Set<string>();
    let before: { deletedAt: string; messageId: string } | undefined;
    let pages = 0;
    do {
      const page = await store.listDeletedIds('bob.near', before);
      expect(page.ids.length).toBeLessThanOrEqual(DM_DELETE_LIST_MAX);
      expect(page.ids.length).toBeGreaterThan(0);
      for (const id of page.ids) seen.add(id);
      before = page.next ?? undefined;
      pages += 1;
    } while (before);
    expect(pages).toBe(Math.ceil(2001 / DM_DELETE_LIST_MAX));
    expect(seen.size).toBe(2001);
    expect(await store.hasDeletedMessage('del0000000000000')).toBe(true);
    await expect(
      store.insertMessage(
        {
          id: 'del0000000000000',
          conversationId: 'alice.near:bob.near',
          senderAccountId: 'alice.near',
          recipientAccountId: 'bob.near',
          senderDeviceId: 'a'.repeat(64),
          createdAt: new Date(1_700_000_000_000).toISOString(),
          ciphertext: 'YQ==',
          nonce: 'YQ==',
          signature: 'YQ==',
          signatureDomain: 'onsocial-dm-v1:message',
          wrapHashes: ['h'],
        },
        [
          {
            messageId: 'del0000000000000',
            recipientAccountId: 'bob.near',
            recipientDeviceId: 'b'.repeat(64),
            kemCiphertext: 'YQ==',
            wrappedKey: 'YQ==',
            wrapNonce: 'YQ==',
          },
        ]
      )
    ).rejects.toMatchObject({ status: 409, code: 'DELETED' });
  });

  it('refuses a second wait on the same device', async () => {
    __setDmWaitLimitsForTests({ maxPerDevice: 1, tickMs: 20 });
    const { waitForDmMailbox } = await import(
      '../../src/services/dm/service.js'
    );
    const device = {
      accountId: 'bob.near',
      deviceId: 'b'.repeat(64),
      publicKey: new Uint8Array(32),
      mldsaPublicKey: null,
    };
    const first = waitForDmMailbox(device, {}, { timeoutMs: 80, tickMs: 20 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await expect(
      waitForDmMailbox(device, {}, { timeoutMs: 80, tickMs: 20 })
    ).rejects.toMatchObject({ status: 429, code: 'WAIT_BUSY' });
    await expect(first).resolves.toMatchObject({ changed: false });
  });

  it('pages with a cursor', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const path = '/developer/dm/v1/messages';
    for (const id of ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb']) {
      const envelope = sealDmMessage({
        id,
        sender: alice,
        senderAccountId: 'alice.near',
        recipientAccountId: 'bob.near',
        recipientDevices: [peer('bob.near', bob)],
        plaintext: id,
      });
      const body = bodyOf(envelope);
      const res = await request(createApp('alice.near'))
        .post(path)
        .set(authed('alice.near', alice, 'POST', path, body))
        .send(body);
      expect(res.status).toBe(201);
    }
    const firstPath = '/developer/dm/v1/messages?limit=1';
    const first = await request(createApp('bob.near'))
      .get(firstPath)
      .set(authed('bob.near', bob, 'GET', firstPath));
    expect(first.body.messages).toHaveLength(1);
    expect(first.body.nextCursor).toBeTypeOf('string');
    const secondPath = `/developer/dm/v1/messages?limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`;
    const second = await request(createApp('bob.near'))
      .get(secondPath)
      .set(authed('bob.near', bob, 'GET', secondPath));
    expect(second.status).toBe(200);
    expect(second.body.messages).toHaveLength(1);
    expect(second.body.messages[0].id).not.toBe(first.body.messages[0].id);
  });

  async function sendSealed(plaintext: string) {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const envelope = sealDmMessage({
      id: 'fedcba9876543210',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext,
    });
    const body = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    const sent = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, body))
      .send(body);
    return { bob, envelope, sent };
  }

  it('returns the send result while a slow alert is still running', async () => {
    vi.mocked(emitDmNotification).mockImplementation(
      () => new Promise(() => undefined)
    );
    const started = Date.now();
    const { sent, bob, envelope } = await sendSealed('slow alert');
    expect(sent.status).toBe(201);
    expect(sent.body.message.id).toBe(envelope.id);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(emitDmNotification).toHaveBeenCalledTimes(1);

    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(listed.status).toBe(200);
    expect(listed.body.messages).toHaveLength(1);
    expect(listed.body.messages[0].id).toBe(envelope.id);
  });

  it('returns the send result when the alert fails', async () => {
    vi.mocked(emitDmNotification).mockRejectedValue(
      new Error('alert unavailable')
    );
    const { sent, bob, envelope } = await sendSealed('failed alert');
    expect(sent.status).toBe(201);
    expect(sent.body.message.id).toBe(envelope.id);
    expect(emitDmNotification).toHaveBeenCalledTimes(1);

    const listPath = '/developer/dm/v1/messages?limit=10';
    const listed = await request(createApp('bob.near'))
      .get(listPath)
      .set(authed('bob.near', bob, 'GET', listPath));
    expect(listed.status).toBe(200);
    expect(listed.body.messages).toHaveLength(1);
    expect(listed.body.messages[0].id).toBe(envelope.id);
  });
});

describe('DM v1 on-chain device registration', () => {
  beforeEach(() => {
    __resetDmMailboxForTests();
  });

  it('accepts a registered device and rejects an unregistered or forged one', async () => {
    const alice = generateDmDevice();
    const path = '/developer/dm/v1/messages?limit=1';
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) =>
      deviceId === alice.id
        ? { ok: true }
        : { ok: false, reason: 'dm_device is not registered' }
    );
    const allowed = await request(createApp('alice.near'))
      .get(path)
      .set(authed('alice.near', alice, 'GET', path));
    expect(allowed.status).toBe(200);

    const forged = generateDmDevice();
    const denied = await request(createApp('alice.near'))
      .get(path)
      .set(authed('alice.near', forged, 'GET', path));
    expect(denied.status).toBe(401);
    expect(denied.body.code).toBe('DEVICE_NOT_REGISTERED');

    __setDmDeviceChainVerifierForTests(async () => ({
      ok: false,
      reason: 'Device account key is FunctionCall-only.',
    }));
    const functionCall = await request(createApp('alice.near'))
      .get(path)
      .set(authed('alice.near', alice, 'GET', path));
    expect(functionCall.status).toBe(401);
    expect(functionCall.body.code).toBe('DEVICE_NOT_REGISTERED');
  });
});

describe('DM v1 ML-DSA-65 message verify', () => {
  beforeEach(() => {
    __resetDmMailboxForTests();
  });

  it('verifies ML-DSA-65 from the device record and rejects an Ed25519 downgrade', async () => {
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const pq = ml_dsa65.keygen();
    const envelope = sealDmMessage({
      id: '0123456789abcdef',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'pq hello',
    });
    const signature = bytesToBase64(
      ml_dsa65.sign(
        canonicalMessageBytes({
          id: envelope.id,
          senderAccountId: envelope.senderAccountId,
          senderDeviceId: envelope.senderDeviceId,
          recipientAccountId: envelope.recipientAccountId,
          nonce: envelope.nonce,
          ciphertext: envelope.ciphertext,
          wrapCommitments: envelope.wrapHashes,
          alg: 'ml-dsa-65',
        }),
        pq.secretKey
      )
    );
    expect(Buffer.from(signature, 'base64').length).toBe(
      ML_DSA_65_SIGNATURE_BYTES
    );
    const pqBody = { ...bodyOf(envelope), signature };
    const legacyBody = bodyOf(envelope);
    const path = '/developer/dm/v1/messages';
    __setDmDeviceChainVerifierForTests(async () => ({
      ok: true,
      ed25519: bytesToBase64(alice.ed25519PublicKey),
      mldsa: bytesToBase64(pq.publicKey),
    }));
    const sent = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, pqBody))
      .send(pqBody);
    expect(sent.status).toBe(201);
    const downgrade = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, legacyBody))
      .send(legacyBody);
    expect(downgrade.status).toBe(400);
    expect(downgrade.body.code).toBe('BAD_SIGNATURE');

    const legacyEnvelope = sealDmMessage({
      id: 'abcdef0123456789',
      sender: alice,
      senderAccountId: 'alice.near',
      recipientAccountId: 'bob.near',
      recipientDevices: [peer('bob.near', bob)],
      plaintext: 'legacy hello',
    });
    const freshLegacy = bodyOf(legacyEnvelope);
    __setDmDeviceChainVerifierForTests(async () => ({ ok: true }));
    const legacy = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, freshLegacy))
      .send(freshLegacy);
    expect(legacy.status).toBe(201);
    const wrongAlg = await request(createApp('alice.near'))
      .post(path)
      .set(authed('alice.near', alice, 'POST', path, pqBody))
      .send(pqBody);
    expect(wrongAlg.status).toBe(400);
    expect(wrongAlg.body.code).toBe('BAD_SIGNATURE');
  });
});

describe('DM v1 migration', () => {
  const sql = readFileSync(
    new URL('../../migrations/023_dm_v1.sql', import.meta.url),
    'utf8'
  );
  const runner = readFileSync(
    new URL('../../src/scripts/apply-migrations.ts', import.meta.url),
    'utf8'
  );

  it('creates the v1 tables, indexes, and domain constraints', () => {
    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS dm_v1');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_messages');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_media');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_wraps');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS dm_v1.dm_device_acks');
    expect(sql).toContain("signature_domain = 'onsocial-dm-v1:message'");
    expect(sql).toContain("signature_domain = 'onsocial-dm-v1:ack'");
    expect(sql).toContain('idx_dm_v1_messages_recipient_created');
    expect(sql).toContain('idx_dm_v1_wraps_device');
    expect(sql).toContain('idx_dm_v1_acks_device');
    expect(sql).toContain(
      'REFERENCES dm_v1.dm_messages (id) ON DELETE CASCADE'
    );
    expect(sql).not.toMatch(/\bplaintext\s+TEXT\b/i);
    expect(runner).toContain("'dm_v1.dm_messages'");
    expect(runner).toContain("'dm_v1.dm_wraps'");
    expect(runner).toContain("'dm_v1.dm_device_acks'");
    expect(runner).toContain("'dm_v1.dm_media'");
    expect(runner).toContain('tableName.includes');
  });

  it('records unsend tombstones', () => {
    const deletes = readFileSync(
      new URL('../../migrations/027_dm_v1_deletes.sql', import.meta.url),
      'utf8'
    );
    expect(deletes).toContain(
      'CREATE TABLE IF NOT EXISTS dm_v1.dm_message_deletes'
    );
    expect(runner).toContain("'dm_v1.dm_message_deletes'");
    const retention = readFileSync(
      new URL(
        '../../migrations/028_dm_v1_delete_retention.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(retention).toContain('idx_dm_v1_deletes_deleted_at');
  });
});
