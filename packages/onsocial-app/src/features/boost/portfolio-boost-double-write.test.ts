// @vitest-environment jsdom
import { createElement } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioBoostSheet } from '@/features/boost/portfolio-boost-sheet';
import { useBoostPosition } from '@/features/boost/use-boost-position';

/**
 * Records wallet writes. This is a mock signer, not a chain broadcast:
 * `signAndSendTransaction` stores the call and returns a fake hash.
 */
const signAndSendTransaction = vi.hoisted(() =>
  vi.fn(
    async (_input: {
      actions?: Array<{ params?: { methodName?: string } }>;
    }) => ({
      transaction: { hash: 'a'.repeat(44) },
    })
  )
);

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: 'alice.testnet',
    isConnected: true,
    isLoading: false,
    connect: async () => {},
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => {},
    clearTxResult: () => {},
    trackTransaction: async () => true,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      accountId: 'alice.testnet',
      client: {},
      session: null,
      wallet: { signAndSendTransaction },
    }),
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    refresh: () => {},
    back: () => {},
  }),
  usePathname: () => '/@alice.testnet',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({ children }: { children?: unknown }) => children,
}));

const SOCIAL = 10n ** 18n;
const ALICE = 'alice.testnet';

function yocto(whole: bigint): string {
  return (whole * SOCIAL).toString();
}

let lockedWhole = 0n;
let claimableWhole = 0n;
let canUnlock = false;
let holdSign: Promise<void> | null = null;
let releaseSign: (() => void) | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function accountBody(amount: string) {
  const empty = amount === '0';
  return {
    locked_amount: amount,
    unlock_at: 0,
    lock_months: empty ? 0 : 12,
    effective_boost: empty ? '0' : yocto(300n),
    claimable_rewards: '0',
    boost_seconds: '0',
    rewards_claimed: '0',
  };
}

function lockBody(amount: string) {
  const empty = amount === '0';
  return {
    is_locked: !empty,
    locked_amount: amount,
    lock_months: empty ? 0 : 12,
    unlock_at: 0,
    can_unlock: canUnlock,
    time_remaining_ns: 0,
    bonus_percent: empty ? 0 : 20,
    effective_boost: empty ? '0' : yocto(300n),
    lock_expired: canUnlock,
  };
}

function statsBody() {
  return {
    version: '0.1.0',
    token_id: 'token.onsocial.testnet',
    owner_id: 'onsocial.testnet',
    total_locked: yocto(50_000n),
    total_effective_boost: yocto(50_000n),
    total_boost_seconds: '0',
    total_rewards_released: '0',
    scheduled_pool: yocto(50_000n),
    infra_pool: '0',
    last_release_time: 0,
    active_weekly_rate_bps: 125,
    release_schedule_start_ns: 0,
    initial_weekly_rate_bps: 125,
    rate_step_bps: 0,
    rate_step_interval_months: 0,
    max_weekly_rate_bps: 125,
  };
}

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/token/balance')) {
        return jsonResponse({ balanceYocto: yocto(100n) });
      }
      if (url.includes('/api/boost-network')) {
        return jsonResponse({ boosterCount: 42 });
      }
      if (url.includes('boost-stats')) return jsonResponse(statsBody());
      const amount = lockedWhole === 0n ? '0' : yocto(lockedWhole);
      if (url.includes('boost-lock-status'))
        return jsonResponse(lockBody(amount));
      if (url.includes('boost-rewards-live')) {
        return jsonResponse({
          claimable_rewards: yocto(claimableWhole),
          rewards_per_second: '0',
          as_of_timestamp_ns: 1_700_000_000_000_000,
          effective_boost: '0',
          total_effective_boost: yocto(10_000n),
        });
      }
      if (url.includes('boost-account')) {
        return jsonResponse(accountBody(amount));
      }
      return jsonResponse({});
    })
  );
}

function Harness() {
  const position = useBoostPosition(ALICE, { live: false });
  return createElement(PortfolioBoostSheet, {
    open: true,
    accountId: ALICE,
    position,
    onOpenChange: () => {},
  });
}

