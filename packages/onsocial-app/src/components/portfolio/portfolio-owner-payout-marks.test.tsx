/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioOwnerPayoutMarks } from '@/components/portfolio/portfolio-owner-payout-marks';
import {
  publishDmPeerTimes,
  resetDmReadCursorStore,
} from '@/features/messages/dm-read-cursor';
import { clearOwnerPayoutMarksCacheForTests } from '@/lib/owner-payout-marks-cache';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      accountId: 'alice.testnet',
      client: {},
      wallet: { signAndSendTransaction: async () => ({}) },
    }),
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => {},
    trackTransaction: async () => true,
  }),
}));

vi.mock('@/features/boost/boost-sheet-host', () => ({
  useBoostSheet: () => ({ openBoostSheet: () => {} }),
}));

vi.mock('@/features/boost/use-boost-position', () => ({
  useBoostPosition: () => ({
    loaded: true,
    status: 'ready',
    hasPosition: false,
    lockedYocto: '0',
    canUnlock: false,
    claimableYocto: 0n,
  }),
}));

vi.mock('@/features/rally/rally-sheet-host', () => ({
  useRallySheet: () => ({
    occasion: { loaded: true },
    mark: { visible: false, loaded: true },
    openRallySheet: () => {},
  }),
}));

const supportBalance = vi.hoisted(() => ({
  next: Promise.resolve(0n) as Promise<bigint>,
}));

vi.mock('@/lib/social-spend-profile', () => ({
  fetchProfileSupportBalanceYocto: () => supportBalance.next,
}));

const earnings = vi.hoisted(() => ({
  page: Promise.resolve({ items: [] as unknown[] }),
  totals: Promise.resolve({
    totalYocto: '0',
    salesYocto: '0',
    royaltiesYocto: '0',
  }),
}));

vi.mock('@/lib/scarce-creator-earnings', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/scarce-creator-earnings')
  >('@/lib/scarce-creator-earnings');
  return {
    ...actual,
    fetchScarceCreatorEarnings: async () => {
      const page = await earnings.page;
      return {
        ...page,
        hasMore: page.items.length >= 40,
      };
    },
    fetchScarceCreatorEarningsTotal: () => earnings.totals,
  };
});

vi.mock('@/features/scarces/listing-actions', () => ({
  fetchListingActions: async () => ({ items: [] }),
}));

const sheetSeed = vi.hoisted(() => ({
  fetchedAt: -1,
}));

vi.mock('@/components/portfolio/portfolio-scarce-earnings-sheet', () => ({
  PortfolioScarceEarningsSheet: ({
    initialFetchedAt,
  }: {
    initialFetchedAt?: number;
  }) => {
    sheetSeed.fetchedAt = initialFetchedAt ?? -1;
    return null;
  },
}));

const ALICE = 'alice.testnet';

beforeEach(() => {
  clearOwnerPayoutMarksCacheForTests();
  resetDmReadCursorStore();
  supportBalance.next = Promise.resolve(0n);
  earnings.page = Promise.resolve({ items: [] });
  earnings.totals = Promise.resolve({
    totalYocto: '0',
    salesYocto: '0',
    royaltiesYocto: '0',
  });
  sheetSeed.fetchedAt = -1;
});

afterEach(() => {
  cleanup();
  resetDmReadCursorStore();
  clearOwnerPayoutMarksCacheForTests();
});

describe('owner portfolio Messages badge', () => {
  it('caps the visible count at 9+ and speaks the full count', async () => {
    const times = Array.from(
      { length: 12 },
      (_, index) => `2026-06-01T12:${String(index).padStart(2, '0')}:00.000Z`
    );
    publishDmPeerTimes(ALICE, {
      'alice.testnet::zoe.testnet': times,
    });
    render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
    const messages = await screen.findByRole('button', {
      name: 'Messages, 12 unread',
    });
    expect(messages.textContent).toContain('9+');
    expect(messages.textContent).not.toContain('12');
    expect(
      messages.querySelector('.portfolio-payout-mark-amount--unread')
        ?.textContent
    ).toBe('9+');
  });

  it('shows Boost and Messages before payout amounts resolve', () => {
    supportBalance.next = new Promise<bigint>(() => {});
    render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
    expect(
      screen.getByRole('button', {
        name: 'Boost — lock SOCIAL to grow influence',
      })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Messages' })).toBeTruthy();
    expect(
      screen.queryByRole('status', { name: 'Loading payouts' })
    ).toBeNull();
  });

  it('leaves the Messages mark unlabeled when nothing is unread', async () => {
    render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
    const messages = await screen.findByRole('button', { name: 'Messages' });
    expect(messages.getAttribute('aria-label')).toBe('Messages');
    expect(messages.textContent).not.toContain('9+');
  });

  it('paints the lifetime sales total even when the recent page is shorter', async () => {
    earnings.page = Promise.resolve({
      items: Array.from({ length: 40 }, (_, index) => ({
        key: `sale-${index}`,
        buyerId: 'buyer.testnet',
        paymentYocto: '1000000000000000000000000',
        title: 'Print',
        kind: 'sale' as const,
        blockTimestamp: 1,
        blockHeight: index + 1,
      })),
    });
    earnings.totals = Promise.resolve({
      totalYocto: '41000000000000000000000000',
      salesYocto: '41000000000000000000000000',
      royaltiesYocto: '0',
    });
    render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
    const sales = await screen.findByRole('button', {
      name: '41.00 NEAR from scarce sales',
    });
    expect(sales.textContent).toContain('41.00');
    expect(sales.textContent).not.toContain('40.00');
  });

  it('keeps the lifetime sales total when the recent page fails', async () => {
    earnings.page = Promise.reject(new Error('recent sales unavailable'));
    earnings.totals = Promise.resolve({
      totalYocto: '41000000000000000000000000',
      salesYocto: '41000000000000000000000000',
      royaltiesYocto: '0',
    });
    render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
    const sales = await screen.findByRole('button', {
      name: '41.00 NEAR from scarce sales',
    });
    expect(sales.textContent).toContain('41.00');
    expect(sheetSeed.fetchedAt).toBe(0);
  });

  it('renders when localStorage throws SecurityError', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    try {
      expect(() => resetDmReadCursorStore()).not.toThrow();
      render(<PortfolioOwnerPayoutMarks accountId={ALICE} />);
      const messages = await screen.findByRole('button', { name: 'Messages' });
      expect(messages.getAttribute('aria-label')).toBe('Messages');
    } finally {
      if (descriptor) {
        Object.defineProperty(window, 'localStorage', descriptor);
      }
    }
  });
});
