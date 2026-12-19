// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_PENDING_PLATFORM_REWARDS_KEY,
  enqueuePendingAppPlatformReward,
  readPendingAppPlatformRewards,
} from '@/lib/app-pending-platform-rewards';

describe('pending platform rewards', () => {
  afterEach(() => {
    window.localStorage.removeItem(APP_PENDING_PLATFORM_REWARDS_KEY);
  });

  it('stores a reward until App access can sign it', () => {
    enqueuePendingAppPlatformReward({
      accountId: 'Alice.Testnet',
      action: 'profile_created',
      proof: { txHash: 'tx-1' },
    });

    expect(readPendingAppPlatformRewards()).toEqual([
      {
        accountId: 'alice.testnet',
        action: 'profile_created',
        proof: { txHash: 'tx-1' },
      },
    ]);
  });

  it('replaces the same action instead of stacking duplicates', () => {
    enqueuePendingAppPlatformReward({
      accountId: 'alice.testnet',
      action: 'stand_given',
      targetAccountId: 'bob.testnet',
      proof: { txHash: 'tx-1' },
    });
    enqueuePendingAppPlatformReward({
      accountId: 'alice.testnet',
      action: 'stand_given',
      targetAccountId: 'bob.testnet',
      proof: { txHash: 'tx-2' },
    });

    expect(readPendingAppPlatformRewards()).toHaveLength(1);
    expect(readPendingAppPlatformRewards()[0]?.proof).toEqual({
      txHash: 'tx-2',
    });
  });
});