function footerButton(name: string | RegExp): HTMLButtonElement {
  const match = screen
    .getAllByRole('button', { name })
    .find((button) => button.classList.contains('os-sheet-action'));
  if (!match) throw new Error(`No footer button named ${String(name)}`);
  return match as HTMLButtonElement;
}

function holdMockSigner() {
  holdSign = new Promise<void>((resolve) => {
    releaseSign = resolve;
  });
  signAndSendTransaction.mockImplementation(async () => {
    await holdSign;
    return { transaction: { hash: 'a'.repeat(44) } };
  });
}

/** Two clicks before React can paint the busy footer. */
async function clickTwiceInSameTurn(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
    button.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function expectOneRecordedWrite(methodName: string) {
  await waitFor(() => {
    expect(signAndSendTransaction.mock.calls.length).toBeGreaterThan(0);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(signAndSendTransaction).toHaveBeenCalledTimes(1);
  expect(signAndSendTransaction.mock.calls[0]?.[0]).toMatchObject({
    actions: [{ params: { methodName } }],
  });
}

async function openLockedSheet() {
  render(createElement(Harness));
  await screen.findByRole('heading', { name: /SOCIAL locked/ });
}

beforeEach(() => {
  lockedWhole = 0n;
  claimableWhole = 0n;
  canUnlock = false;
  holdSign = null;
  releaseSign = null;
  signAndSendTransaction.mockReset();
  signAndSendTransaction.mockImplementation(async () => ({
    transaction: { hash: 'a'.repeat(44) },
  }));
  installFetch();
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    })
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(async () => {
  releaseSign?.();
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  cleanup();
});

describe('person boost sheet same-turn second click', () => {
  it('records one Commit write when Commit is clicked twice in the same turn', async () => {
    render(createElement(Harness));
    await screen.findByRole('heading', { name: 'Lock SOCIAL' });
    await screen.findByText(/available/);
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Amount in SOCIAL' }),
      {
        target: { value: '1' },
      }
    );
    await waitFor(() => {
      expect(footerButton('Commit').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Commit'));
    await expectOneRecordedWrite('ft_transfer_call');
  });

  it('records one Collect write when Collect is clicked twice in the same turn', async () => {
    lockedWhole = 263n;
    claimableWhole = 1n;
    await openLockedSheet();
    await waitFor(() => {
      expect(footerButton('Collect').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Collect'));
    await expectOneRecordedWrite('claim_rewards');
  });

  it('records one Increase write when Increase is clicked twice in the same turn', async () => {
    lockedWhole = 263n;
    await openLockedSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    await screen.findByText('100.00 available');
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Amount in SOCIAL' }),
      {
        target: { value: '1' },
      }
    );
    await waitFor(() => {
      expect(footerButton('Increase').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Increase'));
    await expectOneRecordedWrite('ft_transfer_call');
  });

  it('records one Renew write when Renew is clicked twice in the same turn', async () => {
    lockedWhole = 263n;
    await openLockedSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Renew' }));
    await waitFor(() => {
      expect(footerButton('Renew').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Renew'));
    await expectOneRecordedWrite('renew_lock');
  });

  it('records one Extend write when Extend is clicked twice in the same turn', async () => {
    lockedWhole = 263n;
    await openLockedSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Extend' }));
    fireEvent.click(screen.getByRole('button', { name: /24mo/ }));
    await waitFor(() => {
      expect(footerButton('Extend to 24mo').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Extend to 24mo'));
    await expectOneRecordedWrite('extend_lock');
  });

  it('records one Unlock write when Unlock is clicked twice in the same turn', async () => {
    lockedWhole = 263n;
    canUnlock = true;
    await openLockedSheet();
    await waitFor(() => {
      expect(footerButton('Unlock + collect').disabled).toBe(false);
    });
    holdMockSigner();
    await clickTwiceInSameTurn(footerButton('Unlock + collect'));
    await expectOneRecordedWrite('unlock');
  });
});
