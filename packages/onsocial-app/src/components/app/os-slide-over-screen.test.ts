// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, useEffect, useState } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OsSlideOverScreen } from '@/components/app/os-slide-over-screen';

const globalsCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../app/globals.css'),
  'utf8'
);

const calls = { close: 0, closed: 0 };

function Parent({ open, nonce }: { open: boolean; nonce: number }) {
  const props = {
    open,
    viewport: true as const,
    title: 'Article',
    onClose: () => {
      calls.close += 1;
    },
    onClosed: () => {
      calls.closed += 1;
    },
    children: `Body ${nonce}`,
  };
  return createElement(OsSlideOverScreen, props);
}

describe('OsSlideOverScreen close', () => {
  beforeEach(() => {
    calls.close = 0;
    calls.closed = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('finishes closing while the parent re-renders every 100ms', async () => {
    function Host() {
      const [open, setOpen] = useState(true);
      const [nonce, setNonce] = useState(0);
      useEffect(() => {
        const id = window.setInterval(() => {
          setNonce((value) => value + 1);
        }, 100);
        return () => window.clearInterval(id);
      }, []);
      return createElement(
        'div',
        null,
        createElement(
          'button',
          { type: 'button', onClick: () => setOpen(false) },
          'Dismiss'
        ),
        createElement(Parent, { open, nonce })
      );
    }

    const view = render(createElement(Host));
    expect(document.querySelector('.os-slide-over')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Dismiss' }));
    expect(document.querySelector('.os-slide-over.is-closing')).toBeTruthy();

    // One close finishes in 280ms while the parent re-renders every 100ms.
    // 900ms is the bound when that exit timer keeps resetting.
    // finishExit bumps the counters before React commits the unmount, and a
    // parent timer can poll in that window. Wait until the dialog is gone.
    await vi.waitFor(
      () => {
        expect(calls.closed).toBe(1);
        expect(calls.close).toBe(1);
        expect(document.querySelector('.os-slide-over')).toBeNull();
      },
      { timeout: 900, interval: 20 }
    );
  });
});

describe('OsSlideOverScreen focus', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('gives an occupying slide-over its own Back seat', async () => {
    function Host() {
      const [open, setOpen] = useState(true);
      const slideProps = {
        open,
        viewport: true as const,
        title: 'Edit about',
        closeAriaLabel: 'Back',
        onClose: () => setOpen(false),
        children: 'About',
      };
      return createElement(OsSlideOverScreen, slideProps);
    }

    render(createElement(Host));
    expect(
      (window.history.state as { osGlassSheetHistory?: string } | null)
        ?.osGlassSheetHistory
    ).toEqual(expect.any(String));
    window.history.back();
    await vi.waitFor(() => {
      expect(document.querySelector('.os-slide-over')).toBeNull();
    });
  });

  it('lands on Close when it opens and returns focus to the opener', async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      const slideProps = {
        open,
        viewport: true as const,
        title: 'Fans',
        closeAriaLabel: 'Close fans',
        onClose: () => setOpen(false),
        children: createElement('button', { type: 'button' }, 'Row'),
      };
      return createElement(
        'div',
        null,
        createElement(
          'button',
          { type: 'button', onClick: () => setOpen(true) },
          'Open'
        ),
        createElement(OsSlideOverScreen, slideProps)
      );
    }

    const view = render(createElement(Host));
    const opener = view.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);

    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Close fans'
      );
    });

    fireEvent.click(view.getByRole('button', { name: 'Close fans' }));
    await vi.waitFor(
      () => {
        expect(document.querySelector('.os-slide-over')).toBeNull();
        expect(document.activeElement).toBe(opener);
      },
      { timeout: 900, interval: 20 }
    );
  });
});

describe('OsSlideOverScreen card chrome grid', () => {
  it('puts the hairline 1px back on every card-hosted slide-over header', () => {
    expect(globalsCss).toContain(
      '.app-surface > .os-slide-over > .os-app-screen-column > .os-app-screen-header'
    );
    expect(globalsCss).toContain(
      'env(safe-area-inset-top, 0px) + var(--os-app-chrome-pad-y, 0.3rem) + 1px'
    );
    expect(globalsCss).not.toMatch(
      /\.app-surface\s*>\s*\.os-slide-over\.profile-about-edit-slide\s*>\s*\.os-app-screen-column\s*>\s*\.os-app-screen-header/
    );
  });

  it('puts the hairline 1px back on the media-face jacket', () => {
    expect(globalsCss).toContain(
      '.app-surface > .os-slide-over .os-media-face-hero'
    );
    expect(globalsCss).toMatch(
      /\.feed-photo-slide:not\(\.feed-photo-slide--thread\)\s+\.os-media-face-hero,[\s\S]*?margin-top:\s*calc\(\s*var\(--os-app-chrome-pad-y,\s*0\.3rem\)\s*\+\s*1px\s*\)/
    );
    expect(globalsCss).toMatch(
      /\.app-surface\s*>\s*\.os-slide-over\s+\.os-media-face-hero,[\s\S]*?padding-left:\s*calc\(\s*max\(var\(--os-gutter,\s*0\.75rem\),\s*env\(safe-area-inset-left,\s*0px\)\)\s*\+\s*1px\s*\)/
    );
  });
});
