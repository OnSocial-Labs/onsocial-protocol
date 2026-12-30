import { beforeEach, describe, expect, it } from 'vitest';
import {
  dmStore,
  __resetDmDeletePurgeForTests,
  __resetDmMailboxForTests,
  __dmDeletePurgeAtForTests,
  maybePurgeExpiredDeletes,
} from '../../src/services/dm/store.js';
import {
  waitForDmMailbox,
  __dmWaitHubSizeForTests,
  __resetDmWaitHubForTests,
  __setDmWaitLimitsForTests,
} from '../../src/services/dm/wait-hub.js';
import type { DmDeviceContext } from '../../src/services/dm/service.js';

function device(
  accountId = 'bob.near',
  deviceId = 'b'.repeat(64)
): DmDeviceContext {
  return {
    accountId,
    deviceId,
    publicKey: new Uint8Array(32),
    mldsaPublicKey: null,
  };
}

beforeEach(() => {
  __resetDmMailboxForTests();
  __resetDmWaitHubForTests();
  __resetDmDeletePurgeForTests();
});

describe('DM mailbox wait hub', () => {
  it('refuses parallel waits past the per-device limit', async () => {
    __setDmWaitLimitsForTests({ maxPerDevice: 2, tickMs: 20 });
    const waits = Array.from({ length: 4 }, () =>
      waitForDmMailbox(device(), {}, { timeoutMs: 80, tickMs: 20 })
    );
    const settled = await Promise.allSettled(waits);
    const accepted = settled.filter((row) => row.status === 'fulfilled');
    const refused = settled.filter(
      (row) =>
        row.status === 'rejected' &&
        (row.reason as { status?: number; code?: string }).status === 429
    );
    expect(accepted).toHaveLength(2);
    expect(refused).toHaveLength(2);
  });

  it('rejects a wait when the shared poll hits a database error', async () => {
    const store = dmStore();
    store.listForDevice = async () => {
      throw new Error('db down');
    };
    await expect(
      waitForDmMailbox(device(), {}, { timeoutMs: 80, tickMs: 20 })
    ).rejects.toThrow('db down');
    expect(__dmWaitHubSizeForTests()).toBe(0);
  });

  it('drops the device slot when the first delete read fails', async () => {
    const store = dmStore();
    store.latestDeleteAt = async () => {
      throw new Error('delete read failed');
    };
    await expect(
      waitForDmMailbox(device(), {}, { timeoutMs: 80, tickMs: 20 })
    ).rejects.toThrow('delete read failed');
    expect(__dmWaitHubSizeForTests()).toBe(0);
    __setDmWaitLimitsForTests({ maxDevices: 1 });
    store.latestDeleteAt = async () => null;
    await expect(
      waitForDmMailbox(
        device('cara.near', 'c'.repeat(64)),
        {},
        { timeoutMs: 40, tickMs: 20 }
      )
    ).resolves.toMatchObject({ changed: false });
  });

  it('keeps one poller when a wait starts as the previous slot empties', async () => {
    __setDmWaitLimitsForTests({ maxPerDevice: 2, tickMs: 15 });
    const first = waitForDmMailbox(device(), {}, { timeoutMs: 30, tickMs: 15 });
    await first;
    const second = waitForDmMailbox(
      device(),
      {},
      { timeoutMs: 40, tickMs: 15 }
    );
    await expect(second).resolves.toMatchObject({ changed: false });
    expect(__dmWaitHubSizeForTests()).toBe(0);
  });

  it('throttles unsend maintenance and still lists an old tombstone', async () => {
    const store = dmStore();
    await store.insertMessage(
      {
        id: 'olddelete0000001',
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
          messageId: 'olddelete0000001',
          recipientAccountId: 'bob.near',
          recipientDeviceId: 'b'.repeat(64),
          kemCiphertext: 'YQ==',
          wrappedKey: 'YQ==',
          wrapNonce: 'YQ==',
        },
      ]
    );
    await store.deleteMessage({
      messageId: 'olddelete0000001',
      accountId: 'alice.near',
      deletedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(await maybePurgeExpiredDeletes(1_000)).toBe(0);
    expect(__dmDeletePurgeAtForTests()).toBe(1_000);
    expect(await maybePurgeExpiredDeletes(1_100)).toBe(0);
    expect(__dmDeletePurgeAtForTests()).toBe(1_000);
    expect((await store.listDeletedIds('bob.near')).ids).toContain(
      'olddelete0000001'
    );
    expect(await store.hasDeletedMessage('olddelete0000001')).toBe(true);
  });
});
