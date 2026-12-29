/** @vitest-environment jsdom */
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGlassSheetHistory } from './glass-sheet-history.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Host({ open, onClose }: { open: boolean; onClose: () => void }) {
  useGlassSheetHistory(open, onClose);
  return null;
}

describe('useGlassSheetHistory', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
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
  });

  it('closes the sheet on Back and keeps the page', () => {
    const onClose = vi.fn();
    act(() => {
      root.render(<Host open onClose={onClose} />);
    });
    expect(window.location.pathname).toBe('/alice');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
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
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(back).toHaveBeenCalled();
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
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(back).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/bob');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/bob');
    link.remove();
    back.mockRestore();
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
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(
      (window.history.state as { osGlassSheetHistory?: string })
        .osGlassSheetHistory
    ).toBeTruthy();
  });
});
