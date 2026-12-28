/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startOsStableScroll } from './os-overlay-scroll-thumb.js';

const frames: FrameRequestCallback[] = [];

function runFrames() {
  while (frames.length > 0) frames.shift()?.(0);
}

function sized(node: HTMLElement, top: number) {
  Object.defineProperty(node, 'clientHeight', { value: 400 });
  Object.defineProperty(node, 'scrollHeight', { value: 2000 });
  node.getBoundingClientRect = vi.fn(
    () => new DOMRect(0, top, 390, 400) as DOMRect
  );
}

function scroller(top: number): HTMLElement {
  const node = document.createElement('main');
  node.className = 'os-app-screen-body';
  node.style.overflowY = 'auto';
  sized(node, top);
  document.body.appendChild(node);
  return node;
}

function thumbs(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('.os-stable-scroll-thumb')
  );
}

let stop = () => {};

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  Object.defineProperty(document.documentElement, 'clientWidth', {
    value: 390,
    configurable: true,
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    value: 844,
    configurable: true,
  });
});

afterEach(() => {
  stop();
  runFrames();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('overlay scroll thumb frame', () => {
  it('follows the scroll and writes nothing when nothing moved', () => {
    const body = scroller(0);
    stop = startOsStableScroll(document);
    runFrames();
    const [thumb] = thumbs();
    expect(thumb?.classList.contains('is-overflow')).toBe(true);
    const firstTop = thumb?.style.top;

    body.scrollTop = 800;
    body.dispatchEvent(new Event('scroll'));
    runFrames();
    expect(thumb?.style.top).not.toBe(firstTop);

    const writes: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) writes.push(record.attributeName ?? '');
    });
    observer.observe(thumb!, { attributes: true });
    body.dispatchEvent(new Event('scroll'));
    runFrames();
    observer
      .takeRecords()
      .forEach((record) => writes.push(record.attributeName ?? ''));
    observer.disconnect();
    expect(writes.filter((name) => name !== 'class')).toEqual([]);
  });

  it('re-measures only the scroller that moved', () => {
    const moved = scroller(0);
    const still = scroller(420);
    stop = startOsStableScroll(document);
    runFrames();
    vi.mocked(moved.getBoundingClientRect).mockClear();
    vi.mocked(still.getBoundingClientRect).mockClear();

    moved.scrollTop = 300;
    moved.dispatchEvent(new Event('scroll'));
    runFrames();

    expect(moved.getBoundingClientRect).toHaveBeenCalled();
    expect(still.getBoundingClientRect).not.toHaveBeenCalled();
  });

  it('removes the thumb when its scroller leaves the page', async () => {
    const body = scroller(0);
    stop = startOsStableScroll(document);
    runFrames();
    expect(thumbs()).toHaveLength(1);

    body.remove();
    await Promise.resolve();
    runFrames();
    expect(thumbs()).toHaveLength(0);
  });

  it('removes the thumb when the scroller class is gone before removal', async () => {
    const body = scroller(0);
    stop = startOsStableScroll(document);
    runFrames();
    expect(thumbs()).toHaveLength(1);

    body.classList.remove('os-stable-scroll', 'os-app-screen-body');
    body.remove();
    await Promise.resolve();
    runFrames();
    expect(thumbs()).toHaveLength(0);
  });

  it('removes the thumb when a parent leaves after the scroller class is gone', async () => {
    const wrap = document.createElement('div');
    document.body.appendChild(wrap);
    const body = document.createElement('main');
    body.className = 'os-app-screen-body';
    body.style.overflowY = 'auto';
    sized(body, 0);
    wrap.appendChild(body);
    stop = startOsStableScroll(document);
    runFrames();
    expect(thumbs()).toHaveLength(1);

    body.classList.remove('os-stable-scroll', 'os-app-screen-body');
    wrap.remove();
    await Promise.resolve();
    runFrames();
    expect(thumbs()).toHaveLength(0);
  });
});
