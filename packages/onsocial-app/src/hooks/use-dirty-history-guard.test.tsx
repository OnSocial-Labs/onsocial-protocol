/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DIRTY_HISTORY_GUARD_KEY,
  useDirtyHistoryGuard,
} from './use-dirty-history-guard';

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

describe('useDirtyHistoryGuard', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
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
  });

  it('asks to leave when browser Back pops the dirty guard', () => {
    const onLeaveAttempt = vi.fn();
    act(() => {
      root.render(<Guard active onLeaveAttempt={onLeaveAttempt} />);
    });
    expect(
      (window.history.state as { osDirtyLeaveGuard?: boolean })[
        DIRTY_HISTORY_GUARD_KEY
      ]
    ).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/groups/create');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onLeaveAttempt).toHaveBeenCalledTimes(1);
    expect(
      (window.history.state as { osDirtyLeaveGuard?: boolean })[
        DIRTY_HISTORY_GUARD_KEY
      ]
    ).toBe(true);
  });

  it('lets a sheet dummy close first', () => {
    const onLeaveAttempt = vi.fn();
    act(() => {
      root.render(<Guard active onLeaveAttempt={onLeaveAttempt} />);
    });
    act(() => {
      window.history.replaceState(
        { osGlassSheetHistory: 'sheet-discard' },
        '',
        '/groups/create'
      );
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onLeaveAttempt).not.toHaveBeenCalled();
  });
});
