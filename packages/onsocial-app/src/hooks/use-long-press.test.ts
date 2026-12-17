import { describe, expect, it } from 'vitest';
import {
  LONG_PRESS_MS,
  LONG_PRESS_MOVE_PX,
  longPressReleaseFires,
} from '@/hooks/use-long-press';

describe('long-press constants', () => {
  it('holds long enough to stay clear of a normal tap', () => {
    expect(LONG_PRESS_MS).toBeGreaterThanOrEqual(400);
    expect(LONG_PRESS_MS).toBeLessThanOrEqual(600);
  });

  it('cancels when the finger slides off the face', () => {
    expect(LONG_PRESS_MOVE_PX).toBeGreaterThanOrEqual(8);
    expect(LONG_PRESS_MOVE_PX).toBeLessThanOrEqual(16);
  });

  it('still opens the peek when pointerup beats a late timer', () => {
    expect(
      longPressReleaseFires({
        alreadyFired: false,
        timerPending: true,
        heldMs: LONG_PRESS_MS,
      })
    ).toBe(true);
    expect(
      longPressReleaseFires({
        alreadyFired: false,
        timerPending: true,
        heldMs: LONG_PRESS_MS - 1,
      })
    ).toBe(false);
    expect(
      longPressReleaseFires({
        alreadyFired: true,
        timerPending: false,
        heldMs: LONG_PRESS_MS + 40,
      })
    ).toBe(false);
  });
});
