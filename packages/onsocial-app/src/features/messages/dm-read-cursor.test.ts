/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  formatPortfolioUnreadBadge,
  markDmThreadRead,
  peerMessageTimes,
  portfolioMessagesAriaLabel,
  publishDmPeerTimes,
  resetDmReadCursorStore,
  threadIsUnread,
  totalDmUnread,
  getDmReadCursor,
} from './dm-read-cursor';

const ALICE = 'alice.testnet';

beforeEach(() => {
  resetDmReadCursorStore();
});

describe('local DM read cursor', () => {
  it('counts only the peer messages newer than the cursor', () => {
    const times = peerMessageTimes(
      [
        {
          id: 'mine',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: ALICE,
          createdAt: '2026-06-01T12:00:00.000Z',
        },
        {
          id: 'old',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: 'bob.testnet',
          createdAt: '2026-06-01T11:00:00.000Z',
        },
        {
          id: 'new',
          conversationId: 'alice.testnet::bob.testnet',
          senderAccountId: 'bob.testnet',
          createdAt: '2026-06-01T13:00:00.000Z',
        },
      ],
      ALICE
    );
    publishDmPeerTimes(ALICE, times);
    expect(totalDmUnread(getDmReadCursor(ALICE))).toBe(2);
    markDmThreadRead(
      ALICE,
      'alice.testnet::bob.testnet',
      '2026-06-01T12:00:00.000Z'
    );
    const record = getDmReadCursor(ALICE);
    expect(
      threadIsUnread(
        record,
        'alice.testnet::bob.testnet',
        times['alice.testnet::bob.testnet']
      )
    ).toBe(true);
    expect(totalDmUnread(record)).toBe(1);
    markDmThreadRead(
      ALICE,
      'alice.testnet::bob.testnet',
      '2026-06-01T13:00:00.000Z'
    );
    expect(totalDmUnread(getDmReadCursor(ALICE))).toBe(0);
  });

  it('caps the portfolio badge at 9+ and keeps the full count in the name', () => {
    expect(formatPortfolioUnreadBadge(1)).toBe('1');
    expect(formatPortfolioUnreadBadge(9)).toBe('9');
    expect(formatPortfolioUnreadBadge(10)).toBe('9+');
    expect(formatPortfolioUnreadBadge(12)).toBe('9+');
    expect(portfolioMessagesAriaLabel(0)).toBe('Messages');
    expect(portfolioMessagesAriaLabel(12)).toBe('Messages, 12 unread');
    expect(portfolioMessagesAriaLabel(12)).not.toContain('9+');
  });
});
