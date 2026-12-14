import { describe, expect, it } from 'vitest';
import {
  canRefreshMovingBoard,
  MOVING_STRIP_EMPTY_HOLD_POLLS,
} from './discover-moving-live';

describe('canRefreshMovingBoard', () => {
  it('waits when offline, hidden, inactive, or a fetch is already in flight', () => {
    expect(canRefreshMovingBoard({ hidden: false, inFlight: false })).toBe(
      true
    );
    expect(canRefreshMovingBoard({ hidden: true, inFlight: false })).toBe(
      false
    );
    expect(canRefreshMovingBoard({ hidden: false, inFlight: true })).toBe(
      false
    );
    expect(
      canRefreshMovingBoard({ hidden: false, inFlight: false, active: false })
    ).toBe(false);
    expect(
      canRefreshMovingBoard({ hidden: false, inFlight: false, active: true })
    ).toBe(true);
    expect(
      canRefreshMovingBoard({ hidden: false, inFlight: false, online: false })
    ).toBe(false);
    expect(
      canRefreshMovingBoard({ hidden: false, inFlight: false, online: true })
    ).toBe(true);
  });
});

describe('MOVING_STRIP_EMPTY_HOLD_POLLS', () => {
  it('holds one empty soft poll before clearing a strip', () => {
    expect(MOVING_STRIP_EMPTY_HOLD_POLLS).toBe(2);
  });
});
