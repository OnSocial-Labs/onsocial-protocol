import { describe, expect, it } from 'vitest';
import {
  generateDmDevice,
  generateDmPqDevice,
  OnSocialError,
} from '@onsocial/sdk';
import {
  activeDmMessagingDevices,
  dmHeldInboxPreview,
  groupDmInbox,
  isDmBackupDevice,
  messagesInThread,
  selectDmWrapTargets,
} from './dm-conversations';
import { deserializeDmDevice, serializeDmDevice } from './dm-device-store';
import {
  DM_APP_MEDIA_MAX_BYTES,
  appendDmMediaFiles,
  decodeDmPlaintext,
  dmMediaSizeError,
  dmPreviewLabel,
  encodeDmPlaintext,
} from './dm-plaintext';
import { foldDmReactions } from './dm-reactions';
import { dmMailboxFailure, mailboxNeedsDeviceSetup } from './dm-device-gate';
import type { DmMailboxMessage } from '@onsocial/sdk';

function message(
  id: string,
  conversationId: string,
  createdAt: string
): DmMailboxMessage {
  return {
    id,
    conversationId,
    senderAccountId: 'alice.testnet',
    recipientAccountId: 'bob.testnet',
    senderDeviceId: 'aa',
    createdAt,
    ciphertext: 'c',
    nonce: 'n',
    signature: 's',
    signatureDomain: 'onsocial-dm-v1:message',
    wrapHashes: [],
    wrap: {
      recipientAccountId: 'bob.testnet',
      recipientDeviceId: 'bb',
      kemCiphertext: 'k',
      wrappedKey: 'w',
      wrapNonce: 'wn',
    },
    acks: [],
  };
}

