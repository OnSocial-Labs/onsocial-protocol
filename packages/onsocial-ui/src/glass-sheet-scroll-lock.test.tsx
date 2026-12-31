/** @vitest-environment jsdom */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlassSheet } from './glass-sheet.js';
import { useScrollLock } from './use-scroll-lock.js';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function phoneMatchMedia(query: string) {
  return {
    matches: query.includes('767'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
    onchange: null,
  };
}

function desktopMatchMedia(query: string) {
  return {
    matches: !query.includes('767'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
    onchange: null,
  };
}

function Sheet({
  open,
  label,
  sizing,
  lockScroll,
}: {
  open: boolean;
  label: string;
  sizing?: 'hug' | 'full' | 'band';
  lockScroll?: boolean;
}) {
  return (
    <GlassSheet
      open={open}
      onClose={() => {}}
      ariaLabelledBy={label}
      sizing={sizing}
      lockScroll={lockScroll}
    >
      {label}
    </GlassSheet>
  );
}

/** Parent holds the page the way the portfolio drawer does (`open || closing`). */
function ParentAndChild({ childOpen }: { childOpen: boolean }) {
  useScrollLock(true);
  return <Sheet open={childOpen} label="child" />;
}

/**
 * DAO boost and the other `open={sheetOpen}` sheets: GlassSheet's `open`
 * drops when close starts, and the caller holds `open || closing`.
 */
function ExitHoldSheet({
  open,
  closing,
  allowed = true,
}: {
  open: boolean;
  closing: boolean;
  allowed?: boolean;
}) {
  useScrollLock(open || closing);
  return <Sheet open={open && !closing && allowed} label="dao-boost" />;
}

function Pair({ inner }: { inner: boolean }) {
  return (
    <>
      <Sheet open label="outer" />
      {inner ? <Sheet open label="inner" /> : null}
    </>
  );
}

describe('GlassSheet desktop scroll lock', () => {
  let view: Root;
  let host: HTMLDivElement;
  let scroller: HTMLElement;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(desktopMatchMedia));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    scroller = document.createElement('main');
    scroller.className = 'os-app-screen-body';
    scroller.style.overflow = 'auto';
    document.body.appendChild(scroller);
    host = document.createElement('div');
    document.body.appendChild(host);
    view = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      view.unmount();
    });
    host.remove();
    document.body.replaceChildren();
    document.documentElement.style.overflow = '';
    vi.unstubAllGlobals();
  });

  function render(node: ReactNode) {
    act(() => {
      view.render(node);
    });
  }

  it('locks the page scroller when the viewport is wider than 767px', () => {
    render(<Sheet open label="members" />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    expect(document.documentElement.style.overflow).toBe('');
    const event = new WheelEvent('wheel', { deltaY: 120, cancelable: true });
    scroller.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('keeps the parent lock when the nested sheet closes', () => {
    render(<Pair inner />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    render(<Pair inner={false} />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    render(null);
    expect(scroller.dataset.scrollLocked).toBeUndefined();
  });

  it('puts the lock back when the scroller is replaced under a parent sheet', () => {
    render(<Pair inner />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    scroller.remove();
    const next = document.createElement('main');
    next.className = 'os-app-screen-body';
    document.body.appendChild(next);
    render(<Pair inner={false} />);
    expect(next.dataset.scrollLocked).toBe('true');
    scroller = next;
  });

  it('does not release a parent exit hold when the child sheet closes', () => {
    render(<ParentAndChild childOpen />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    render(<ParentAndChild childOpen={false} />);
    expect(scroller.dataset.scrollLocked).toBe('true');
  });

  it('holds the desktop lock through close after sheet open drops', () => {
    render(<ExitHoldSheet open closing={false} />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    render(<ExitHoldSheet open closing />);
    expect(scroller.dataset.scrollLocked).toBe('true');
    const event = new WheelEvent('wheel', { deltaY: 40, cancelable: true });
    scroller.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    render(<ExitHoldSheet open={false} closing={false} />);
    expect(scroller.dataset.scrollLocked).toBeUndefined();
  });

  it('does not lock a band sheet or an opted-out sheet', () => {
    render(<Sheet open label="band" sizing="band" />);
    expect(scroller.dataset.scrollLocked).toBeUndefined();
    render(<Sheet open label="parked" lockScroll={false} />);
    expect(scroller.dataset.scrollLocked).toBeUndefined();
  });

  it('does not freeze phone html overflow when lockScroll is false', () => {
    vi.stubGlobal('matchMedia', vi.fn(phoneMatchMedia));
    render(<Sheet open label="parked-hop" lockScroll={false} />);
    expect(scroller.dataset.scrollLocked).toBeUndefined();
    expect(document.documentElement.style.overflow).toBe('');
    expect(scroller.style.overflow).toBe('auto');
    render(null);
    expect(document.documentElement.style.overflow).toBe('');
    expect(scroller.style.overflow).toBe('auto');
  });
});
