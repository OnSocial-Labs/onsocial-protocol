import { describe, expect, it } from 'vitest';
import type { ScarcesEventRow } from '@onsocial/sdk';
import {
  doorLogEntryIso,
  doorLogEntryMeta,
  doorLogEntrySeatLine,
  filterDoorLogEntries,
  doorLogRelativeAgeLine,
  formatDoorLogAbsoluteTime,
  mapDoorLogEntries,
} from '@/features/scarces/ticket-door-log';

function redeemRow(
  partial: Partial<ScarcesEventRow> &
    Pick<ScarcesEventRow, 'author' | 'ownerId' | 'tokenId' | 'blockTimestamp'>
): ScarcesEventRow {
  return {
    eventType: 'SCARCE_UPDATE',
    operation: 'redeem',
    author: partial.author,
    blockHeight: 1,
    blockTimestamp: partial.blockTimestamp,
    tokenId: partial.tokenId,
    collectionId: 'night-drive',
    listingId: null,
    ownerId: partial.ownerId,
    creatorId: null,
    buyerId: null,
    sellerId: null,
    bidder: null,
    accountId: null,
    appId: null,
    scarceContractId: null,
    amount: null,
    price: null,
    oldPrice: null,
    newPrice: null,
    bidAmount: null,
    marketplaceFee: null,
    appPoolAmount: null,
    creatorPayment: null,
    usdE6: null,
    quantity: null,
    totalSupply: null,
    redeemCount: partial.redeemCount ?? null,
    maxRedeems: partial.maxRedeems ?? null,
    reservePrice: null,
    buyNowPrice: null,
    expiresAt: null,
    reason: null,
    memo: null,
    extraData: null,
  };
}

describe('ticket-door-log', () => {
  it('maps redeem events to guest + staff + seat + absolute time', () => {
    const now = Date.UTC(2026, 7, 15, 12, 0, 0);
    const entries = mapDoorLogEntries(
      [
        redeemRow({
          author: 'door.near',
          ownerId: 'guest.near',
          tokenId: 'night-drive:3',
          blockTimestamp: now * 1e6,
          redeemCount: 1,
          maxRedeems: 1,
        }),
        redeemRow({
          author: 'door.near',
          ownerId: '',
          tokenId: 'night-drive:4',
          blockTimestamp: now * 1e6,
        }),
      ],
      now
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      guestId: 'guest.near',
      staffId: 'door.near',
      seatLabel: 'Pass #3',
      tokenId: 'night-drive:3',
    });
    expect(entries[0]!.timeLabel.length).toBeGreaterThan(0);
    expect(entries[0]!.timeAbsolute).toMatch(/Aug .* · /);
    expect(formatDoorLogAbsoluteTime(now * 1e6, now)).toMatch(
      /^Aug 15 · /
    );
    expect(doorLogEntryIso(now * 1e6)).toBe(new Date(now).toISOString());
    const coupon = mapDoorLogEntries(
      [
        redeemRow({
          author: 'door.near',
          ownerId: 'guest.near',
          tokenId: 'perk:2',
          blockTimestamp: now * 1e6,
        }),
      ],
      now,
      'redeem'
    );
    expect(coupon[0]?.seatLabel).toBe('Coupon #2');
  });

  it('uses ago subline for recent redeems and skips duplicate dates when old', () => {
    const now = Date.UTC(2026, 7, 15, 12, 0, 0);
    const recent = doorLogRelativeAgeLine(now - 5 * 60_000, now);
    expect(recent).toBe('5m ago');
    const stale = doorLogRelativeAgeLine(now - 40 * 86_400_000, now);
    expect(stale).toBe('');
  });

  it('builds seat + meta lines with staff label and multi-redeem', () => {
    const entry = mapDoorLogEntries([
      redeemRow({
        author: 'door.near',
        ownerId: 'guest.near',
        tokenId: 'night-drive:3',
        blockTimestamp: 1,
        redeemCount: 2,
        maxRedeems: 3,
      }),
    ])[0]!;
    expect(doorLogEntrySeatLine(entry)).toBe('Pass #3 · 2 admitted');
    expect(doorLogEntryMeta(entry, 'Door Lead', 'admit')).toBe(
      'Pass #3 · 2 admitted · Admitted by Door Lead'
    );
    expect(doorLogEntryMeta(entry, 'Door Lead', 'redeem')).toBe(
      'Pass #3 · 2 redeemed · Redeemed by Door Lead'
    );
  });

  it('filters by guest, staff, seat, and display names', () => {
    const entries = mapDoorLogEntries([
      redeemRow({
        author: 'door.near',
        ownerId: 'guest.near',
        tokenId: 'night-drive:3',
        blockTimestamp: 1,
      }),
      redeemRow({
        author: 'other.near',
        ownerId: 'bob.near',
        tokenId: 'night-drive:9',
        blockTimestamp: 2,
      }),
    ]);
    expect(filterDoorLogEntries(entries, 'pass 9')).toHaveLength(1);
    expect(filterDoorLogEntries(entries, 'door.near')).toHaveLength(1);
    expect(filterDoorLogEntries(entries, '@door.near')).toHaveLength(1);
    expect(
      filterDoorLogEntries(entries, 'alex', {
        'guest.near': 'Alex Night',
        'bob.near': 'Bob',
      })
    ).toHaveLength(1);
    expect(filterDoorLogEntries(entries, '')).toHaveLength(2);
  });
});
