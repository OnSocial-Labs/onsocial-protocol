import { describe, expect, it } from 'vitest';
import {
  canAttemptPlatformRewardCredit,
  emptyPlatformRewardActionProgress,
  parsePlatformRewardActionProgress,
} from './platform-reward-progress.js';

describe('platform-reward-progress', () => {
  it('parses backend actions payload', () => {
    const parsed = parsePlatformRewardActionProgress({
      actions: {
        profile_created: { count: 1, cap: 1 },
        stand_given: { count: 2, cap: 3 },
      },
    });
    expect(parsed?.profile_created).toEqual({ count: 1, cap: 1 });
    expect(parsed?.stand_given).toEqual({ count: 2, cap: 3 });
    expect(parsed?.daily_active).toEqual({ count: 0, cap: 1 });
  });

  it('blocks profile_created when cap reached', () => {
    const progress = emptyPlatformRewardActionProgress();
    progress.profile_created = { count: 1, cap: 1 };
    expect(canAttemptPlatformRewardCredit('profile_created', progress)).toBe(
      false
    );
    expect(canAttemptPlatformRewardCredit('profile_created', null)).toBe(true);
  });
});
