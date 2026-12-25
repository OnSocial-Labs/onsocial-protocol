import { describe, expect, it } from 'vitest';
import {
  POSTCARD_BLANK_NOTE,
  POSTCARD_DIRECT_NOTE,
  POSTCARD_LOADING_NOTE,
  POSTCARD_UNAVAILABLE_NOTE,
  postcardBackFromHistory,
  postcardFlipNote,
} from '@/features/scarces/postcard-inscription';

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
    receiver_id: 'ada.near',
    memo: 'Wish you were here',
  }),
};

describe('postcardBackFromHistory', () => {
  it('uses the latest transfer memo, previous owner, and time', () => {
    const back = postcardBackFromHistory([
      {
        ...sent,
        blockHeight: 4,
        memo: 'Older',
        id: 'receipt-0-SCARCE_UPDATE-transfer',
      },
      { operation: 'purchase', blockHeight: 30, memo: 'Not a note' },
      sent,
    ]);
    expect(back).toEqual({
      kind: 'note',
      memo: 'Wish you were here',
      senderId: 'maya.near',
      sentAtMs: 1720000000000,
    });
  });

  it('reads the typed previous holder before the raw event', () => {
    expect(
      postcardBackFromHistory([
        {
          operation: 'transfer',
          author: 'operator.near',
          blockHeight: 8,
          oldOwner: 'maya.near',
          senderId: 'operator.near',
          extraData: JSON.stringify({ sender_id: 'operator.near' }),
        },
      ])
    ).toMatchObject({ kind: 'blank-transfer', senderId: 'maya.near' });
  });

  it('falls back to sender_id, then the author', () => {
    expect(
      postcardBackFromHistory([
        {
          operation: 'transfer',
          author: 'ada.near',
          blockHeight: 1,
          extraData: JSON.stringify({ sender_id: 'bea.near' }),
        },
      ])
    ).toMatchObject({ kind: 'blank-transfer', senderId: 'bea.near' });
    expect(
      postcardBackFromHistory([
        { operation: 'transfer', author: 'ada.near', blockHeight: 1 },
      ])
    ).toMatchObject({ kind: 'blank-transfer', senderId: 'ada.near' });
  });

  it('says when a transfer had no note', () => {
    const back = postcardBackFromHistory([
      {
        operation: 'transfer',
        author: 'maya.near',
        blockHeight: 2,
        blockTimestamp: 1720000000000,
        memo: '   ',
      },
    ]);
    expect(back.kind).toBe('blank-transfer');
    expect(POSTCARD_BLANK_NOTE).toBe('Sent without a note.');
  });

  it('keeps a failed load distinct from a direct collect', () => {
    expect(postcardFlipNote({ kind: 'unavailable' })).toBe(
      POSTCARD_UNAVAILABLE_NOTE
    );
    expect(postcardFlipNote({ kind: 'direct' })).toBe(POSTCARD_DIRECT_NOTE);
    expect(POSTCARD_UNAVAILABLE_NOTE).not.toBe(POSTCARD_DIRECT_NOTE);
  });

  it('does not paint a blank back while the note is unknown', () => {
    expect(postcardFlipNote(null)).toBe(POSTCARD_LOADING_NOTE);
  });

  it('treats a shop stamp or gift marker as no personal note', () => {
    for (const memo of [
      'Purchased on OnSocial Marketplace',
      'Offer accepted on OnSocial Marketplace',
      'Collection offer accepted on OnSocial Marketplace',
      'Auction settled on OnSocial Marketplace',
      'gift',
      'Gift',
    ]) {
      const back = postcardBackFromHistory([
        {
          ...sent,
          memo,
          extraData: JSON.stringify({
            old_owner_id: 'maya.near',
            memo,
          }),
        },
      ]);
      expect(back).toEqual({
        kind: 'blank-transfer',
        senderId: 'maya.near',
        sentAtMs: 1720000000000,
      });
      expect(postcardFlipNote(back)).toBe(POSTCARD_BLANK_NOTE);
    }
  });

  it('says when the postcard was collected directly', () => {
    expect(
      postcardBackFromHistory([
        { operation: 'purchase', author: 'ada.near', blockHeight: 3 },
        { operation: 'quick_mint', author: 'maya.near', blockHeight: 1 },
      ])
    ).toEqual({ kind: 'direct' });
    expect(POSTCARD_DIRECT_NOTE).toBe('Collected with no note.');
  });
});
