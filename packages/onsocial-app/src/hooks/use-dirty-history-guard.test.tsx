/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACK_STACK_HISTORY_KEY,
  resetBackStackForTests,
  useGlassSheetHistory,
} from '@onsocial/ui';
import { useDirtyHistoryGuard } from './use-dirty-history-guard';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Guard({
  active,
  onLeaveAttempt,
}: {
  active: boolean;
  onLeaveAttempt: () => void;
}) {
  useDirtyHistoryGuard(active, onLeaveAttempt);
  return null;
}

function dummyLive(): boolean {
  return Boolean(
    (window.history.state as { osBackStack?: boolean } | null)?.[
      BACK_STACK_HISTORY_KEY
    ]
  );
}

describe('useDirtyHistoryGuard', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    resetBackStackForTests();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    window.history.replaceState(null, '', '/groups/create');
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    resetBackStackForTests();
  });

  it('asks to leave when browser Back pops the dirty guard', () => {
    const onLeaveAttempt = vi.fn();
    act(() => {
      root.render(<Guard active onLeaveAttempt={onLeaveAttempt} />);
    });
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/groups/create');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onLeaveAttempt).toHaveBeenCalledTimes(1);
    expect(dummyLive()).toBe(true);
  });

  it('still asks to leave after a same-origin link click with no sheet open', () => {
    const onLeaveAttempt = vi.fn();
    const link = document.createElement('a');
    link.href = '/groups';
    document.body.append(link);
    act(() => {
      link.addEventListener('click', (event) => event.preventDefault(), {
        once: true,
      });
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      );
    });
    act(() => {
      root.render(<Guard active onLeaveAttempt={onLeaveAttempt} />);
    });
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/groups/create');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onLeaveAttempt).toHaveBeenCalledTimes(1);
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/groups/create');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onLeaveAttempt).toHaveBeenCalledTimes(2);
    link.remove();
  });

  it('lets a sheet dummy close first', () => {
    const onLeaveAttempt = vi.fn();
    const onSheetClose = vi.fn();
    function Stack() {
      useDirtyHistoryGuard(true, onLeaveAttempt);
      useGlassSheetHistory(true, onSheetClose);
      return null;
    }
    act(() => {
      root.render(<Stack />);
    });
    act(() => {
      window.history.replaceState(null, '', '/groups/create');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onSheetClose).toHaveBeenCalledTimes(1);
    expect(onLeaveAttempt).not.toHaveBeenCalled();
  });
});
