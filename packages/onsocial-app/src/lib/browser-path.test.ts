import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('subscribeBrowserPath', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defers listeners so replaceState does not notify synchronously', async () => {
    const history = {
      state: null as unknown,
      pushState: vi.fn(),
      replaceState: vi.fn(function replaceState(
        this: { state: unknown },
        state: unknown,
        _title: string,
        url?: string | URL | null
      ) {
        this.state = state;
        if (typeof url === 'string' && url.startsWith('/')) {
          window.location.pathname = url.split('?')[0] ?? url;
          window.location.search = url.includes('?')
            ? `?${url.split('?')[1]}`
            : '';
        }
      }),
    };
    vi.stubGlobal('window', {
      location: { pathname: '/a', search: '' },
      history,
      addEventListener: vi.fn(),
    });

    const { subscribeBrowserPath } = await import('./browser-path');
    const listener = vi.fn();
    const unsubscribe = subscribeBrowserPath(listener);

    window.history.replaceState(null, '', '/b');
    expect(listener).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it('tracks push, replace, and pop while ignoring same-URL replaceState', async () => {
    const popListeners: Array<() => void> = [];
    const applyUrl = (url?: string | URL | null) => {
      if (typeof url === 'string' && url.startsWith('/')) {
        window.location.pathname = url.split('?')[0] ?? url;
        window.location.search = url.includes('?')
          ? `?${url.split('?')[1]}`
          : '';
      }
    };
    const history = {
      state: null as unknown,
      pushState: vi.fn(function pushState(
        this: { state: unknown },
        state: unknown,
        _title: string,
        url?: string | URL | null
      ) {
        this.state = state;
        applyUrl(url);
      }),
      replaceState: vi.fn(function replaceState(
        this: { state: unknown },
        state: unknown,
        _title: string,
        url?: string | URL | null
      ) {
        this.state = state;
        applyUrl(url);
      }),
    };
    vi.stubGlobal('window', {
      location: { pathname: '/leaderboard', search: '' },
      history,
      addEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === 'popstate') popListeners.push(fn);
      }),
    });

    const { ensureBrowserHistoryPatch, getBrowserHistoryAction } = await import(
      './browser-path'
    );
    ensureBrowserHistoryPatch();
    expect(getBrowserHistoryAction('/leaderboard')).toBe('initial');

    window.history.replaceState(null, '', '/leaderboard?track=influence');
    expect(getBrowserHistoryAction('/leaderboard?track=influence')).toBe(
      'replace'
    );

    window.history.pushState(null, '', '/discover');
    // Same-URL Next internal state sync must not downgrade push to replace.
    window.history.replaceState({ __NA: true }, '', '/discover');
    expect(getBrowserHistoryAction('/discover')).toBe('push');

    window.location.pathname = '/leaderboard';
    window.location.search = '?track=influence';
    for (const fn of popListeners) fn();
    expect(getBrowserHistoryAction('/leaderboard?track=influence')).toBe('pop');
  });
});
