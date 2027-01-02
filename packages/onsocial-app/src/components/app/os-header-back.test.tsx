/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsFaceLeaveProvider } from '@/components/providers/os-face-leave-provider';
import { PostThreadRouteLoading } from '@/features/home/post-thread-route-loading';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  pathname: '/messages',
  search: '',
  back: vi.fn(() => {
    window.history.back();
  }),
  push: vi.fn((href: string) => {
    window.history.pushState({ __NA: true }, '', href);
    const q = href.indexOf('?');
    nav.pathname = q === -1 ? href : href.slice(0, q);
    nav.search = q === -1 ? '' : href.slice(q);
  }),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search.replace(/^\?/, '')),
  useRouter: () => ({
    back: nav.back,
    push: nav.push,
    replace: nav.replace,
    prefetch: () => undefined,
  }),
}));

vi.mock('@/components/os/summon-launcher', () => ({
  AppShellLauncher: () => null,
  PortfolioLauncher: () => null,
}));

function hrefNow(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function visibleScreen(): string {
  if (document.querySelector('[data-screen="messages"]')) return 'messages';
  if (document.querySelector('[data-screen="post"]')) return 'post';
  if (document.querySelector('[data-screen="home"]')) return 'home';
  return hrefNow();
}

let root: Root;
let host: HTMLDivElement;

function renderTree(node: ReactNode) {
  act(() => {
    root.render(createElement(OsFaceLeaveProvider, null, node));
  });
}

function clickBack() {
  const button = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Back"]'
  );
  expect(button).toBeTruthy();
  act(() => {
    button?.click();
  });
}

beforeEach(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  }
  window.sessionStorage.clear();
  nav.pathname = '/messages';
  nav.search = '';
  nav.back.mockClear();
  nav.push.mockClear();
  nav.replace.mockClear();
  window.history.replaceState({ __NA: true }, '', '/messages');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

describe('OsHeaderBack', () => {
  it('returns to the in-app opener instead of pushing the parent', async () => {
    renderTree(
      createElement(
        'div',
        null,
        createElement('p', { 'data-screen': 'messages' }, 'Messages inbox'),
        createElement(OsHeaderBack, { fallbackHref: '/home' })
      )
    );

    window.history.pushState({ __NA: true }, '', '/@alice.testnet/posts/1');
    nav.pathname = '/@alice.testnet/posts/1';
    renderTree(
      createElement(
        'div',
        null,
        createElement('p', { 'data-screen': 'post' }, 'Opened post'),
        createElement(OsHeaderBack, { fallbackHref: '/home' })
      )
    );
    expect(visibleScreen()).toBe('post');

    clickBack();
    await vi.waitFor(() => expect(hrefNow()).toBe('/messages'));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('opens the parent on a cold post open', async () => {
    window.sessionStorage.clear();
    window.history.replaceState({ __NA: true }, '', '/@alice.testnet/posts/1');
    nav.pathname = '/@alice.testnet/posts/1';
    renderTree(
      createElement(
        'div',
        null,
        createElement('p', { 'data-screen': 'post' }, 'Cold post'),
        createElement(OsHeaderBack, { fallbackHref: '/home' })
      )
    );

    clickBack();
    expect(nav.push).toHaveBeenCalledWith('/home');
    expect(hrefNow()).toBe('/home');
  });

  it('closes the top drawer before leaving the post', () => {
    const drawer = document.createElement('div');
    drawer.className = 'glass-sheet-root';
    drawer.dataset.sizing = 'hug';
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', onEscape);
    document.body.append(drawer);

    window.history.replaceState({ __NA: true }, '', '/@alice.testnet/posts/1');
    nav.pathname = '/@alice.testnet/posts/1';
    renderTree(
      createElement(
        'div',
        null,
        createElement('p', { 'data-screen': 'post' }, 'Post with drawer'),
        createElement(OsHeaderBack, { fallbackHref: '/home' })
      )
    );

    clickBack();
    expect(hrefNow()).toBe('/@alice.testnet/posts/1');
    expect(nav.back).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onEscape);
    drawer.remove();
  });

  it('runs a custom callback once and does not pop again', () => {
    const onBack = vi.fn();
    window.history.pushState({ __NA: true }, '', '/@alice.testnet/posts/1');
    nav.pathname = '/@alice.testnet/posts/1';
    renderTree(
      createElement(
        'div',
        null,
        createElement('p', { 'data-screen': 'post' }, 'Custom leave'),
        createElement(OsHeaderBack, { fallbackHref: '/home', onBack })
      )
    );

    clickBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(nav.back).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
    expect(hrefNow()).toBe('/@alice.testnet/posts/1');
  });

  it('lets the post route loader header return to the in-app opener', async () => {
    renderTree(createElement(PostThreadRouteLoading, { backHref: '/home' }));
    expect(host.textContent).toContain('Loading post…');

    window.history.pushState(
      { __NA: true },
      '',
      '/@alice.testnet/posts/delegated-root'
    );
    nav.pathname = '/@alice.testnet/posts/delegated-root';
    renderTree(createElement(PostThreadRouteLoading, { backHref: '/home' }));

    clickBack();
    await vi.waitFor(() => expect(hrefNow()).toBe('/messages'));
    expect(nav.push).not.toHaveBeenCalled();
  });
});
