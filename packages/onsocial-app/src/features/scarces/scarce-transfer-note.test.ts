import { describe, expect, it } from 'vitest';
import {
  scarceHistoryPersonalMemo,
  scarceMemoIsSystem,
  scarcePersonalMemo,
  scarcePersonalNoteFromHistory,
} from '@/features/scarces/scarce-transfer-note';

const sent = {
  operation: 'transfer',
  author: 'operator.near',
  blockHeight: 20,
  blockTimestamp: '1720000000000000000',
  id: 'receipt-2-SCARCE_UPDATE-transfer',
  memo: 'Wish you were here',
  extraData: JSON.stringify({
    old_owner_id: 'maya.near',
    sender_id: 'operator.near',
    memo: 'Wish you were here',
  }),
};

describe('scarce personal notes', () => {
  it('keeps marketplace stamps and the gift marker off personal notes', () => {
    expect(scarceMemoIsSystem('Purchased on OnSocial Marketplace')).toBe(true);
    expect(scarceMemoIsSystem('Offer accepted on OnSocial Marketplace')).toBe(
      true
    );
    expect(
      scarceMemoIsSystem('Collection offer accepted on OnSocial Marketplace')
    ).toBe(true);
    expect(scarceMemoIsSystem('Auction settled on OnSocial Marketplace')).toBe(
      true
    );
    expect(scarceMemoIsSystem('gift')).toBe(true);
    expect(scarceMemoIsSystem('GIFT')).toBe(true);
    expect(scarcePersonalMemo('Wish you were here')).toBe('Wish you were here');
    expect(scarcePersonalMemo('Purchased on OnSocial Marketplace')).toBeNull();
    expect(scarcePersonalMemo('gift')).toBeNull();
  });

  it('uses the latest transfer personal note, previous owner, and time', () => {
    expect(
      scarcePersonalNoteFromHistory([
        {
          ...sent,
          blockHeight: 4,
          memo: 'Older',
          id: 'receipt-0-SCARCE_UPDATE-transfer',
        },
        { operation: 'purchase', blockHeight: 30, memo: 'Not a note' },
        sent,
      ])
    ).toEqual({
      memo: 'Wish you were here',
      senderId: 'maya.near',
      sentAtMs: 1720000000000,
    });
  });

  it('hides a marketplace or gift latest transfer', () => {
    expect(
      scarcePersonalNoteFromHistory([
        {
          ...sent,
          memo: 'Purchased on OnSocial Marketplace',
        },
      ])
    ).toBeNull();
    expect(
      scarcePersonalNoteFromHistory([{ ...sent, memo: 'gift' }])
    ).toBeNull();
  });

  it('reads a personal memo only on transfer history rows', () => {
    expect(
      scarceHistoryPersonalMemo({
        operation: 'transfer',
        memo: 'See you soon',
      })
    ).toBe('See you soon');
    expect(
      scarceHistoryPersonalMemo({
        operation: 'purchase',
        memo: 'See you soon',
      })
    ).toBeNull();
    expect(
      scarceHistoryPersonalMemo({
        operation: 'transfer',
        memo: 'Auction settled on OnSocial Marketplace',
      })
    ).toBeNull();
  });
});
