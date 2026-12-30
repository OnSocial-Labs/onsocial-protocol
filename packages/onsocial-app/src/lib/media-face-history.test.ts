import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMediaFaceHistoryClaimsForTests,
  mediaFaceOwnsBack,
} from './media-face-history';

function stubUnderlayHistory(back = vi.fn()) {
  const historyBag: { state: object | null } = { state: { __NA: true } };
  const listeners: Array<(event: PopStateEvent) => void> = [];
  const protoPush = vi.fn(
    (state: object, _title: string, _url?: string | URL | null) => {
      historyBag.state = state;
    }
  );
  const protoReplace = vi.fn(
    (state: object, _title: string, _url?: string | URL | null) => {
      historyBag.state = state;
    }
  );
  vi.stubGlobal('History', {
    prototype: { pushState: protoPush, replaceState: protoReplace },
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
      back,
      go: vi.fn(),
    },
    addEventListener: (type: string, listener: EventListener) => {
      if (type === 'popstate') {
        listeners.push(listener as (event: PopStateEvent) => void);
      }
    },
  });
  return { protoPush, protoReplace, back, historyBag, listeners };
}

function firePop(
  listeners: Array<(event: PopStateEvent) => void>,
  state: object | null
) {
  const pop = new Event('popstate') as PopStateEvent;
  Object.defineProperty(pop, 'state', { value: state });
  listeners[0]?.(pop);
}

