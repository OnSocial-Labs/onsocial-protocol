import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockViewContract = vi.fn();

const testConfig = vi.hoisted(() => ({
  appId: 'onsocial_telegram',
  portalRewardsAppId: 'onsocial_portal',
  rewards: {
    messageReward: 0.1,
    dailyCap: 1,
  },
}));

vi.mock('../../src/config/index.js', () => ({
  config: testConfig,
}));

vi.mock('../../src/services/near.js', () => ({
  viewContract: (...args: unknown[]) => mockViewContract(...args),
}));

import { getAppConfig } from '../../src/bot/appConfig.js';
import {
  getAppRewardYoctoConfig,
  pendingMessageExceedsDailyCap,
  socialDecimalToYocto,
} from '../../src/services/app-reward-limits.js';

const REWARD_001 = socialDecimalToYocto('0.01');
const CAP_07 = socialDecimalToYocto('0.7');
const REWARD_01 = socialDecimalToYocto('0.1');
const CAP_1 = socialDecimalToYocto(1);

function chainConfig(reward: bigint, cap: bigint) {
  return {
    label: 'OnSocial Telegram',
    reward_per_action: reward.toString(),
    daily_cap: cap.toString(),
    active: true,
  };
}

describe('pendingMessageExceedsDailyCap', () => {
  it('allows the 70th message and blocks the 71st for reward 0.01 / cap 0.7', () => {
    expect(pendingMessageExceedsDailyCap(69, REWARD_001, CAP_07)).toBe(false);
    expect(pendingMessageExceedsDailyCap(70, REWARD_001, CAP_07)).toBe(true);
  });

  it('allows the 10th message and blocks the 11th for reward 0.1 / cap 1', () => {
    expect(pendingMessageExceedsDailyCap(9, REWARD_01, CAP_1)).toBe(false);
    expect(pendingMessageExceedsDailyCap(10, REWARD_01, CAP_1)).toBe(true);
  });
});

describe('pending daily cap config', () => {
  let now = 1_700_000_000_000;

  beforeEach(() => {
    now += 6 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    mockViewContract.mockReset();
    testConfig.rewards.messageReward = 0.1;
    testConfig.rewards.dailyCap = 1;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses on-chain yocto for 0.01 / 0.7 and keeps the display strings', async () => {
    mockViewContract.mockResolvedValue(chainConfig(REWARD_001, CAP_07));

    const yocto = await getAppRewardYoctoConfig(testConfig.appId);
    const display = await getAppConfig();

    expect(yocto.envFallback).toBe(false);
    expect(yocto.rewardPerActionYocto).toBe(REWARD_001);
    expect(yocto.dailyCapYocto).toBe(CAP_07);
    expect(display.messageReward).toBe('0.01');
    expect(display.dailyCap).toBe(0.7);
    expect(
      pendingMessageExceedsDailyCap(
        69,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(false);
    expect(
      pendingMessageExceedsDailyCap(
        70,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(true);
  });

  it('uses on-chain yocto for 0.1 / 1 and keeps the display strings', async () => {
    mockViewContract.mockResolvedValue(chainConfig(REWARD_01, CAP_1));

    const display = await getAppConfig();

    expect(display.messageReward).toBe('0.1');
    expect(display.dailyCap).toBe(1);
    expect(
      pendingMessageExceedsDailyCap(
        9,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(false);
    expect(
      pendingMessageExceedsDailyCap(
        10,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(true);
  });

  it('uses socialDecimalToYocto of the env fallback when chain config is missing', async () => {
    testConfig.rewards.messageReward = 0.01;
    testConfig.rewards.dailyCap = 0.7;
    mockViewContract.mockResolvedValue(null);

    const yocto = await getAppRewardYoctoConfig(testConfig.appId);
    const display = await getAppConfig();

    expect(yocto.envFallback).toBe(true);
    expect(yocto.rewardPerActionYocto).toBe(
      socialDecimalToYocto(testConfig.rewards.messageReward)
    );
    expect(yocto.dailyCapYocto).toBe(
      socialDecimalToYocto(testConfig.rewards.dailyCap)
    );
    expect(display.messageReward).toBe('0.01');
    expect(display.dailyCap).toBe(0.7);
    expect(
      pendingMessageExceedsDailyCap(
        69,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(false);
    expect(
      pendingMessageExceedsDailyCap(
        70,
        display.rewardPerActionYocto,
        display.dailyCapYocto
      )
    ).toBe(true);
  });
});
