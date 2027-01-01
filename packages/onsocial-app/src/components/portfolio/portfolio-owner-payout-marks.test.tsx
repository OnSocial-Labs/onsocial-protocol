/** @vitest-environment jsdom */

import { useCallback, useSyncExternalStore } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioOwnerPayoutMarks } from '@/components/portfolio/portfolio-owner-payout-marks';
import {
  publishDmPeerTimes,
  resetDmReadCursorStore,
} from '@/features/messages/dm-read-cursor';
import {
  clearOwnerPayoutMarksCacheForTests,
  peekOwnerPayoutMarks,
  subscribeOwnerPayoutMarks,
} from '@/lib/owner-payout-marks-cache';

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

const boostPosition = vi.hoisted(() => ({
  loaded: true,
  lockedYocto: 0n,
}));

vi.mock('@/features/boost/use-boost-position', () => ({
  useBoostPosition: () => ({
    loaded: boostPosition.loaded,
    status: boostPosition.loaded ? 'ready' : 'loading',
    hasPosition: boostPosition.lockedYocto > 0n,
    lockedYocto: boostPosition.lockedYocto,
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
  calls: 0,
}));

vi.mock('@/lib/social-spend-profile', () => ({
  fetchProfileSupportBalanceYocto: () => {
    supportBalance.calls += 1;
    return supportBalance.next;
  },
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

vi.mock('@/components/portfolio/portfolio-listing-actions-sheet', async () => {
  const actual = await vi.importActual<
    typeof import('@/components/portfolio/portfolio-listing-actions-sheet')
  >('@/components/portfolio/portfolio-listing-actions-sheet');
  return {
    ...actual,
    PortfolioListingActionsSheet: () => null,
  };
});

vi.mock('@/components/portfolio/portfolio-support-collect-info-sheet', () => ({
  PortfolioSupportCollectInfoSheet: () => null,
}));

const ALICE = 'alice.testnet';

beforeEach(() => {
  clearOwnerPayoutMarksCacheForTests();
  resetDmReadCursorStore();
  supportBalance.next = Promise.resolve(0n);
  supportBalance.calls = 0;
  earnings.page = Promise.resolve({ items: [] });
  earnings.totals = Promise.resolve({
    totalYocto: '0',
    salesYocto: '0',
    royaltiesYocto: '0',
  });
  sheetSeed.fetchedAt = -1;
  boostPosition.loaded = true;
  boostPosition.lockedYocto = 0n;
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

  it('paints gift, sales, and listings from the first seed', () => {
    supportBalance.next = new Promise<bigint>(() => {});
    earnings.totals = new Promise(() => {});
    render(
      <PortfolioOwnerPayoutMarks
        accountId={ALICE}
        initialMarks={{
          accountId: ALICE,
          claimableYocto: '8310000000000000000',
          salesYocto: '101000000000000000000000000',
          salesKindSalesYocto: '101000000000000000000000000',
          salesKindRoyaltiesYocto: '0',
          salesItems: [],
          salesHasMore: false,
          salesFetchedAt: 1,
          listingActions: [
            {
              id: 'listing-1',
              kind: 'delist',
              title: 'Print',
              sellerId: ALICE,
              priceNear: '1',
              bidCount: 0,
              expiresAtNs: null,
              ended: false,
            },
          ],
          listingsFetchedAt: 1,
          listingsLoaded: true,
          listingsFailed: false,
          boostLockedYocto: '0',
        }}
      />
    );
    expect(
      screen.getByRole('button', { name: '8.31 SOCIAL ready to collect' })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '101.00 NEAR from scarce sales' })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '1 listing needs attention — open' })
    ).toBeTruthy();
  });

  it('paints a seeded Boost amount before the live Boost read settles', () => {
    boostPosition.loaded = false;
    render(
      <PortfolioOwnerPayoutMarks
        accountId={ALICE}
        initialMarks={{
          accountId: ALICE,
          claimableYocto: '0',
          salesYocto: '0',
          salesKindSalesYocto: '0',
          salesKindRoyaltiesYocto: '0',
          salesItems: [],
          salesHasMore: false,
          salesFetchedAt: 0,
          listingActions: [],
          listingsFetchedAt: 0,
          listingsLoaded: true,
          listingsFailed: false,
          boostLockedYocto: '100000000000000000000',
        }}
      />
    );
    expect(
      screen.getByRole('button', {
        name: '100.00 SOCIAL boosting — manage',
      })
    ).toBeTruthy();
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

  it('does not refetch in a loop when live cache snapshots arrive after a failed support read', async () => {
    boostPosition.loaded = false;
    supportBalance.next = Promise.reject(new Error('502 Bad Gateway'));

    function LiveCoverWrapper() {
      const subscribe = useCallback(
        (listener: () => void) => subscribeOwnerPayoutMarks(ALICE, listener),
        []
      );
      const snapshot = useSyncExternalStore(
        subscribe,
        () => peekOwnerPayoutMarks(ALICE) ?? null,
        () => null
      );
      return (
        <PortfolioOwnerPayoutMarks accountId={ALICE} initialMarks={snapshot} />
      );
    }

    render(<LiveCoverWrapper />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(supportBalance.calls).toBe(1);
  });
});
