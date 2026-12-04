import { describe, expect, it } from 'vitest';
import {
  resolveScarceTokenRecords,
  SCARCE_TOKEN_ARRAY_SQL,
  SCARCE_TOKEN_EVENT_SQL,
  type ScarceTokenEvent,
} from '../../src/services/notifications/scarce-token-records.js';

function event(
  partial: Partial<ScarceTokenEvent> &
    Pick<ScarceTokenEvent, 'id' | 'operation' | 'eventType'>
): ScarceTokenEvent {
  return {
    blockHeight: 1,
    tokenId: null,
    collectionId: null,
    ownerId: null,
    buyerId: null,
    receiverId: null,
    winnerId: null,
    tokenIds: null,
    receivers: null,
    ...partial,
  };
}

describe('resolveScarceTokenRecords', () => {
  it('orders string block heights that do not fit in a float', () => {
    const earlier = '12400000000000000000000000';
    const later = '12400000000000000000000001';
    expect(Number(earlier) === Number(later)).toBe(true);
    const records = resolveScarceTokenRecords(
      [
        event({
          id: 'a',
          blockHeight: earlier,
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'first.testnet',
        }),
        event({
          id: 'b',
          blockHeight: later,
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'second.testnet',
        }),
      ],
      ['drop:1']
    );
    expect(records.get('drop:1')?.ownerId).toBe('second.testnet');
  });

  it('keeps the later owner when wide heights differ only in the last digit', () => {
    const earlier = '12400000000000000000000000';
    const later = '12400000000000000000000001';
    const records = resolveScarceTokenRecords(
      [
        event({
          id: 'b',
          blockHeight: earlier,
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'first.testnet',
        }),
        event({
          id: 'a',
          blockHeight: later,
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'second.testnet',
        }),
      ],
      ['drop:1']
    );
    expect(records.get('drop:1')?.ownerId).toBe('second.testnet');
  });

  it('orders string heights with different digit lengths', () => {
    const records = resolveScarceTokenRecords(
      [
        event({
          id: 'a',
          blockHeight: '999',
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'old.testnet',
        }),
        event({
          id: 'b',
          blockHeight: '1000',
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'drop:1',
          receiverId: 'new.testnet',
        }),
      ],
      ['drop:1']
    );
    expect(records.get('drop:1')?.ownerId).toBe('new.testnet');
  });

  it('keeps the latest owner and the mint collection', () => {
    const records = resolveScarceTokenRecords(
      [
        event({
          id: 'mint',
          blockHeight: 1,
          eventType: 'COLLECTION_UPDATE',
          operation: 'creator_mint',
          receiverId: 'creator.testnet',
          collectionId: 'night-drive',
          tokenIds: JSON.stringify(['night-drive:9']),
        }),
        event({
          id: 'xfer',
          blockHeight: 2,
          eventType: 'SCARCE_UPDATE',
          operation: 'transfer',
          tokenId: 'night-drive:9',
          receiverId: 'buyer.testnet',
        }),
        event({
          id: 'list',
          blockHeight: 3,
          eventType: 'SCARCE_UPDATE',
          operation: 'list_native',
          tokenId: 'night-drive:9',
          ownerId: 'buyer.testnet',
        }),
      ],
      ['night-drive:9']
    );
    expect(records.get('night-drive:9')).toEqual({
      ownerId: 'buyer.testnet',
      collectionId: 'night-drive',
    });
  });

  it('zips an airdrop and clears a burned token', () => {
    const records = resolveScarceTokenRecords(
      [
        event({
          id: 'air',
          blockHeight: 1,
          eventType: 'COLLECTION_UPDATE',
          operation: 'airdrop',
          collectionId: 'drop',
          tokenIds: JSON.stringify(['drop:1', 'drop:2']),
          receivers: JSON.stringify(['alice.testnet', 'bob.testnet']),
        }),
        event({
          id: 'burn',
          blockHeight: 4,
          eventType: 'SCARCE_UPDATE',
          operation: 'burn',
          tokenId: 'drop:2',
        }),
      ],
      ['drop:1', 'drop:2']
    );
    expect(records.get('drop:1')).toEqual({
      ownerId: 'alice.testnet',
      collectionId: 'drop',
    });
    expect(records.get('drop:2')).toEqual({
      ownerId: null,
      collectionId: 'drop',
    });
  });
});

describe('scarce token lookup sql', () => {
  it('reads scarces_events by the token index, not the owners view', () => {
    expect(SCARCE_TOKEN_EVENT_SQL).toContain('token_id = ANY($1::text[])');
    expect(SCARCE_TOKEN_EVENT_SQL).toContain('FROM scarces_events');
    expect(SCARCE_TOKEN_EVENT_SQL).not.toContain('scarces_token_owners');
    expect(SCARCE_TOKEN_ARRAY_SQL).toContain(
      "event_type = 'COLLECTION_UPDATE'"
    );
    expect(SCARCE_TOKEN_ARRAY_SQL).not.toContain('scarces_token_owners');
  });
});
