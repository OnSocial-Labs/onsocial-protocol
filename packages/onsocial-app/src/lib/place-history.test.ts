import { describe, expect, it, vi } from 'vitest';
import {
  beginHistoryBack,
  inFlightPopRepair,
  occupyingHopBackSteps,
  placeHistoryOpForTrail,
  placeHrefSameSeat,
  reloadedPlaceEntryRepair,
  repairClosingLayerHistory,
  topPlaceEntryNeedsReclaim,
  withoutClosingLayer,
} from '@/lib/place-history';

const QUOTES = '/alice.near/post/1/quotes?tab=reposts';
const DROP = '/collection/night-roads?t=7';

describe('place history trail op', () => {
  it('pushes when the mounted stack grows', () => {
    expect(
      placeHistoryOpForTrail({
        prevLength: 0,
        nextLength: 1,
        parentChanged: false,
      })
    ).toBe('push');
    expect(
      placeHistoryOpForTrail({
        prevLength: 1,
        nextLength: 2,
        parentChanged: false,
      })
    ).toBe('push');
  });

  it('slides when a third open drops the grandparent', () => {
    expect(
      placeHistoryOpForTrail({
        prevLength: 2,
        nextLength: 2,
        parentChanged: true,
      })
    ).toBe('slide');
  });

  it('slides on a same-length trail whose middle (parked parent) changed', () => {
    // [read, p1, p2] + p3 → [read, p2, p3]: length stays 3, parked parent moves.
    expect(
      placeHistoryOpForTrail({
        prevLength: 3,
        nextLength: 3,
        parentChanged: true,
      })
    ).toBe('slide');
  });

  it('replaces when the same screen only changes URL', () => {
    expect(
      placeHistoryOpForTrail({
        prevLength: 1,
        nextLength: 1,
        parentChanged: false,
      })
    ).toBe('replace');
  });
});

