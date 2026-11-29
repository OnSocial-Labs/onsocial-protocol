import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMediaFaceHistoryClaimsForTests,
  mediaFaceOwnsBack,
} from './media-face-history';

function stubUnderlayHistory(back = vi.fn()) {
  const historyBag: { state: object | null } = { state: { __NA: true } };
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
    addEventListener: vi.fn(),
  });
  return { protoPush, protoReplace, back, historyBag };
}

describe('media face occupying history', () => {
  afterEach(() => {
    clearMediaFaceHistoryClaimsForTests();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('owns Back only when the place stack is empty', () => {
    expect(mediaFaceOwnsBack(0)).toBe(false);
    expect(mediaFaceOwnsBack(1)).toBe(false);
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
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBeUndefined();
    expect(history.mediaFaceOwnsBack(0)).toBe(true);
  });

  it('claims once per key and releases without a second twin push', async () => {
    vi.resetModules();
    const { protoPush, back } = stubUnderlayHistory();
    // Place already owns the entry — face claims without a push.
    const historyBagState = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    (
      window as unknown as { history: { state: object } }
    ).history.state = historyBagState;

    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('alice.near/1');
    history.claimMediaFaceHistory('alice.near/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(protoPush).not.toHaveBeenCalled();
    expect(history.mediaFaceOwnsBack(0)).toBe(true);
    expect(history.mediaFaceOwnsBack(1)).toBe(false);

    history.noteMediaFaceHistoryPop();
    history.releaseMediaFaceHistory('alice.near/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(0);
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
  });

  it('replaces the media-face key in place — never a twin push on re-key', async () => {
    vi.resetModules();
    const { protoPush, protoReplace, back } = stubUnderlayHistory();
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('track-a');
    history.releaseMediaFaceHistory('track-a');
    history.claimMediaFaceHistory('track-b');
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(protoReplace).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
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

  it('lets place take the media-face seat without a queued back', async () => {
    vi.resetModules();
    const { back, historyBag } = stubUnderlayHistory();
    const place = await import('./place-history');
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:listen');
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBe(true);
    place.pushPlaceLayer('/@a.near/posts/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(0);
    expect(
      (historyBag.state as { onsocialPostLayer?: boolean }).onsocialPostLayer
    ).toBe(true);
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBeUndefined();
    expect(place.getPlaceHistoryGuard().depth).toBe(1);
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
  });

  it('does not history.back on a leaked media-face flag it never pushed', async () => {
    vi.resetModules();
    const { back, historyBag } = stubUnderlayHistory();
    // Prior drop entry still carries a media-face flag after place cleared.
    historyBag.state = {
      __NA: true,
      onsocialMediaFace: true,
      onsocialMediaFaceKey: 'stale',
    };
    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('face:feed-audio');
    // Replace onto leaked seat — must not mark a push we would later peel.
    expect(back).not.toHaveBeenCalled();
    history.releaseMediaFaceHistory('face:feed-audio');
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(
      (historyBag.state as { onsocialMediaFace?: boolean }).onsocialMediaFace
    ).toBe(true);
  });
});
