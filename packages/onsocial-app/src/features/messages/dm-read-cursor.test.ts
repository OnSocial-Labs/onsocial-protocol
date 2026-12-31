/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatPortfolioUnreadBadge,
  getDmReadCursor,
  markDmThreadRead,
  peerMessageTimes,
  portfolioMessagesAriaLabel,
  mergeDmPeerTimes,
  publishDmPeerTimes,
  resetDmReadCursorStore,
  subscribeDmReadCursor,
  threadIsUnread,
  totalDmUnread,
  useDmReadCursor,
  useDmUnreadCount,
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

  it('keeps the cursor in memory and emits when setItem throws', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('quota', 'QuotaExceededError');
      });
    const heard = vi.fn();
    const unsubscribe = subscribeDmReadCursor(heard);
    try {
      const thread = 'alice.testnet::bob.testnet';
      expect(() =>
        publishDmPeerTimes(ALICE, {
          [thread]: ['2026-06-01T12:00:00.000Z'],
        })
      ).not.toThrow();
      expect(totalDmUnread(getDmReadCursor(ALICE))).toBe(1);
      expect(heard).toHaveBeenCalled();
      heard.mockClear();
      expect(() =>
        markDmThreadRead(ALICE, thread, '2026-06-01T12:00:00.000Z')
      ).not.toThrow();
      expect(totalDmUnread(getDmReadCursor(ALICE))).toBe(0);
      expect(heard).toHaveBeenCalled();
    } finally {
      unsubscribe();
      setItem.mockRestore();
    }
  });

  it('keeps an older thread when a later page only names a new one', () => {
    publishDmPeerTimes(ALICE, {
      'alice.testnet::bob.testnet': ['2026-06-01T11:00:00.000Z'],
    });
    mergeDmPeerTimes(ALICE, {
      'alice.testnet::carol.testnet': ['2026-06-01T12:00:00.000Z'],
    });
    expect(getDmReadCursor(ALICE).peerAt).toEqual({
      'alice.testnet::bob.testnet': ['2026-06-01T11:00:00.000Z'],
      'alice.testnet::carol.testnet': ['2026-06-01T12:00:00.000Z'],
    });
  });

  it('renders the cursor hooks when localStorage throws SecurityError', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    try {
      expect(() => resetDmReadCursorStore()).not.toThrow();
      const cursor = renderHook(() => useDmReadCursor(ALICE));
      const count = renderHook(() => useDmUnreadCount(ALICE));
      expect(cursor.result.current.accountId).toBe(ALICE);
      expect(cursor.result.current.peerAt).toEqual({});
      expect(count.result.current).toBe(0);
    } finally {
      if (descriptor) {
        Object.defineProperty(window, 'localStorage', descriptor);
      }
      resetDmReadCursorStore();
    }
  });
});