describe('trail slide rewrites the parked parent seat', () => {
  it('pops the old top, relabels the parent depth, then pushes the new top', async () => {
    vi.resetModules();
    const go = vi.fn();
    const order: string[] = [];
    const protoPush = vi.fn(
      (
        state: { onsocialPostLayerDepth?: number },
        _title: string,
        url: string
      ) => {
        order.push(`push:${url}:${state.onsocialPostLayerDepth}`);
      }
    );
    const protoReplace = vi.fn(
      (
        state: { onsocialPostLayerDepth?: number },
        _title: string,
        url: string
      ) => {
        order.push(`replace:${url}:${state.onsocialPostLayerDepth}`);
      }
    );
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 3,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    const { applyPlaceTrailHistory, getPlaceHistoryGuard } = await import(
      '@/lib/place-history'
    );
    const guard = getPlaceHistoryGuard();
    guard.depth = 3;
    applyPlaceTrailHistory({
      prevLength: 3,
      nextLength: 3,
      parentChanged: true,
      parentHref: '/@b.near/posts/2',
      topHref: '/@c.near/posts/3',
    });

    expect(go).toHaveBeenCalledWith(-1);
    expect(order).toEqual([]);
    listeners[0]?.(new Event('popstate'));
    expect(order).toEqual([
      'replace:/@b.near/posts/2:2',
      'push:/@c.near/posts/3:3',
    ]);
    expect(guard.depth).toBe(3);

    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('occupying hop back steps', () => {
  it('counts the drop seat when no face is on top', () => {
    expect(
      occupyingHopBackSteps({
        placeDepth: 1,
        mountedPlaces: 1,
        mediaOnTop: false,
        mediaSeats: 0,
      })
    ).toBe(1);
  });

  it('adds the postcard seat that hid the drop place keys', () => {
    expect(
      occupyingHopBackSteps({
        placeDepth: 1,
        mountedPlaces: 1,
        mediaOnTop: true,
        mediaSeats: 1,
      })
    ).toBe(2);
  });

  it('still peels a mounted drop when the face wiped place depth', () => {
    expect(
      occupyingHopBackSteps({
        placeDepth: 0,
        mountedPlaces: 1,
        mediaOnTop: true,
        mediaSeats: 1,
      })
    ).toBe(2);
  });

  it('does not pop a mounted stack that no longer owns history', () => {
    expect(
      occupyingHopBackSteps({
        placeDepth: 0,
        mountedPlaces: 1,
        mediaOnTop: false,
        mediaSeats: 0,
      })
    ).toBe(0);
  });
});

describe('restore place stack after a profile hop', () => {
  it('pushes one entry per open screen at matching depth', async () => {
    vi.resetModules();
    const pushes: Array<{ url: string; depth: number }> = [];
    const protoPush = vi.fn(
      (
        state: { onsocialPostLayerDepth?: number },
        _title: string,
        url: string
      ) => {
        pushes.push({
          url,
          depth: state.onsocialPostLayerDepth ?? 0,
        });
      }
    );
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/home', search: '' },
      history: {
        state: { __NA: true },
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, restorePlaceStackHistory } = await import(
      '@/lib/place-history'
    );
    restorePlaceStackHistory([
      '/home?read=1',
      '/@a.near/posts/1',
      '/@b.near/posts/2',
    ]);
    expect(pushes).toEqual([
      { url: '/home?read=1', depth: 1 },
      { url: '/@a.near/posts/1', depth: 2 },
      { url: '/@b.near/posts/2', depth: 3 },
    ]);
    expect(getPlaceHistoryGuard().depth).toBe(3);

    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('overlay history after a closing layer', () => {
  it('pushes a fresh entry when Back has already popped the overlay', () => {
    const live = withoutClosingLayer(
      [{ id: 'post-a' }, { id: 'post-b' }],
      'post-b'
    );
    expect(live.map((entry) => entry.id)).toEqual(['post-a']);
    expect(
      repairClosingLayerHistory({
        canonical: QUOTES,
        currentUrl: '/home',
        historyHasLayer: false,
      })
    ).toEqual({ op: 'push', href: QUOTES });
  });

  it('replaces the entry while the pop is still queued, then pushes the canonical with its query', () => {
    const replaced = repairClosingLayerHistory({
      canonical: DROP,
      currentUrl: '/alice.near/post/1',
      historyHasLayer: true,
    });
    expect(replaced).toEqual({ op: 'replace', href: DROP });

    const popped = inFlightPopRepair({
      pendingClosePop: true,
      closingId: null,
      stackLength: 1,
      historyHasLayer: false,
      canonical: DROP,
    });
    expect(popped).toEqual({ swallow: true, pushHref: DROP });
    expect(popped.pushHref).toContain('?t=7');
  });

  it('drops the closing post before quotes so it does not stay under the new layer', () => {
    const closing = { id: 'post-a', kind: 'post' as const };
    const live = withoutClosingLayer([closing], closing.id);
    expect(live).toEqual([]);
    expect(
      repairClosingLayerHistory({
        canonical: QUOTES,
        currentUrl: '/home',
        historyHasLayer: false,
      }).href
    ).toBe(QUOTES);
  });

  it('drops the closing post before a drop and keeps the edition query', () => {
    const live = withoutClosingLayer([{ id: 'post-a' }], 'post-a');
    expect(live).toEqual([]);
    expect(
      repairClosingLayerHistory({
        canonical: DROP,
        currentUrl: '/home',
        historyHasLayer: false,
      })
    ).toEqual({ op: 'push', href: DROP });
  });

  it('does not arm a pending pop when Back runs at depth 0', () => {
    const step = beginHistoryBack({ depth: 0, historyHasLayer: true });
    expect(step).toEqual({ back: true, armPending: false });

    const pending = step.armPending;
    const later = inFlightPopRepair({
      pendingClosePop: pending,
      closingId: null,
      stackLength: 1,
      historyHasLayer: true,
      canonical: '/alice.near/post/2',
    });
    expect(later.swallow).toBe(false);
  });

  it('arms the pending pop when Back will reach the guard', () => {
    expect(beginHistoryBack({ depth: 1, historyHasLayer: true })).toEqual({
      back: true,
      armPending: true,
    });
    expect(beginHistoryBack({ depth: 2, historyHasLayer: true })).toEqual({
      back: true,
      armPending: true,
    });
    expect(beginHistoryBack({ depth: 1, historyHasLayer: false })).toEqual({
      back: false,
      armPending: false,
    });
  });

  it('clearing place ownership does not keep an orphaned place seat kind', async () => {
    vi.resetModules();
    const historyBag: { state: object | null } = {
      state: {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
    };
    vi.stubGlobal('History', {
      prototype: {
        pushState: vi.fn((state: object) => {
          historyBag.state = state;
        }),
        replaceState: vi.fn((state: object) => {
          historyBag.state = state;
        }),
      },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/home', search: '' },
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });
    const { pushPlaceLayer, readHistorySeatKind, setPlaceHistoryTop } =
      await import('@/lib/place-history');
    pushPlaceLayer('/@a.near/posts/1');
    expect(readHistorySeatKind()).toBe('place');
    setPlaceHistoryTop(null, 0);
    expect(readHistorySeatKind()).toBe('underlay');
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('in-flight history rewrite', () => {
  it('keeps one go when a second align lands before the pop', async () => {
    vi.resetModules();
    const go = vi.fn();
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: vi.fn(), replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 2,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    const { alignPlaceHistory, getPlaceHistoryGuard } = await import(
      '@/lib/place-history'
    );
    const guard = getPlaceHistoryGuard();
    guard.depth = 2;
    alignPlaceHistory(1, '/collection/one');
    alignPlaceHistory(1, '/collection/two');

    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-1);
    expect(guard.suppressPops).toBe(1);

    listeners[0]?.(new Event('popstate'));
    expect(guard.suppressPops).toBe(0);
    expect(guard.depth).toBe(1);

    const onPop = vi.fn();
    guard.onPop = onPop;
    guard.depth = 1;
    listeners[0]?.(new Event('popstate'));
    expect(onPop).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('issues the rest of a longer jump after the shorter one lands', async () => {
    vi.resetModules();
    const go = vi.fn();
    const protoPush = vi.fn();
    const protoReplace = vi.fn();
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 2,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    const { alignPlaceHistory, getPlaceHistoryGuard, slidePlaceHistory } =
      await import('@/lib/place-history');
    const guard = getPlaceHistoryGuard();
    guard.depth = 2;
    slidePlaceHistory('/post-a', '/post-c');
    alignPlaceHistory(0, '/home');

    expect(go.mock.calls).toEqual([[-1]]);
    expect(protoPush).not.toHaveBeenCalled();
    expect(protoReplace).not.toHaveBeenCalled();

    listeners[0]?.(new Event('popstate'));
    expect(go.mock.calls).toEqual([[-1], [-1]]);
    expect(protoPush).not.toHaveBeenCalled();
    expect(protoReplace).not.toHaveBeenCalled();

    listeners[0]?.(new Event('popstate'));
    expect(go).toHaveBeenCalledTimes(2);
    expect(guard.depth).toBe(0);
    expect(guard.suppressPops).toBe(0);
    expect(protoPush).not.toHaveBeenCalled();
    expect(protoReplace).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('queues a push until the longer jump lands', async () => {
    vi.resetModules();
    const go = vi.fn();
    const protoPush = vi.fn();
    const protoReplace = vi.fn();
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 2,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    const {
      alignPlaceHistory,
      getPlaceHistoryGuard,
      pushPlaceLayer,
      slidePlaceHistory,
    } = await import('@/lib/place-history');
    const guard = getPlaceHistoryGuard();
    guard.depth = 2;
    slidePlaceHistory('/post-a', '/post-c');
    pushPlaceLayer('/post-new');
    alignPlaceHistory(0, '/home');

    expect(protoPush).not.toHaveBeenCalled();
    listeners[0]?.(new Event('popstate'));
    expect(protoPush).not.toHaveBeenCalled();
    expect(go.mock.calls).toEqual([[-1], [-1]]);

    listeners[0]?.(new Event('popstate'));
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(protoPush.mock.calls[0]?.[2]).toBe('/post-new');
    expect(
      (protoPush.mock.calls[0]?.[0] as { onsocialPostLayerDepth?: number })
        .onsocialPostLayerDepth
    ).toBe(1);
    expect(guard.depth).toBe(1);
    expect(guard.suppressPops).toBe(0);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('queues a replace until the in-flight jump lands', async () => {
    vi.resetModules();
    const order: string[] = [];
    const protoPush = vi.fn(() => {
      order.push('push');
    });
    const protoReplace = vi.fn(
      (
        state: { onsocialPostLayerDepth?: number },
        _title: string,
        url: string
      ) => {
        order.push(`replace:${url}:${state.onsocialPostLayerDepth}`);
      }
    );
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 2,
        },
        go: vi.fn(),
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    const { alignPlaceHistory, getPlaceHistoryGuard, replacePlaceLayer } =
      await import('@/lib/place-history');
    const guard = getPlaceHistoryGuard();
    guard.depth = 2;
    alignPlaceHistory(1, '/post-a');
    replacePlaceLayer('/post-b');
    expect(order).toEqual([]);

    listeners[0]?.(new Event('popstate'));
    expect(order).toEqual(['replace:/post-a:1', 'replace:/post-b:1']);
    expect(protoPush).not.toHaveBeenCalled();
    expect(guard.depth).toBe(1);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('does not go past a one-entry session', async () => {
    vi.resetModules();
    const go = vi.fn();
    vi.stubGlobal('History', {
      prototype: { pushState: vi.fn(), replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/collection/night-drive', search: '' },
      history: {
        length: 1,
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 3,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { alignPlaceHistory, getPlaceHistoryGuard } = await import(
      '@/lib/place-history'
    );
    const guard = getPlaceHistoryGuard();
    guard.depth = 3;
    alignPlaceHistory(0, '/home');

    expect(go).not.toHaveBeenCalled();
    expect(guard.suppressPops).toBe(0);
    expect(guard.depth).toBe(0);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('releases a jump that never pops and then runs the queued write', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const go = vi.fn();
    const protoPush = vi.fn();
    const listeners: EventListener[] = [];
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/@b.near/posts/2', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 2,
        },
        go,
        back: vi.fn(),
        pushState: vi.fn(),
        replaceState: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') listeners.push(listener);
      },
    });

    try {
      const {
        PLACE_HISTORY_JUMP_TIMEOUT_MS,
        alignPlaceHistory,
        getPlaceHistoryGuard,
        pushPlaceLayerAt,
      } = await import('@/lib/place-history');
      const guard = getPlaceHistoryGuard();
      guard.depth = 2;
      alignPlaceHistory(1, '/post-a');
      pushPlaceLayerAt('/post-new', 2);

      expect(go).toHaveBeenCalledTimes(1);
      expect(protoPush).not.toHaveBeenCalled();
      expect(guard.suppressPops).toBe(1);

      vi.advanceTimersByTime(PLACE_HISTORY_JUMP_TIMEOUT_MS);

      expect(guard.suppressPops).toBe(0);
      expect(protoPush).toHaveBeenCalledTimes(1);
      expect(protoPush.mock.calls[0]?.[2]).toBe('/post-new');
      const onPop = vi.fn();
      guard.onPop = onPop;
      listeners[0]?.(new Event('popstate'));
      expect(onPop).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe('in-app place back', () => {
  it('follows closeTop instead of history depth', async () => {
    vi.resetModules();
    vi.stubGlobal('window', {
      history: { state: null },
      addEventListener: vi.fn(),
    });
    const { closePlaceLayerIfOpen, getPlaceHistoryGuard } = await import(
      '@/lib/place-history'
    );
    const guard = getPlaceHistoryGuard();
    guard.depth = 3;
    guard.closeTop = () => false;
    expect(closePlaceLayerIfOpen()).toBe(false);
    guard.depth = 0;
    guard.closeTop = () => true;
    expect(closePlaceLayerIfOpen()).toBe(true);
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('native place push bypasses patched history', () => {
  it('calls History.prototype.pushState, not window.history.pushState', async () => {
    vi.resetModules();
    const protoPush = vi.fn();
    const instancePush = vi.fn();
    const history = {
      state: { __NA: true },
      pushState: instancePush,
      replaceState: vi.fn(),
      back: vi.fn(),
      go: vi.fn(),
    };
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/home', search: '' },
      history,
      addEventListener: vi.fn(),
    });
    const { pushPlaceLayer } = await import('@/lib/place-history');
    pushPlaceLayer('/@alice.near/posts/a');
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(instancePush).not.toHaveBeenCalled();
    const state = protoPush.mock.calls[0]?.[0] as {
      onsocialPostLayer?: boolean;
      onsocialPostLayerDepth?: number;
    };
    expect(state.onsocialPostLayer).toBe(true);
    expect(state.onsocialPostLayerDepth).toBe(1);
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('top place entry ownership', () => {
  it('treats focus-reply query drift as the same place seat', () => {
    expect(
      placeHrefSameSeat('/@a.near/posts/1?reply=r1', '/@a.near/posts/1')
    ).toBe(true);
    expect(
      placeHrefSameSeat('/@a.near/posts/1?reply=r1', '/@a.near/posts/2')
    ).toBe(false);
    expect(placeHrefSameSeat('/discover?q=night', '/discover?q=harbor')).toBe(
      false
    );
  });

  it('reclaims only while still on the owned URL (never a foreign soft-nav)', () => {
    // Keys wiped, still on our place URL — restamp.
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/collection/night',
        currentUrl: '/collection/night',
        hasLayer: false,
        storedDepth: 0,
      })
    ).toBe(true);
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/home',
        currentUrl: '/home',
        hasLayer: false,
        storedDepth: 0,
      })
    ).toBe(true);
    // Depth drift on the owned URL — restamp.
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 2,
        topHref: '/collection/night',
        currentUrl: '/collection/night',
        hasLayer: true,
        storedDepth: 1,
      })
    ).toBe(true);
    // Foreign soft-nav owns the entry — do not rewrite path or query.
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/collection/night',
        currentUrl: '/discover',
        hasLayer: false,
        storedDepth: 0,
      })
    ).toBe(false);
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/discover?q=night',
        currentUrl: '/discover?q=harbor',
        hasLayer: true,
        storedDepth: 1,
      })
    ).toBe(false);
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/collection/night',
        currentUrl: '/home',
        hasLayer: false,
        storedDepth: 0,
      })
    ).toBe(false);
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 1,
        topHref: '/collection/night',
        currentUrl: '/collection/night',
        hasLayer: true,
        storedDepth: 1,
      })
    ).toBe(false);
    expect(
      topPlaceEntryNeedsReclaim({
        depth: 0,
        topHref: '/collection/night',
        currentUrl: '/home',
        hasLayer: false,
        storedDepth: 0,
      })
    ).toBe(false);
  });

  it('restamps keys when Next wiped them on the owned URL', async () => {
    vi.resetModules();
    const protoReplace = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    const locationBag = { pathname: '/home', search: '' };
    const historyBag: { state: object | null } = { state: { __NA: true } };
    const proto = {
      pushState: vi.fn(
        (state: object, _title: string, url?: string | URL | null) => {
          historyBag.state = state;
          if (typeof url === 'string') {
            const [path, search = ''] = url.split('?');
            locationBag.pathname = path || '/';
            locationBag.search = search ? `?${search}` : '';
          }
        }
      ),
      replaceState: protoReplace,
    };
    vi.stubGlobal('History', { prototype: proto });
    vi.stubGlobal('window', {
      location: locationBag,
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: proto.pushState,
        replaceState: protoReplace,
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, pushPlaceLayer, reclaimTopPlaceEntry } =
      await import('@/lib/place-history');
    pushPlaceLayer('/collection/night');
    expect(locationBag.pathname).toBe('/collection/night');
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);

    // Next wiped place keys but left our URL.
    historyBag.state = { __NA: true };
    expect(getPlaceHistoryGuard().depth).toBe(1);

    expect(reclaimTopPlaceEntry()).toBe(true);
    expect(locationBag.pathname).toBe('/collection/night');
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);
    expect(
      (historyBag.state as { onsocialPostLayerDepth?: number })
        .onsocialPostLayerDepth
    ).toBe(1);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps place ownership when focus strip uses replacePlaceLayer', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/discover', search: '' };
    const historyBag: { state: object | null } = { state: { __NA: true } };
    const applyUrl = (url?: string | URL | null) => {
      if (typeof url !== 'string') return;
      const [path, search = ''] = url.split('?');
      locationBag.pathname = path || '/';
      locationBag.search = search ? `?${search}` : '';
    };
    const protoReplace = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        applyUrl(url);
      }
    );
    const protoPush = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        applyUrl(url);
      }
    );
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: locationBag,
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: protoPush,
        replaceState: protoReplace,
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const {
      getPlaceHistoryGuard,
      historyHasPlaceLayer,
      pushPlaceLayer,
      replacePlaceLayer,
    } = await import('@/lib/place-history');

    const withReply = '/@alice.near/posts/1?reply=r1';
    const stripped = '/@alice.near/posts/1';
    pushPlaceLayer(withReply);
    expect(getPlaceHistoryGuard().topHref).toBe(withReply);
    expect(historyHasPlaceLayer()).toBe(true);

    // Talked about focus strip — place-owned replace updates topHref.
    replacePlaceLayer(stripped);
    expect(locationBag.pathname).toBe('/@alice.near/posts/1');
    expect(locationBag.search).toBe('');
    expect(getPlaceHistoryGuard().topHref).toBe(stripped);
    expect(getPlaceHistoryGuard().depth).toBe(1);
    expect(historyHasPlaceLayer()).toBe(true);

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps place ownership after a Next replaceState through the patched method', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/home', search: '' };
    const historyBag: { state: object | null } = { state: { __NA: true } };
    const protoReplace = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    const protoPush = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    const historyInstance = {
      get state() {
        return historyBag.state;
      },
      set state(value: object | null) {
        historyBag.state = value;
      },
      pushState: protoPush,
      replaceState: protoReplace,
      back: vi.fn(),
      go: vi.fn(),
    };
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: locationBag,
      history: historyInstance,
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, pushPlaceLayer } = await import(
      '@/lib/place-history'
    );
    pushPlaceLayer('/@a.near/posts/1');
    expect(getPlaceHistoryGuard().depth).toBe(1);
    // Next App Router replaceState on the same entry (keys wiped, URL kept).
    window.history.replaceState({ __NA: true }, '', '/@a.near/posts/1');
    expect(getPlaceHistoryGuard().depth).toBe(1);
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);
    expect(locationBag.pathname).toBe('/@a.near/posts/1');

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('abandons ownership when a foreign soft-nav owns the entry', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/collection/night', search: '' };
    const historyBag: { state: object | null } = {
      state: {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
    };
    const protoReplace = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    vi.stubGlobal('History', {
      prototype: {
        pushState: vi.fn(
          (state: object, _title: string, url?: string | URL | null) => {
            historyBag.state = state;
            if (typeof url === 'string') {
              const [path, search = ''] = url.split('?');
              locationBag.pathname = path || '/';
              locationBag.search = search ? `?${search}` : '';
            }
          }
        ),
        replaceState: protoReplace,
      },
    });
    vi.stubGlobal('window', {
      location: locationBag,
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: vi.fn(),
        replaceState: protoReplace,
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, pushPlaceLayer, reclaimTopPlaceEntry } =
      await import('@/lib/place-history');
    pushPlaceLayer('/collection/night');
    // Soft-nav to /discover while depth still claims ownership.
    locationBag.pathname = '/discover';
    historyBag.state = { __NA: true };
    expect(reclaimTopPlaceEntry()).toBe(false);
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(getPlaceHistoryGuard().topHref).toBeNull();
    expect(locationBag.pathname).toBe('/discover');

    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('does not restamp a Discover query soft-nav back to the owned query', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/discover', search: '?q=night' };
    const historyBag: { state: object | null } = { state: { __NA: true } };
    const protoReplace = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    const protoPush = vi.fn(
      (state: object, _title: string, url?: string | URL | null) => {
        historyBag.state = state;
        if (typeof url === 'string') {
          const [path, search = ''] = url.split('?');
          locationBag.pathname = path || '/';
          locationBag.search = search ? `?${search}` : '';
        }
      }
    );
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: locationBag,
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: protoPush,
        replaceState: protoReplace,
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, pushPlaceLayer, reclaimTopPlaceEntry } =
      await import('@/lib/place-history');
    pushPlaceLayer('/discover?q=night');
    // Soft-nav keeps place keys but changes the query.
    locationBag.search = '?q=harbor';
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    expect(reclaimTopPlaceEntry()).toBe(false);
    expect(locationBag.search).toBe('?q=harbor');
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBeUndefined();
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(getPlaceHistoryGuard().topHref).toBeNull();
    const { readHistorySeatKind } = await import('@/lib/place-history');
    expect(readHistorySeatKind()).toBe('place');

    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('place seat over a drawer dummy', () => {
  it('takes the dummy over when a place opens above another place', async () => {
    vi.resetModules();
    const protoPush = vi.fn();
    const protoReplace = vi.fn();
    const historyBag: { state: object | null } = {
      state: {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
        osBackStack: true,
      },
    };
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: {
        pathname: '/home',
        search: '',
        href: 'http://localhost/home',
      },
      history: {
        get state() {
          return historyBag.state;
        },
        set state(value: object | null) {
          historyBag.state = value;
        },
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const { getPlaceHistoryGuard, pushPlaceLayer } = await import(
      '@/lib/place-history'
    );
    getPlaceHistoryGuard().depth = 1;
    pushPlaceLayer('/@alice.near/posts/night-piece');
    expect(protoPush).not.toHaveBeenCalled();
    expect(protoReplace).toHaveBeenCalledTimes(1);
    const state = protoReplace.mock.calls[0]?.[0] as {
      onsocialPostLayerDepth?: number;
      osBackStack?: boolean;
    };
    expect(state.onsocialPostLayerDepth).toBe(2);
    expect(state.osBackStack).toBeUndefined();
    expect(getPlaceHistoryGuard().depth).toBe(2);

    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe('reloaded place entry', () => {
  it('steps over a feed Read left on /home', () => {
    expect(
      reloadedPlaceEntryRepair({
        hasLayer: true,
        overlayPath: false,
        liveDepth: 0,
        storedDepth: 1,
        historyLength: 3,
      })
    ).toBe('back');
  });

  it('strips the flag when there is nowhere to go', () => {
    expect(
      reloadedPlaceEntryRepair({
        hasLayer: true,
        overlayPath: false,
        liveDepth: 0,
        storedDepth: 1,
        historyLength: 1,
      })
    ).toBe('strip');
  });

  it('keeps a live stack and a real post or drop URL', () => {
    expect(
      reloadedPlaceEntryRepair({
        hasLayer: true,
        overlayPath: false,
        liveDepth: 1,
        storedDepth: 1,
        historyLength: 3,
      })
    ).toBe('keep');
    expect(
      reloadedPlaceEntryRepair({
        hasLayer: true,
        overlayPath: true,
        liveDepth: 0,
        storedDepth: 1,
        historyLength: 3,
      })
    ).toBe('keep');
  });
});
