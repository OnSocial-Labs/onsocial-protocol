// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STEP_BACK_ARM_MS,
  standingStepBackAriaLabel,
  useStepBackArm,
} from '@/hooks/use-step-back-arm';

describe('useStepBackArm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('arms on demand and clears after the delist window', () => {
    const { result } = renderHook(() => useStepBackArm(true));

    act(() => {
      result.current.armStepBack();
    });
    expect(result.current.armedStepBack).toBe(true);

    act(() => {
      vi.advanceTimersByTime(STEP_BACK_ARM_MS);
    });
    expect(result.current.armedStepBack).toBe(false);
  });

  it('clears when standing ends', () => {
    const { result, rerender } = renderHook(
      ({ active }) => useStepBackArm(active),
      { initialProps: { active: true } }
    );

    act(() => {
      result.current.armStepBack();
    });
    expect(result.current.armedStepBack).toBe(true);

    rerender({ active: false });
    expect(result.current.armedStepBack).toBe(false);
  });
});

describe('standingStepBackAriaLabel', () => {
  it('names stand vs arm vs confirm', () => {
    expect(standingStepBackAriaLabel('Alice', false, false)).toBe(
      'Stand with Alice'
    );
    expect(standingStepBackAriaLabel('Alice', true, false)).toBe(
      'Step back from Alice'
    );
    expect(standingStepBackAriaLabel('Alice', true, true)).toBe(
      'Confirm step back from Alice'
    );
  });
});