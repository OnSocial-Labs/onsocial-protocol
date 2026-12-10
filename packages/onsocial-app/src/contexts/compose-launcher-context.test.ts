// @vitest-environment jsdom
import { createElement, useState, type ReactNode } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ComposeLauncherProvider,
  useClaimDropSheetCompose,
  useComposeLauncher,
} from '@/contexts/compose-launcher-context';

function wrapper({ children }: { children: ReactNode }) {
  return createElement(ComposeLauncherProvider, null, children);
}

describe('useClaimDropSheetCompose', () => {
  it('does not re-enter setState on every parent render when inactive', () => {
    let renders = 0;
    function Probe({ tick }: { tick: number }) {
      renders += 1;
      useClaimDropSheetCompose(false, null);
      return createElement('span', null, `t${tick}`);
    }
    function Host() {
      const [tick, setTick] = useState(0);
      return createElement(
        ComposeLauncherProvider,
        null,
        createElement(
          'button',
          { type: 'button', onClick: () => setTick((n) => n + 1) },
          'bump'
        ),
        createElement(Probe, { tick })
      );
    }
    render(createElement(Host));
    const afterMount = renders;
    act(() => {
      screen.getByRole('button', { name: 'bump' }).click();
    });
    act(() => {
      screen.getByRole('button', { name: 'bump' }).click();
    });
    act(() => {
      screen.getByRole('button', { name: 'bump' }).click();
    });
    // Probe re-renders with the host; must not spiral from claim/pop setState.
    expect(renders).toBe(afterMount + 3);
  });

  it('claims blank once while active, and settles across re-renders', () => {
    const { result, rerender } = renderHook(
      ({
        active,
        entry,
      }: {
        active: boolean;
        entry: { action: () => void; kind: 'mint' } | null;
      }) => {
        useClaimDropSheetCompose(active, entry);
        return useComposeLauncher();
      },
      {
        wrapper,
        initialProps: {
          active: true,
          entry: null as { action: () => void; kind: 'mint' } | null,
        },
      }
    );
    expect(result.current).toBeNull();

    const action = vi.fn();
    rerender({ active: true, entry: { action, kind: 'mint' } });
    expect(result.current?.type).toBe('action');
    if (result.current?.type === 'action') {
      expect(result.current.entry.kind).toBe('mint');
    }

    rerender({ active: true, entry: { action, kind: 'mint' } });
    rerender({ active: true, entry: { action: vi.fn(), kind: 'mint' } });
    expect(result.current?.type).toBe('action');

    rerender({ active: false, entry: { action, kind: 'mint' } });
    expect(result.current).toBeNull();
  });
});
