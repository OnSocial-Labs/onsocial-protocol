/** @vitest-environment jsdom */
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACK_STACK_HISTORY_KEY,
  consumeBackStackDummyDrop,
  noteGlassSheetHistoryLeave,
  disconnectBackStackHistoryForTests,
  resetBackStackForTests,
  useGlassSheetHistory,
} from './glass-sheet-history.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Host({ open, onClose }: { open: boolean; onClose: () => void }) {
  useGlassSheetHistory(open, onClose);
  return null;
}

function dummyLive(): boolean {
  return Boolean(
    (window.history.state as { osBackStack?: boolean } | null)?.[
      BACK_STACK_HISTORY_KEY
    ]
  );
}

describe('useGlassSheetHistory', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    resetBackStackForTests();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    window.history.replaceState(null, '', '/alice');
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    resetBackStackForTests();
  });

  it('clears a UI dummy drop so the next Back is not swallowed', () => {
    expect(consumeBackStackDummyDrop()).toBe(false);
  });

  it('closes the sheet on Back and keeps the page', () => {
    const onClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    expect(window.location.pathname).toBe('/alice');
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/alice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the sheet underneath when a nested sheet closes on Back', () => {
    const parentClose = vi.fn();
    const childClose = vi.fn();
    function Nested({
      parentOpen,
      childOpen,
    }: {
      parentOpen: boolean;
      childOpen: boolean;
    }) {
      useGlassSheetHistory(parentOpen, parentClose);
      useGlassSheetHistory(childOpen, childClose);
      return null;
    }
    act(() => {
      root.render(<Nested parentOpen childOpen={false} />);
    });
    act(() => {
      root.render(<Nested parentOpen childOpen />);
    });
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/alice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(childClose).toHaveBeenCalledTimes(1);
    expect(parentClose).not.toHaveBeenCalled();
  });

  it('keeps every sheet underneath when the top dummy pops', () => {
    const walletClose = vi.fn();
    const accountClose = vi.fn();
    const editorClose = vi.fn();
    function Stack({
      walletOpen,
      accountOpen,
      editorOpen,
    }: {
      walletOpen: boolean;
      accountOpen: boolean;
      editorOpen: boolean;
    }) {
      useGlassSheetHistory(walletOpen, walletClose);
      useGlassSheetHistory(accountOpen, accountClose);
      useGlassSheetHistory(editorOpen, editorClose);
      return null;
    }
    act(() => {
      root.render(<Stack walletOpen accountOpen editorOpen={false} />);
    });
    act(() => {
      root.render(<Stack walletOpen accountOpen editorOpen />);
    });
    act(() => {
      window.history.replaceState(null, '', '/alice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(editorClose).toHaveBeenCalledTimes(1);
    expect(accountClose).not.toHaveBeenCalled();
    expect(walletClose).not.toHaveBeenCalled();
  });

  it('drops the dummy entry when the sheet closes in place', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const onClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    act(() => {
      root.render(<Host open={false} onClose={onClose} />);
    });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    });
    expect(back).toHaveBeenCalled();
    back.mockRestore();
  });

  it('lets a button leave finish opening its page before dropping history', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const onClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    act(() => {
      noteGlassSheetHistoryLeave();
      root.render(<Host open={false} onClose={onClose} />);
    });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    });
    expect(back).not.toHaveBeenCalled();
    expect(dummyLive()).toBe(false);
    window.history.replaceState(null, '', '/groups');
    expect(window.location.pathname).toBe('/groups');
    back.mockRestore();
  });

  it('lets a sheet link finish opening its page before dropping history', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const onClose = vi.fn();
    const link = document.createElement('a');
    link.href = '/bob';
    link.textContent = 'Bob';
    document.body.append(link);
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    act(() => {
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
      });
      link.addEventListener('click', (event) => event.preventDefault(), {
        once: true,
      });
      link.dispatchEvent(click);
      root.render(<Host open={false} onClose={onClose} />);
    });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    });
    expect(back).not.toHaveBeenCalled();
    expect(dummyLive()).toBe(false);
    window.history.replaceState(null, '', '/bob');
    expect(window.location.pathname).toBe('/bob');
    link.remove();
    back.mockRestore();
  });

  it('does not treat a later link click as a sheet leave after every sheet closed', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const onClose = vi.fn();
    const link = document.createElement('a');
    link.href = '/bob';
    document.body.append(link);
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    act(() => {
      root.render(<Host open={false} onClose={onClose} />);
    });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    });
    window.history.replaceState(null, '', '/alice');
    resetBackStackForTests();
    act(() => {
      link.addEventListener('click', (event) => event.preventDefault(), {
        once: true,
      });
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      );
    });
    const guardClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={guardClose} />);
    });
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/alice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(guardClose).toHaveBeenCalledTimes(1);
    link.remove();
    back.mockRestore();
  });

  it('writes the dummy seat without the patched history method', () => {
    const patched = vi.fn(History.prototype.pushState);
    const original = History.prototype.pushState;
    History.prototype.pushState = patched;
    const onClose = vi.fn();
    try {
      act(() => {
        root.render(<Host open onClose={onClose} />);
      });
      expect(dummyLive()).toBe(true);
      expect(patched).not.toHaveBeenCalled();
    } finally {
      History.prototype.pushState = original;
    }
  });

  it('disconnects the bridge and listeners without touching history', async () => {
    const href = window.location.href;
    const length = window.history.length;
    disconnectBackStackHistoryForTests();
    disconnectBackStackHistoryForTests();
    expect(window.location.href).toBe(href);
    expect(window.history.length).toBe(length);

    const onClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    expect(dummyLive()).toBe(true);
    act(() => {
      window.history.replaceState(null, '', '/alice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the sheet open across a Strict Mode remount', async () => {
    const onClose = vi.fn();
    act(() => {
      root.render(
        <StrictMode>
          <Host open onClose={onClose} />
        </StrictMode>
      );
    });
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 120));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(dummyLive()).toBe(true);
  });
});