describe('DM plaintext and inbox grouping', () => {
  it('keeps text plain and round-trips a media envelope', () => {
    expect(encodeDmPlaintext({ text: 'hello', media: [] })).toBe('hello');
    expect(decodeDmPlaintext('hello')).toEqual({ text: 'hello', media: [] });
    const reply = encodeDmPlaintext({
      text: 'On my way',
      media: [],
      replyToMessageId: 'm1',
    });
    expect(decodeDmPlaintext(reply)).toEqual({
      text: 'On my way',
      media: [],
      replyToMessageId: 'm1',
    });
    expect(
      decodeDmPlaintext(
        JSON.stringify({
          v: 1,
          domain: 'onsocial-dm-v1:body',
          text: 'Older reader still sees this.',
          media: [],
          replyToMessageId: 'm1',
        })
      ).text
    ).toBe('Older reader still sees this.');
    const encoded = encodeDmPlaintext({
      text: 'look',
      media: [
        {
          id: 'm1',
          contentType: 'image/png',
          key: 'a2V5',
          nonce: 'bm9uY2U=',
        },
      ],
    });
    expect(decodeDmPlaintext(encoded)).toEqual({
      text: 'look',
      media: [
        {
          id: 'm1',
          contentType: 'image/png',
          key: 'a2V5',
          nonce: 'bm9uY2U=',
        },
      ],
    });
    const gif = new File([new Uint8Array([1])], 'loop.gif', {
      type: 'image/gif',
    });
    expect(appendDmMediaFiles([], [gif])).toEqual({
      files: [gif],
      error: null,
    });
    const big = new File(
      [new Uint8Array(DM_APP_MEDIA_MAX_BYTES + 1)],
      'big.png',
      {
        type: 'image/png',
      }
    );
    expect(appendDmMediaFiles([], [big]).error).toBe(
      'Photos and videos need to be 4 MB or smaller.'
    );
    expect(appendDmMediaFiles([gif], [gif]).error).toBe(
      'Attach one photo or video.'
    );
    const reaction = encodeDmPlaintext({
      text: '',
      media: [],
      reaction: { messageId: 'm1', emoji: '👍' },
    });
    expect(decodeDmPlaintext(reaction)).toEqual({
      text: '',
      media: [],
      reaction: { messageId: 'm1', emoji: '👍' },
    });
    expect(dmPreviewLabel(decodeDmPlaintext(reaction))).toBe('Reacted 👍');
    const more = encodeDmPlaintext({
      text: '',
      media: [],
      reaction: { messageId: 'm1', emoji: '💚' },
    });
    expect(decodeDmPlaintext(more)).toEqual({
      text: '',
      media: [],
      reaction: { messageId: 'm1', emoji: '💚' },
    });
    expect(
      foldDmReactions(
        [
          {
            targetId: 'm1',
            senderAccountId: 'alice.testnet',
            emoji: '👍',
            remove: false,
            at: '2026-01-01T00:00:00.000Z',
            id: 'r1',
          },
          {
            targetId: 'm1',
            senderAccountId: 'alice.testnet',
            emoji: '👍',
            remove: true,
            at: '2026-01-01T00:01:00.000Z',
            id: 'r2',
          },
        ],
        'alice.testnet'
      ).get('m1')
    ).toBeUndefined();
    expect(
      foldDmReactions(
        [
          {
            targetId: 'm1',
            senderAccountId: 'alice.testnet',
            emoji: '👍',
            remove: false,
            at: '2026-01-01T00:00:00.000Z',
            id: 'r1',
          },
          {
            targetId: 'm1',
            senderAccountId: 'bob.testnet',
            emoji: '👍',
            remove: false,
            at: '2026-01-01T00:00:01.000Z',
            id: 'r2',
          },
        ],
        'alice.testnet'
      ).get('m1')
    ).toEqual([{ emoji: '👍', mine: true, count: 2 }]);
    expect(
      foldDmReactions(
        [
          {
            targetId: 'm1',
            senderAccountId: 'alice.testnet',
            emoji: '👍',
            remove: false,
            at: '2026-01-01T00:00:00.000Z',
            id: 'r1',
          },
          {
            targetId: 'm1',
            senderAccountId: 'bob.testnet',
            emoji: '❤️',
            remove: false,
            at: '2026-01-01T00:00:01.000Z',
            id: 'r2',
          },
        ],
        'alice.testnet'
      ).get('m1')
    ).toEqual([
      { emoji: '👍', mine: true, count: 1 },
      { emoji: '❤️', mine: false, count: 1 },
    ]);
    expect(dmPreviewLabel({ text: '', media: [] })).toBe('Encrypted message');
    expect(
      dmPreviewLabel({
        text: '',
        media: [
          {
            id: 'm',
            contentType: 'video/mp4',
            key: 'a2V5',
            nonce: 'bm9uY2U=',
          },
        ],
      })
    ).toBe('Video');
  });

  it('groups the newest message per conversation', () => {
    const older = message(
      '1',
      'alice.testnet::bob.testnet',
      '2026-01-01T00:00:00.000Z'
    );
    const newer = message(
      '2',
      'alice.testnet::bob.testnet',
      '2026-01-02T00:00:00.000Z'
    );
    const other = message(
      '3',
      'alice.testnet::carol.testnet',
      '2026-01-03T00:00:00.000Z'
    );
    expect(groupDmInbox([older, other, newer]).map((row) => row.id)).toEqual([
      '3',
      '2',
    ]);
    expect(
      dmHeldInboxPreview(newer, [older, newer], {
        '1': { text: 'Earlier note.', media: [] },
      })
    ).toBe('Earlier note.');
    expect(
      dmHeldInboxPreview(newer, [older, newer], {
        '1': { text: 'Earlier note.', media: [] },
        '2': { text: 'Latest note.', media: [] },
      })
    ).toBe('Latest note.');
    expect(
      messagesInThread([newer, older, other], 'alice.testnet::bob.testnet').map(
        (row) => row.id
      )
    ).toEqual(['1', '2']);
  });

  it('round-trips a device without putting the secret in the id check', () => {
    const device = generateDmDevice();
    const stored = serializeDmDevice('Alice.Testnet', device);
    expect(stored.accountId).toBe('alice.testnet');
    expect(stored.id).toBe(device.id);
    expect(stored.ed25519SecretKey).not.toBe(stored.id);
    expect(deserializeDmDevice(stored)?.id).toBe(device.id);
    expect(deserializeDmDevice({ ...stored, id: '00'.repeat(32) })).toBeNull();
    expect(stored).not.toHaveProperty('mldsaPublicKey');
    expect(deserializeDmDevice(stored)?.mldsaPublicKey).toBeUndefined();

    const pq = generateDmPqDevice();
    const pqStored = serializeDmDevice('alice.testnet', pq);
    const pqLoaded = deserializeDmDevice(pqStored);
    expect(pqLoaded?.id).toBe(pq.id);
    expect(pqLoaded?.mldsaPublicKey).toEqual(pq.mldsaPublicKey);
    expect(pqLoaded?.mldsaSecretKey).toEqual(pq.mldsaSecretKey);
    const partial = { ...pqStored };
    delete partial.mldsaSecretKey;
    expect(deserializeDmDevice(partial)).toBeNull();
    expect(
      deserializeDmDevice({ ...stored, mldsaPublicKey: 'aaaa' })
    ).toBeNull();
  });

  it('keeps the sender copy and drops extra devices past the wrap cap', () => {
    const device = (id: string) =>
      ({
        accountId: 'alice.testnet',
        deviceId: id,
        ed25519PublicKey: new Uint8Array(),
        mlKemPublicKey: new Uint8Array(),
      }) as const;
    const self = device('self');
    const recipients = Array.from({ length: 32 }, (_, index) =>
      device(`r${index}`)
    );
    expect(
      selectDmWrapTargets({
        self,
        recipients,
        ownCopies: [device('own')],
      })
    ).toEqual({ error: 'They have too many devices to message at once.' });
    const fitted = selectDmWrapTargets({
      self,
      recipients: recipients.slice(0, 30),
      ownCopies: [self, device('own-a'), device('own-b')],
    });
    expect(fitted).toEqual({
      recipients: recipients.slice(0, 30),
      copies: [self, device('own-a')],
    });
  });

  it('treats a backup record as not a live messaging device', () => {
    const live = { device_id: 'ab'.repeat(32) };
    const backup = { device_id: 'backup', role: 'backup' as const };
    expect(isDmBackupDevice(backup)).toBe(true);
    expect(isDmBackupDevice({ device_id: 'backup' })).toBe(true);
    expect(isDmBackupDevice(live)).toBe(false);
    expect(activeDmMessagingDevices([backup, live])).toEqual([live]);
    expect(activeDmMessagingDevices([backup])).toEqual([]);
  });

  it('accepts a 4 MiB attachment and rejects one byte over', () => {
    expect(dmMediaSizeError(DM_APP_MEDIA_MAX_BYTES)).toBeNull();
    expect(dmMediaSizeError(DM_APP_MEDIA_MAX_BYTES + 1)).toBe(
      'Photos and videos need to be 4 MB or smaller.'
    );
  });

  it('returns a revoked local device to the setup card', () => {
    const localId = 'ab'.repeat(32);
    expect(
      mailboxNeedsDeviceSetup({
        localDeviceId: localId,
        registeredDeviceIds: ['cd'.repeat(32)],
      })
    ).toBe(true);
    expect(
      mailboxNeedsDeviceSetup({
        error: new OnSocialError(401, {
          error: 'Device is not registered',
          code: 'DEVICE_NOT_REGISTERED',
        }),
        localDeviceId: localId,
        registeredDeviceIds: null,
      })
    ).toBe(true);
    const missingJwt = new OnSocialError(401, {
      error: 'Authentication required',
    });
    expect(
      mailboxNeedsDeviceSetup({
        error: missingJwt,
        localDeviceId: localId,
        registeredDeviceIds: [localId],
      })
    ).toBe(false);
    expect(dmMailboxFailure(missingJwt)).toBe('auth');
    expect(
      mailboxNeedsDeviceSetup({
        localDeviceId: localId,
        registeredDeviceIds: [localId],
      })
    ).toBe(false);
  });
});
