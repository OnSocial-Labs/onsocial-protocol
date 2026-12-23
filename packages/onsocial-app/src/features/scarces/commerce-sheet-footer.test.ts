// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  commerceFooterStatesEqual,
  useSyncCommerceSheetFooter,
  type CommerceSheetFooterState,
} from './commerce-sheet-footer';

function footer(
  patch: Partial<CommerceSheetFooterState> = {}
): CommerceSheetFooterState {
  return {
    visible: true,
    primaryLabel: 'Settle auction',
    primaryPendingLabel: 'Settling…',
    canSubmit: true,
    pending: false,
    primaryType: 'button',
    ...patch,
  };
}

describe('useSyncCommerceSheetFooter', () => {
  it('runs the newest handlers when only the handlers changed', () => {
    const onChange = vi.fn();
    const first = vi.fn();
    const next = vi.fn();
    const firstSecondary = vi.fn();
    const nextSecondary = vi.fn();
    const { rerender } = renderHook(
      ({ state }: { state: CommerceSheetFooterState }) =>
        useSyncCommerceSheetFooter(state, onChange),
      {
        initialProps: {
          state: footer({
            onPrimaryClick: first,
            secondary: { label: 'Buy now', onClick: firstSecondary },
          }),
        },
      }
    );
    rerender({
      state: footer({
        onPrimaryClick: next,
        secondary: { label: 'Buy now', onClick: nextSecondary },
      }),
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    const held = onChange.mock.calls[0]![0] as CommerceSheetFooterState;
    held.onPrimaryClick?.();
    held.secondary?.onClick();
    expect(first).not.toHaveBeenCalled();
    expect(firstSecondary).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(nextSecondary).toHaveBeenCalledTimes(1);
  });

  it('sends a new footer when the labels change, and null on unmount', () => {
    const onChange = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ state }: { state: CommerceSheetFooterState }) =>
        useSyncCommerceSheetFooter(state, onChange),
      { initialProps: { state: footer() } }
    );
    rerender({ state: footer({ primaryLabel: 'Collect' }) });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1]![0]).toMatchObject({
      primaryLabel: 'Collect',
    });
    unmount();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('commerceFooterStatesEqual', () => {
  it('ignores handler identity but not whether a handler exists', () => {
    expect(
      commerceFooterStatesEqual(
        footer({ onPrimaryClick: () => {} }),
        footer({ onPrimaryClick: () => {} })
      )
    ).toBe(true);
    expect(
      commerceFooterStatesEqual(footer(), footer({ onPrimaryClick: () => {} }))
    ).toBe(false);
  });
});
