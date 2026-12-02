import { describe, expect, it } from 'vitest';
import { LONG_PRESS_MS, LONG_PRESS_MOVE_PX } from '@/hooks/use-long-press';

describe('long-press constants', () => {
  it('holds long enough to stay clear of a normal tap', () => {
    expect(LONG_PRESS_MS).toBeGreaterThanOrEqual(400);
    expect(LONG_PRESS_MS).toBeLessThanOrEqual(600);
  });

  it('cancels when the finger slides off the face', () => {
    expect(LONG_PRESS_MOVE_PX).toBeGreaterThanOrEqual(8);
    expect(LONG_PRESS_MOVE_PX).toBeLessThanOrEqual(16);
  });
});
