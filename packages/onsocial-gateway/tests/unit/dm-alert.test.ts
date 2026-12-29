import { describe, expect, it } from 'vitest';
import {
  DM_ALERT_TIMEOUT_MS,
  dmAlertDedupeKey,
  emitDmNotification,
  type DmAlertDeps,
  type DmAlertRow,
} from '../../src/services/notifications/dm-alert.js';
import {
  pushNotificationBody,
  pushNotificationUrl,
} from '../../src/services/notifications/web-push.js';

function deps(overrides: Partial<DmAlertDeps> = {}): DmAlertDeps & {
  inserted: DmAlertRow[];
} {
  const inserted: DmAlertRow[] = [];
  return {
    inserted,
    checkBlock: async () => ({ ok: true, blocked: false }),
    checkMute: async () => ({ ok: true, muted: false }),
    insert: async (row) => {
      inserted.push(row);
    },
    ...overrides,
  };
}

const base = {
  messageId: '0123456789abcdef',
  senderAccountId: 'Alice.Near',
  recipientAccountId: 'Bob.Near',
  conversationId: 'alice.near::bob.near',
  createdAt: '2026-12-28T22:00:00.000Z',
};

describe('emitDmNotification', () => {
  it('inserts a thin dm row for the recipient', async () => {
    const harness = deps();
    await emitDmNotification(base, harness);

    expect(harness.inserted).toHaveLength(1);
    expect(harness.inserted[0]).toEqual({
      ownerAccountId: 'bob.near',
      appId: 'default',
      recipient: 'bob.near',
      actor: 'alice.near',
      notificationType: 'dm',
      sourceContract: 'dm_v1',
      dedupeKey: dmAlertDedupeKey('0123456789abcdef', 'bob.near'),
      context: {
        threadId: 'alice.near::bob.near',
        peerAccountId: 'alice.near',
      },
      createdAt: base.createdAt,
    });
    expect(JSON.stringify(harness.inserted[0])).not.toMatch(
      /ciphertext|plaintext|mailbox hello/
    );
  });

  it('opens Messages on that thread and keeps the alert free of message text', () => {
    const context = {
      threadId: 'alice.near::bob.near',
      peerAccountId: 'alice.near',
    };
    expect(
      pushNotificationUrl({
        notification_type: 'dm',
        actor: 'alice.near',
        context,
      })
    ).toBe('/messages?thread=alice.near%3A%3Abob.near');
    expect(pushNotificationBody('dm', context)).toBe('sent a private message');
  });

  it('skips a blocked or muted sender, and skips when the check is unavailable', async () => {
    const blocked = deps({
      checkBlock: async () => ({ ok: true, blocked: true }),
    });
    await emitDmNotification(base, blocked);
    expect(blocked.inserted).toHaveLength(0);

    const muted = deps({
      checkMute: async () => ({ ok: true, muted: true }),
    });
    await emitDmNotification(base, muted);
    expect(muted.inserted).toHaveLength(0);

    const blockDown = deps({
      checkBlock: async () => ({ ok: false, unavailable: true }),
    });
    await emitDmNotification(base, blockDown);
    expect(blockDown.inserted).toHaveLength(0);

    const muteDown = deps({
      checkMute: async () => ({ ok: false, unavailable: true }),
    });
    await emitDmNotification(base, muteDown);
    expect(muteDown.inserted).toHaveLength(0);
  });

  it('does not throw when the insert fails', async () => {
    const harness = deps({
      insert: async () => {
        throw new Error('notifications unavailable');
      },
    });
    await expect(emitDmNotification(base, harness)).resolves.toBeUndefined();
  });

  it('stops a hung block lookup, mute lookup, or insert', async () => {
    const hung = () => new Promise<never>(() => undefined);
    const blockHung = deps({ checkBlock: hung });
    const muteHung = deps({ checkMute: hung });
    const insertHung = deps({ insert: hung });
    const started = Date.now();

    await Promise.all([
      expect(emitDmNotification(base, blockHung)).resolves.toBeUndefined(),
      expect(emitDmNotification(base, muteHung)).resolves.toBeUndefined(),
      expect(emitDmNotification(base, insertHung)).resolves.toBeUndefined(),
    ]);

    expect(Date.now() - started).toBeGreaterThanOrEqual(DM_ALERT_TIMEOUT_MS);
    expect(blockHung.inserted).toHaveLength(0);
    expect(muteHung.inserted).toHaveLength(0);
  });

  it('ignores a self message', async () => {
    const harness = deps();
    await emitDmNotification(
      { ...base, recipientAccountId: 'alice.near' },
      harness
    );
    expect(harness.inserted).toHaveLength(0);
  });
});
