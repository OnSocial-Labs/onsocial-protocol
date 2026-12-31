import { describe, expect, it } from 'vitest';
import {
  dmDayRuleIsCovered,
  dmDayStickShift,
  dmStuckDayKey,
} from './dm-thread-day';

describe('dm thread day', () => {
  it('keeps the day whose label has reached the top', () => {
    expect(
      dmStuckDayKey(
        [
          { day: '2026-06-01', top: -40 },
          { day: '2026-06-01', top: -10 },
          { day: '2026-06-02', top: 24 },
        ],
        0
      )
    ).toBe('2026-06-01');
  });

  it('replaces that day when the next label reaches the top', () => {
    expect(
      dmStuckDayKey(
        [
          { day: '2026-06-01', top: -80 },
          { day: '2026-06-02', top: 0 },
          { day: '2026-06-02', top: 36 },
        ],
        0
      )
    ).toBe('2026-06-02');
  });

  it('covers the in-flow label once it meets the stick line', () => {
    expect(dmDayRuleIsCovered(0, 0)).toBe(true);
    expect(dmDayRuleIsCovered(18, 0)).toBe(false);
    expect(dmDayRuleIsCovered(null, 0)).toBe(false);
  });

  it('pushes the stuck pill up as the next day pill arrives', () => {
    expect(
      dmDayStickShift({
        stuckBottom: 24,
        gap: 12,
        nextRuleTop: 48,
      })
    ).toBe(0);
    expect(
      dmDayStickShift({
        stuckBottom: 24,
        gap: 12,
        nextRuleTop: 30,
      })
    ).toBe(-6);
    expect(
      dmDayStickShift({
        stuckBottom: 24,
        gap: 12,
        nextRuleTop: 0,
      })
    ).toBe(-36);
    expect(
      dmDayStickShift({
        stuckBottom: 24,
        gap: 12,
        nextRuleTop: null,
      })
    ).toBe(0);
  });
});
