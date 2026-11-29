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

  it('pushes a nested face with a distinct key instead of replacing', async () => {
    vi.resetModules();
    const { protoPush, historyBag } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('cover-post');
    history.claimMediaFaceHistory('listen-owner');
    expect(protoPush).toHaveBeenCalledTimes(2);
    expect(history.mediaFaceHistoryClaimCount()).toBe(2);
    expect(
      (historyBag.state as { onsocialMediaFaceKey?: string }).onsocialMediaFaceKey
    ).toBe('listen-owner');
  });

  it('peels only the nested listen seat while the cover claim remains', async () => {
    vi.resetModules();
    const { back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('cover-post');
    history.claimMediaFaceHistory('listen-owner');
    history.releaseMediaFaceHistory('listen-owner');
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
    // Override after media-face-history wires the default session closer.
    place.setCloseTopMediaFaceUi(closeFace);
    place.getPlaceHistoryGuard().depth = 1;
    place.getPlaceHistoryGuard().closeTop = () => closePlace();
    place.getPlaceHistoryGuard().onPop = vi.fn();
    history.claimMediaFaceHistory('face:video');
    // Browser already peeled: landing is the place entry.
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    const pop = new Event('popstate') as PopStateEvent;
    Object.defineProperty(pop, 'state', { value: historyBag.state });
    listeners[0]?.(pop);
    expect(closeFace).toHaveBeenCalledTimes(1);
    expect(closePlace).not.toHaveBeenCalled();
    expect(place.getPlaceHistoryGuard().onPop).not.toHaveBeenCalled();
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
    // Simulate the peel landing on the place entry.
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    const pop = new Event('popstate') as PopStateEvent;
    Object.defineProperty(pop, 'state', { value: historyBag.state });
    listeners[0]?.(pop);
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
    // Claim after empty absorb cleared the sticky flag — release peels.
    expect(back).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceHistoryClaimCount()).toBe(0);
  });
});