describe('media face occupying history', () => {
  afterEach(() => {
    clearMediaFaceHistoryClaimsForTests();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('owns Back when the current entry is a media seat', async () => {
    expect(mediaFaceOwnsBack(0)).toBe(false);
    vi.resetModules();
    stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:over-place');
    expect(history.mediaFaceOwnsBack(0)).toBe(true);
    expect(history.mediaFaceOwnsBack(2)).toBe(true);
  });

  it('claims a seat without bumping place depth', async () => {
    vi.resetModules();
    const { protoPush, historyBag } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    expect(place.getPlaceHistoryGuard().depth).toBe(0);
    history.claimMediaFaceHistory('face:listen-1');
    expect(place.getPlaceHistoryGuard().depth).toBe(0);
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBe(true);
  });

  it('does not keep a sheet dummy on the media seat', async () => {
    vi.resetModules();
    const { historyBag } = stubUnderlayHistory();
    historyBag.state = { __NA: true, osBackStack: true };
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:listen-dummy');
    expect(
      (historyBag.state as { osBackStack?: boolean }).osBackStack
    ).toBeUndefined();
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBe(true);
  });

  it('keyless cover and Listen use distinct keys so Listen chevron keeps the cover seat', async () => {
    vi.resetModules();
    const { protoPush, back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const ownerId = ':r0:';
    // Quote / endorsement feedEnlarge cover — no mediaPostKey, key = faceOwnerId.
    history.claimMediaFaceHistory(ownerId);
    // Listen claims listen:${faceOwnerId} — never the bare owner id.
    history.claimMediaFaceHistory(`listen:${ownerId}`);
    expect(protoPush).toHaveBeenCalledTimes(2);
    expect(history.mediaFaceHistoryClaimCount()).toBe(2);
    history.releaseMediaFaceHistory(`listen:${ownerId}`);
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceHistoryHasClaim(ownerId)).toBe(true);
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
  });

  it('pushes a nested face with a distinct key instead of replacing', async () => {
    vi.resetModules();
    const { protoPush, historyBag } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('cover-post');
    history.claimMediaFaceHistory('listen:owner');
    expect(protoPush).toHaveBeenCalledTimes(2);
    expect(history.mediaFaceHistoryClaimCount()).toBe(2);
    expect(
      (historyBag.state as { onsocialMediaFaceKey?: string })
        .onsocialMediaFaceKey
    ).toBe('listen:owner');
  });

  it('peels only the nested listen seat while the cover claim remains', async () => {
    vi.resetModules();
    const { back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('cover-post');
    history.claimMediaFaceHistory('listen:owner');
    history.releaseMediaFaceHistory('listen:owner');
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(history.mediaFaceHistoryHasClaim('cover-post')).toBe(true);
  });

  it('browser Back of a face over a place closes the face, not the place', async () => {
    vi.resetModules();
    const { historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const closeFace = vi.fn(() => true);
    const closePlace = vi.fn(() => true);
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().depth = 1;
    place.getPlaceHistoryGuard().closeTop = () => closePlace();
    place.getPlaceHistoryGuard().onPop = vi.fn();
    history.claimMediaFaceHistory('face:video');
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    firePop(listeners, historyBag.state);
    expect(closeFace).toHaveBeenCalledTimes(1);
    expect(closePlace).not.toHaveBeenCalled();
    expect(place.getPlaceHistoryGuard().onPop).not.toHaveBeenCalled();
  });

  it('App Router back onto a parked hop stack does not closeTop the place', async () => {
    vi.resetModules();
    const { historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    await import('./media-face-history');
    const closeTop = vi.fn(() => true);
    const onPop = vi.fn();
    place.getPlaceHistoryGuard().depth = 0;
    place.getPlaceHistoryGuard().closeTop = closeTop;
    place.getPlaceHistoryGuard().onPop = onPop;
    place.noteHistorySeatKind('underlay');
    historyBag.state = { __NA: true };
    firePop(listeners, historyBag.state);
    expect(closeTop).not.toHaveBeenCalled();
    expect(onPop).not.toHaveBeenCalled();
  });

  it('stale media seat kind with 0 claims does not swallow browser Back', async () => {
    vi.resetModules();
    const { historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    await import('./media-face-history');
    const closeFace = vi.fn(() => true);
    const onPop = vi.fn();
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().depth = 0;
    place.getPlaceHistoryGuard().onPop = onPop;
    place.noteHistorySeatKind('media');
    historyBag.state = { __NA: true };
    firePop(listeners, historyBag.state);
    expect(closeFace).not.toHaveBeenCalled();
    expect(onPop).not.toHaveBeenCalled();
  });

  it('foreign pushState syncs seat kind off a live media claim', async () => {
    vi.resetModules();
    const { protoPush, historyBag, listeners } = stubUnderlayHistory();
    // Ensure ownership patch wraps prototype push.
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const closeFace = vi.fn(() => true);
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().onPop = vi.fn();
    history.claimMediaFaceHistory('face:video');
    expect(place.readHistorySeatKind()).toBe('media');
    // App Router profile Link — foreign push (write depth 0).
    History.prototype.pushState.call(
      window.history,
      { __NA: true },
      '',
      '/@alice.near'
    );
    expect(place.readHistorySeatKind()).toBe('underlay');
    historyBag.state = { __NA: true };
    firePop(listeners, historyBag.state);
    expect(closeFace).not.toHaveBeenCalled();
    expect(protoPush).toHaveBeenCalled();
  });

  it('foreign replaceState after stack drop does not leave a stale place peel', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/home', search: '' };
    const historyBag: { state: object | null } = {
      state: {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
    };
    const listeners: Array<(event: PopStateEvent) => void> = [];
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
        pushState: vi.fn((state: object) => {
          historyBag.state = state;
        }),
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
        replaceState: vi.fn(),
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') {
          listeners.push(listener as (event: PopStateEvent) => void);
        }
      },
    });
    const place = await import('./place-history');
    await import('./media-face-history');
    place.pushPlaceLayer('/@a.near/posts/1');
    expect(place.readHistorySeatKind()).toBe('place');
    // Stack drop clears ownership while the place flag is still on the entry.
    place.setPlaceHistoryTop(null, 0);
    expect(place.readHistorySeatKind()).toBe('underlay');
    const onPop = vi.fn();
    place.getPlaceHistoryGuard().onPop = onPop;
    // App Router replace navigates away (depth already 0).
    locationBag.pathname = '/discover';
    History.prototype.replaceState.call(
      window.history,
      { __NA: true },
      '',
      '/discover'
    );
    expect(place.readHistorySeatKind()).toBe('underlay');
    firePop(listeners, { __NA: true });
    expect(onPop).not.toHaveBeenCalled();
  });

  it('beginHistoryBack does not peel when the current entry is a media seat', async () => {
    vi.resetModules();
    stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:video');
    place.getPlaceHistoryGuard().depth = 1;
    expect(
      place.beginHistoryBack({
        depth: 1,
        historyHasLayer: false,
      })
    ).toEqual({ back: false, armPending: false });
  });

  it('catalog soft-nav abandon keeps place seat kind so Back onPops the ghost', async () => {
    vi.resetModules();
    const locationBag = { pathname: '/discover', search: '?q=night' };
    const historyBag: { state: object | null } = { state: { __NA: true } };
    const listeners: Array<(event: PopStateEvent) => void> = [];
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
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back: vi.fn(),
        go: vi.fn(),
      },
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'popstate') {
          listeners.push(listener as (event: PopStateEvent) => void);
        }
      },
    });
    const place = await import('./place-history');
    await import('./media-face-history');
    const onPop = vi.fn();
    place.pushPlaceLayer('/discover?q=night');
    place.getPlaceHistoryGuard().onPop = onPop;
    locationBag.search = '?q=harbor';
    historyBag.state = { __NA: true };
    expect(place.reclaimTopPlaceEntry()).toBe(false);
    expect(place.getPlaceHistoryGuard().depth).toBe(0);
    expect(place.readHistorySeatKind()).toBe('place');
    firePop(listeners, { __NA: true });
    expect(onPop).toHaveBeenCalledTimes(1);
  });

  it('nested Listen over cover over a place: browser Back closes Listen only', async () => {
    vi.resetModules();
    const { historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const closeFace = vi.fn(() => true);
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().onPop = vi.fn();
    place.pushPlaceLayer('/@a.near/posts/1');
    history.claimMediaFaceHistory('alice.near/1');
    history.claimMediaFaceHistory('listen:owner');
    place.getPlaceHistoryGuard().depth = 1;
    // Peel Listen → landing is the cover (media).
    historyBag.state = {
      __NA: true,
      onsocialMediaFace: true,
      onsocialMediaFaceKey: 'alice.near/1',
    };
    firePop(listeners, historyBag.state);
    expect(closeFace).toHaveBeenCalledTimes(1);
    expect(place.getPlaceHistoryGuard().onPop).not.toHaveBeenCalled();
  });

  it('place over place while a face is claimed: browser Back onPops the place', async () => {
    vi.resetModules();
    const { historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const closeFace = vi.fn(() => true);
    const onPop = vi.fn();
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().onPop = onPop;
    history.claimMediaFaceHistory('face:yielded');
    place.pushPlaceLayer('/@a.near/posts/1');
    place.pushPlaceLayer('/@a.near/posts/2');
    expect(place.readHistorySeatKind()).toBe('place');
    place.getPlaceHistoryGuard().depth = 2;
    // Peel p2 → landing is p1 (place). Yielded face claim still live.
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    firePop(listeners, historyBag.state);
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(closeFace).not.toHaveBeenCalled();
  });

  it('depth-0 Listen over keyed cover: browser Back notes pop so release does not peel cover', async () => {
    vi.resetModules();
    const { back, historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    const closeFace = vi.fn(() => {
      // Session closer: release Listen without a second browser peel.
      history.releaseMediaFaceHistory('listen:owner');
      return true;
    });
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().closeTop = vi.fn(() => true);
    history.claimMediaFaceHistory('alice.near/9');
    history.claimMediaFaceHistory('listen:owner');
    // Peel Listen → landing is cover.
    historyBag.state = {
      __NA: true,
      onsocialMediaFace: true,
      onsocialMediaFaceKey: 'alice.near/9',
    };
    firePop(listeners, historyBag.state);
    await Promise.resolve();
    expect(closeFace).toHaveBeenCalledTimes(1);
    expect(place.getPlaceHistoryGuard().closeTop).not.toHaveBeenCalled();
    // noteMediaFaceHistoryPop suppressed Listen release's history.back().
    expect(back).not.toHaveBeenCalled();
    expect(history.mediaFaceHistoryHasClaim('alice.near/9')).toBe(true);
  });

  it('in-app face release peels history without place onPop', async () => {
    vi.resetModules();
    const { back, historyBag, listeners } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    place.getPlaceHistoryGuard().depth = 1;
    place.getPlaceHistoryGuard().onPop = vi.fn();
    place.getPlaceHistoryGuard().closeTop = vi.fn(() => true);
    history.claimMediaFaceHistory('face:video');
    history.releaseMediaFaceHistory('face:video');
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    firePop(listeners, historyBag.state);
    expect(place.getPlaceHistoryGuard().onPop).not.toHaveBeenCalled();
    expect(place.getPlaceHistoryGuard().closeTop).not.toHaveBeenCalled();
  });

  it('replaces only when re-claiming the same key on the media seat', async () => {
    vi.resetModules();
    const { protoPush, protoReplace, back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('track-a');
    history.releaseMediaFaceHistory('track-a');
    history.claimMediaFaceHistory('track-a');
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(protoReplace).toHaveBeenCalledTimes(1);
  });

  it('defers history.back so a Strict remount re-claim cancels the pop', async () => {
    vi.resetModules();
    const { protoPush, back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('bob.near/2');
    history.releaseMediaFaceHistory('bob.near/2');
    history.claimMediaFaceHistory('bob.near/2');
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(protoPush).toHaveBeenCalledTimes(1);
  });

  it('pushes place on top of a live face seat without absorbing', async () => {
    vi.resetModules();
    const { back, historyBag, protoPush } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:listen');
    place.pushPlaceLayer('/@a.near/posts/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(protoPush).toHaveBeenCalledTimes(2);
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
  });

  it('converts an orphan media flag into a place seat', async () => {
    vi.resetModules();
    const { back, historyBag, protoReplace } = stubUnderlayHistory();
    historyBag.state = {
      __NA: true,
      onsocialMediaFace: true,
      onsocialMediaFaceKey: 'stale',
    };
    const place = await import('./place-history');
    await import('./media-face-history');
    place.noteHistorySeatKind('media');
    place.pushPlaceLayer('/@a.near/posts/1');
    expect(protoReplace).toHaveBeenCalled();
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBeUndefined();
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
  });

  it('does not leave absorbReleaseBack sticky after absorb with no claims', async () => {
    vi.resetModules();
    const { back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.absorbMediaFaceHistoryClaims();
    history.claimMediaFaceHistory('fresh');
    history.releaseMediaFaceHistory('fresh');
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceHistoryClaimCount()).toBe(0);
  });
});
