// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_PENDING_PLATFORM_REWARDS_KEY,
  readPendingAppPlatformRewards,
} from '@/lib/app-pending-platform-rewards';
import {
  creditAppPlatformReward,
  creditAppPlatformSocialReward,
  flushPendingAppPlatformRewards,
} from '@/lib/app-platform-rewards';

const creditPlatformReward = vi.hoisted(() => vi.fn());
const creditPlatformRewardSafe = vi.hoisted(() => vi.fn());
const creditPlatformSocialReward = vi.hoisted(() => vi.fn());
const restoreAppSocialSession = vi.hoisted(() => vi.fn());
const getCachedAppSocialSession = vi.hoisted(() => vi.fn());
const setCachedAppSocialSession = vi.hoisted(() => vi.fn());

vi.mock('@onsocial/sdk', async () => {
  const actual =
    await vi.importActual<typeof import('@onsocial/sdk')>('@onsocial/sdk');
  return {
    ...actual,
    creditPlatformReward,
    creditPlatformRewardSafe,
    creditPlatformSocialReward,
  };
});

vi.mock('@/lib/app-social-session', () => ({
  restoreAppSocialSession,
}));

vi.mock('@/lib/app-social-session-cache', () => ({
  getCachedAppSocialSession,
  setCachedAppSocialSession,
}));

describe('app platform rewards', () => {
  afterEach(() => {
    window.localStorage.removeItem(APP_PENDING_PLATFORM_REWARDS_KEY);
    vi.clearAllMocks();
  });

  it('queues a social credit when App access is missing', () => {
    creditAppPlatformSocialReward({
      accountId: 'alice.testnet',
      action: 'profile_created',
      proof: { txHash: 'tx-1' },
      session: null,
    });

    expect(creditPlatformSocialReward).not.toHaveBeenCalled();
    expect(readPendingAppPlatformRewards().map((item) => item.action)).toEqual([
      'profile_created',
      'daily_active',
    ]);
  });

  it('credits immediately when a session is present', () => {
    const session = { key: { sign: vi.fn() } };
    creditAppPlatformReward({
      accountId: 'alice.testnet',
      action: 'mutual_stand_created',
      targetAccountId: 'bob.testnet',
      proof: { txHash: 'tx-1' },
      session: session as never,
    });

    expect(creditPlatformRewardSafe).toHaveBeenCalledTimes(1);
    expect(readPendingAppPlatformRewards()).toEqual([]);
  });

  it('flushes queued credits once the session is ready', async () => {
    creditAppPlatformReward({
      accountId: 'alice.testnet',
      action: 'profile_created',
      proof: { txHash: 'tx-1' },
      session: null,
    });
    getCachedAppSocialSession.mockReturnValue({ key: { sign: vi.fn() } });
    creditPlatformReward.mockResolvedValue(undefined);

    await expect(flushPendingAppPlatformRewards('alice.testnet')).resolves.toBe(
      true
    );
    expect(creditPlatformReward).toHaveBeenCalledTimes(1);
    expect(readPendingAppPlatformRewards()).toEqual([]);
  });
});
