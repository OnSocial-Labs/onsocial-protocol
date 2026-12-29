import { describe, expect, it } from 'vitest';
import type { DmMailboxMessage } from '@onsocial/sdk';
import {
  dmArrivalPreview,
  dmArrivalThreadIsOpen,
  newestUnseenPeerMessage,
  rememberDmArrivalIds,
} from './dm-arrival';

const ALICE = 'alice.testnet';
const BOB = 'bob.testnet';
const THREAD = 'alice.testnet::bob.testnet';

function message(
  partial: Partial<DmMailboxMessage> &
    Pick<DmMailboxMessage, 'id' | 'createdAt'>
): DmMailboxMessage {
  return {
    conversationId: THREAD,
    senderAccountId: BOB,
    recipientAccountId: ALICE,
    senderDeviceId: 'device',
    ciphertext: '',
    nonce: '',
    signature: '',
    signatureDomain: 'onsocial-dm-v1:message',
    wrapHashes: [],
    wrap: {} as DmMailboxMessage['wrap'],
    acks: [],
    ...partial,
  };
}

describe('dm arrival', () => {
  it('uses the opened line, and New message when the words stay sealed', () => {
    expect(dmArrivalPreview({ text: '  On my way.  ', media: [] })).toBe(
      'On my way.'
    );
    expect(dmArrivalPreview({ text: '', media: [] })).toBe('New message');
    expect(dmArrivalPreview('sealed')).toBe('New message');
    expect(
      dmArrivalPreview({
        text: '',
        media: [
          {
            id: 'm',
            contentType: 'image/png',
            key: 'k',
            nonce: 'n',
          },
        ],
      })
    ).toBe('Photo');
  });

  it('announces only a newer peer message', () => {
    const seen = new Set(['old']);
    const newest = newestUnseenPeerMessage(
      [
        message({ id: 'old', createdAt: '2026-06-01T12:00:00.000Z' }),
        message({
          id: 'mine',
          createdAt: '2026-06-01T12:02:00.000Z',
          senderAccountId: ALICE,
          recipientAccountId: BOB,
        }),
        message({ id: 'fresh', createdAt: '2026-06-01T12:01:00.000Z' }),
      ],
      ALICE,
      seen
    );
    expect(newest?.id).toBe('fresh');
    rememberDmArrivalIds(seen, [
      message({ id: 'fresh', createdAt: '2026-06-01T12:01:00.000Z' }),
    ]);
    expect(
      newestUnseenPeerMessage(
        [message({ id: 'fresh', createdAt: '2026-06-01T12:01:00.000Z' })],
        ALICE,
        seen
      )
    ).toBeNull();
  });

  it('stays quiet on the open thread', () => {
    expect(
      dmArrivalThreadIsOpen({
        pathname: '/messages',
        search: `?thread=${THREAD}`,
        conversationId: THREAD,
        peerAccountId: BOB,
      })
    ).toBe(true);
    expect(
      dmArrivalThreadIsOpen({
        pathname: '/messages',
        search: '?peer=bob.testnet',
        conversationId: THREAD,
        peerAccountId: BOB,
      })
    ).toBe(true);
    expect(
      dmArrivalThreadIsOpen({
        pathname: '/home',
        search: '',
        conversationId: THREAD,
        peerAccountId: BOB,
      })
    ).toBe(false);
    expect(
      dmArrivalThreadIsOpen({
        pathname: '/messages',
        search: '',
        conversationId: THREAD,
        peerAccountId: BOB,
      })
    ).toBe(false);
  });
});
