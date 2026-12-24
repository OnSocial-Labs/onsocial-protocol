import { describe, expect, it } from 'vitest';
import {
  scarceHistoryPersonalMemo,
  scarceMemoIsSystem,
  scarcePersonalMemo,
} from '@/features/scarces/scarce-transfer-note';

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

  it('reads a personal memo only on transfer history rows', () => {
    expect(
      scarceHistoryPersonalMemo({
        operation: 'transfer',
        memo: 'See you soon',
      })
    ).toBe('See you soon');
    expect(
      scarceHistoryPersonalMemo({
        operation: 'transfer',
        extraData: JSON.stringify({ memo: 'From the event' }),
      })
    ).toBe('From the event');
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
    expect(
      scarceHistoryPersonalMemo({
        operation: 'transfer',
        memo: 'gift',
      })
    ).toBeNull();
  });
});
