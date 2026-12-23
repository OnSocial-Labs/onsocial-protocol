/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useUnloadGuard } from './discard-confirm.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Guard({ active }: { active: boolean }) {
  useUnloadGuard(active);
  return null;
}

function unloadBlocked(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('useUnloadGuard', () => {
  let host: HTMLDivElement;
  let view: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    view = createRoot(host);
  });

  afterEach(() => {
    act(() => view.unmount());
    host.remove();
  });

  it('asks before unload only while active', () => {
    act(() => view.render(<Guard active={false} />));
    expect(unloadBlocked()).toBe(false);

    act(() => view.render(<Guard active />));
    expect(unloadBlocked()).toBe(true);

    act(() => view.render(<Guard active={false} />));
    expect(unloadBlocked()).toBe(false);
  });

  it('lets the page go once the form unmounts', () => {
    act(() => view.render(<Guard active />));
    act(() => view.unmount());
    view = createRoot(host);
    expect(unloadBlocked()).toBe(false);
  });
});
