/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerBackLayer, resetBackStackForTests } from '@onsocial/ui';
import { historyOwner } from './history-owner';
import {
  getPlaceHistoryGuard,
  nativeHistoryPushState,
  nativeHistoryReplaceState,
  pushPlaceLayer,
  schedulePlaceHistoryGo,
} from './place-history';
import {
  ensureBrowserHistoryPatch,
  subscribeBrowserPath,
} from './browser-path';
import {
  OsFaceLeaveProvider,
  useOsDockBack,
  useOsInAppPop,
} from '@/components/providers/os-face-leave-provider';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  pathname: '/home',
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

function hrefNow(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function dummyLive(): boolean {
  return Boolean(
    (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
  );
}

function resetPlaceGuard(): void {
  const guard = getPlaceHistoryGuard();
  delete guard.closeDrawer;
  guard.depth = 0;
  guard.onPop = () => {};
  guard.closeTop = () => false;
  guard.suppressPops = 0;
}

async function waitForHref(href: string): Promise<void> {
  await vi.waitFor(() => expect(hrefNow()).toBe(href));
}

beforeEach(() => {
  resetBackStackForTests();
  resetPlaceGuard();
  window.sessionStorage.clear();
  nav.pathname = '/home';
  nav.search = '';
  nav.back.mockClear();
  nav.push.mockClear();
  window.history.replaceState({ __NA: true }, '', '/home');
});

afterEach(() => {
  resetBackStackForTests();
  resetPlaceGuard();
});

describe('historyOwner', () => {
  it('does not install a listener or read history when imported', async () => {
    vi.resetModules();
    const add = vi.spyOn(window, 'addEventListener');
    const back = vi.spyOn(window.history, 'back');
    await import('./history-owner');
    expect(add.mock.calls.filter((call) => call[0] === 'popstate')).toEqual([]);
    expect(back).not.toHaveBeenCalled();
    add.mockRestore();
    back.mockRestore();
  });

  it('pops one place entry so the lower screen stays, for system Back and in-app pop', async () => {
    const screens = ['/home'];
    const guard = getPlaceHistoryGuard();
    guard.onPop = () => {
      screens.pop();
      guard.depth = Math.max(0, screens.length - 1);
    };

    pushPlaceLayer('/@alice.near/posts/1');
    screens.push('/@alice.near/posts/1');
    guard.depth = 1;
    pushPlaceLayer('/@alice.near/posts/2');
    screens.push('/@alice.near/posts/2');
    guard.depth = 2;
    const lengthAfterOpen = window.history.length;

    window.history.back();
    await waitForHref('/@alice.near/posts/1');
    expect(screens.at(-1)).toBe('/@alice.near/posts/1');
    expect(window.history.length).toBe(lengthAfterOpen);

    pushPlaceLayer('/@alice.near/posts/2');
    screens.push('/@alice.near/posts/2');
    guard.depth = 2;
    historyOwner.pop();
    await waitForHref('/@alice.near/posts/1');
    expect(screens).toEqual(['/home', '/@alice.near/posts/1']);
  });

  it('rewinds a place stack to the requested URL, then the next Back leaves the stack', async () => {
    window.history.replaceState({ __NA: true }, '', '/outside');
    window.history.pushState({ __NA: true }, '', '/home');
    const guard = getPlaceHistoryGuard();
    const screens = ['/home'];
    guard.onPop = () => {
      screens.pop();
      guard.depth = Math.max(0, screens.length - 1);
    };
    pushPlaceLayer('/@alice.near/posts/1');
    screens.push('/@alice.near/posts/1');
    guard.depth = 1;
    pushPlaceLayer('/@alice.near/posts/2');
    screens.push('/@alice.near/posts/2');
    guard.depth = 2;

    let landed = '';
    schedulePlaceHistoryGo(-2, () => {
      landed = hrefNow();
      guard.depth = 0;
      screens.splice(1);
    });
    await vi.waitFor(() => expect(landed).toBe('/home'));
    expect(hrefNow()).toBe('/home');
    expect(screens).toEqual(['/home']);

    window.history.back();
    await waitForHref('/outside');
  });

  it('adds one entry on native push and keeps length on replace', async () => {
    window.history.replaceState({ __NA: true }, '', '/home');
    nativeHistoryPushState({ __NA: true, seat: 1 }, '/one');
    expect(hrefNow()).toBe('/one');
    window.history.back();
    await waitForHref('/home');

    nativeHistoryPushState({ __NA: true, seat: 1 }, '/one');
    expect(hrefNow()).toBe('/one');
    const lengthAfterPush = window.history.length;

    nativeHistoryReplaceState({ __NA: true, seat: 1 }, '/one-edited');
    expect(hrefNow()).toBe('/one-edited');
    expect(window.history.length).toBe(lengthAfterPush);

    window.history.back();
    await waitForHref('/home');
  });

  it('listens in the requested phase and stops after unsubscribe', () => {
    const order: string[] = [];
    const stopCapture = historyOwner.listenPop(() => {
      order.push('capture');
    }, true);
    const stopBubble = historyOwner.listenPop(() => {
      order.push('bubble');
    });
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(order).toEqual(['capture', 'bubble']);

    stopCapture();
    order.length = 0;
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(order).toEqual(['bubble']);
    stopBubble();
    order.length = 0;
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(order).toEqual([]);
  });
});

async function runSheetCases(connect: boolean): Promise<void> {
  vi.resetModules();
  const ui = await import('@onsocial/ui');
  const owner = await import('./history-owner');
  ui.resetBackStackForTests();
  if (connect) {
    ui.connectBackStackHistory({
      pop: () => {
        owner.historyOwner.pop();
      },
      push: (state, url, write) => {
        owner.historyOwner.push(state, url, write);
      },
      replace: (state, url, write) => {
        owner.historyOwner.replace(state, url, write);
      },
      listenPop: (listener, options) =>
        owner.historyOwner.listenPop(listener, options),
    });
  }

  window.history.replaceState({ __NA: true }, '', '/home');
  History.prototype.pushState.call(
    window.history,
    { __NA: true, onsocialPostLayer: true, onsocialPostLayerDepth: 1 },
    '',
    '/@alice.near/posts/1'
  );

  let parentOpen = true;
  let childOpen = true;
  const releaseParent = ui.registerBackLayer(() => {
    parentOpen = false;
  });
  const releaseChild = ui.registerBackLayer(() => {
    childOpen = false;
  });
  expect(dummyLive()).toBe(true);

  window.history.back();
  await vi.waitFor(() => expect(childOpen).toBe(false));
  expect(parentOpen).toBe(true);
  expect(hrefNow()).toBe('/@alice.near/posts/1');

  releaseChild();
  parentOpen = false;
  releaseParent();
  await vi.waitFor(() =>
    expect(
      (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
    ).toBeUndefined()
  );
  expect(hrefNow()).toBe('/@alice.near/posts/1');

  window.history.back();
  await waitForHref('/home');

  ui.resetBackStackForTests();
  window.history.replaceState({ __NA: true }, '', '/home');
  const firstClose = vi.fn();
  const releaseFirst = ui.registerBackLayer(firstClose);
  expect(
    Boolean(
      (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
    )
  ).toBe(true);
  const lengthWithSheet = window.history.length;
  releaseFirst();
  const secondClose = vi.fn();
  ui.registerBackLayer(secondClose);
  await Promise.resolve();
  expect(
    Boolean(
      (window.history.state as { osBackStack?: boolean } | null)?.osBackStack
    )
  ).toBe(true);
  expect(window.history.length).toBe(lengthWithSheet);

  window.history.back();
  await vi.waitFor(() => expect(secondClose).toHaveBeenCalledTimes(1));
  expect(firstClose).not.toHaveBeenCalled();
  expect(hrefNow()).toBe('/home');
  ui.resetBackStackForTests();
}

describe('sheet Back', () => {
  it('closes only the top sheet with the UI bridge connected', async () => {
    await runSheetCases(true);
  });

  it('closes only the top sheet with no bridge', async () => {
    await runSheetCases(false);
  });

  it('drops a leaked no-op bridge so standalone sheet Back can reach Home', async () => {
    vi.resetModules();
    const ui = await import('@onsocial/ui');
    ui.disconnectBackStackHistoryForTests();
    ui.connectBackStackHistory({
      pop: () => {},
      push: (state, url, write) => {
        (write ?? History.prototype.pushState).call(
          window.history,
          state,
          '',
          url
        );
      },
      replace: (state, url, write) => {
        (write ?? History.prototype.replaceState).call(
          window.history,
          state,
          '',
          url
        );
      },
      listenPop: (listener, options) => {
        window.addEventListener('popstate', listener, options);
        return () => {
          window.removeEventListener('popstate', listener, options);
        };
      },
    });

    window.history.replaceState({ __NA: true }, '', '/home');
    const release = ui.registerBackLayer(() => {});
    release();
    await Promise.resolve();
    await Promise.resolve();
    ui.disconnectBackStackHistoryForTests();
    ui.disconnectBackStackHistoryForTests();

    window.history.replaceState({ __NA: true }, '', '/home');
    window.history.pushState({ __NA: true }, '', '/messages');
    expect(hrefNow()).toBe('/messages');

    let parentOpen = true;
    let childOpen = true;
    const releaseParent = ui.registerBackLayer(() => {
      parentOpen = false;
    });
    const releaseChild = ui.registerBackLayer(() => {
      childOpen = false;
    });
    expect(dummyLive()).toBe(true);

    window.history.back();
    await vi.waitFor(() => expect(childOpen).toBe(false));
    expect(parentOpen).toBe(true);
    expect(hrefNow()).toBe('/messages');

    releaseChild();
    parentOpen = false;
    releaseParent();
    await vi.waitFor(() => expect(dummyLive()).toBe(false));
    expect(hrefNow()).toBe('/messages');

    window.history.back();
    await waitForHref('/home');
    ui.resetBackStackForTests();
  });
});

describe('place handler, URL tracker, and dock Back', () => {
  it('lets the place handler swallow Back so the page underneath stays, while a URL change still updates the path subscriber', async () => {
    const guard = getPlaceHistoryGuard();
    let visible = '/home';
    guard.onPop = () => {
      visible = '/home';
      guard.depth = 0;
    };
    pushPlaceLayer('/@alice.near/posts/1');
    visible = '/@alice.near/posts/1';
    guard.depth = 1;

    let underlaySawPop = false;
    const stopUnderlay = historyOwner.listenPop(() => {
      underlaySawPop = true;
    });

    const seen: string[] = [];
    const stopPath = subscribeBrowserPath(() => {
      seen.push(hrefNow());
    });

    window.history.back();
    await vi.waitFor(() => expect(visible).toBe('/home'));
    expect(hrefNow()).toBe('/home');
    expect(underlaySawPop).toBe(false);

    window.history.pushState({ __NA: true }, '', '/discover');
    await vi.waitFor(() => expect(seen).toContain('/discover'));
    stopUnderlay();
    stopPath();
  });

  it('pops one in-tab entry to the previous URL, and a cold deep link opens the parent', async () => {
    window.history.replaceState({ __NA: true }, '', '/home');
    nav.pathname = '/home';

    let popInApp: (() => boolean) | null = null;
    let dockBack: (() => void) | null = null;
    function Host({ fallback }: { fallback: string }) {
      popInApp = useOsInAppPop();
      dockBack = useOsDockBack(fallback);
      return null;
    }

    const host = document.createElement('div');
    document.body.append(host);
    const root: Root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(
          OsFaceLeaveProvider,
          null,
          createElement(Host, { fallback: '/home' })
        )
      );
    });

    window.history.pushState({ __NA: true }, '', '/discover');
    nav.pathname = '/discover';
    await act(async () => {
      root.render(
        createElement(
          OsFaceLeaveProvider,
          null,
          createElement(Host, { fallback: '/home' })
        )
      );
    });

    await act(async () => {
      popInApp?.();
    });
    await waitForHref('/home');

    act(() => {
      root.unmount();
    });
    host.remove();

    window.sessionStorage.clear();
    window.history.replaceState({ __NA: true }, '', '/@alice.near');
    nav.pathname = '/@alice.near';
    nav.push.mockClear();
    const coldHost = document.createElement('div');
    document.body.append(coldHost);
    const coldRoot = createRoot(coldHost);
    await act(async () => {
      coldRoot.render(
        createElement(
          OsFaceLeaveProvider,
          null,
          createElement(Host, { fallback: '/home' })
        )
      );
    });
    await act(async () => {
      dockBack?.();
    });
    expect(nav.push).toHaveBeenCalledWith('/home');
    expect(hrefNow()).toBe('/home');

    act(() => {
      coldRoot.unmount();
    });
    coldHost.remove();
  });

  it('moves only one entry when the existing initializers run twice', async () => {
    getPlaceHistoryGuard();
    getPlaceHistoryGuard();
    ensureBrowserHistoryPatch();
    ensureBrowserHistoryPatch();

    const screens = ['/home'];
    const guard = getPlaceHistoryGuard();
    guard.onPop = () => {
      screens.pop();
      guard.depth = Math.max(0, screens.length - 1);
    };
    pushPlaceLayer('/@alice.near/posts/1');
    screens.push('/@alice.near/posts/1');
    guard.depth = 1;
    pushPlaceLayer('/@alice.near/posts/2');
    screens.push('/@alice.near/posts/2');
    guard.depth = 2;

    window.history.back();
    await waitForHref('/@alice.near/posts/1');
    expect(screens).toEqual(['/home', '/@alice.near/posts/1']);

    let closed = 0;
    registerBackLayer(() => {
      closed += 1;
    });
    registerBackLayer(() => {
      closed += 1;
    });
    window.history.back();
    await vi.waitFor(() => expect(closed).toBe(1));
    expect(hrefNow()).toBe('/@alice.near/posts/1');
    expect(screens.at(-1)).toBe('/@alice.near/posts/1');
  });
});
