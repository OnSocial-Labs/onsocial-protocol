/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { findFeedWindowScrollRoot } from './use-feed-window';

function mountScroller(overflowY: string): {
  host: HTMLElement;
  scroller: HTMLElement;
} {
  const scroller = document.createElement('main');
  scroller.className = 'os-app-screen-body';
  scroller.style.overflowY = overflowY;
  Object.defineProperty(scroller, 'clientHeight', {
    configurable: true,
    value: 400,
  });
  Object.defineProperty(scroller, 'scrollHeight', {
    configurable: true,
    value: 2400,
  });
  const host = document.createElement('div');
  host.className = 'home-feed-list';
  scroller.appendChild(host);
  document.body.appendChild(scroller);
  return { host, scroller };
}

describe('findFeedWindowScrollRoot', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('finds the overflow scroller above the list', () => {
    const { host, scroller } = mountScroller('auto');
    expect(findFeedWindowScrollRoot(host)).toBe(scroller);
  });

  it('keeps the same scroller after a sheet lock hides overflow', () => {
    const { host, scroller } = mountScroller('auto');
    scroller.style.overflow = 'hidden';
    expect(findFeedWindowScrollRoot(host)).toBe(scroller);
  });

  it('does not treat a clipped box that does not overflow as the scroller', () => {
    const { host, scroller } = mountScroller('hidden');
    Object.defineProperty(scroller, 'scrollHeight', {
      configurable: true,
      value: 400,
    });
    expect(findFeedWindowScrollRoot(host)).toBeNull();
  });
});
