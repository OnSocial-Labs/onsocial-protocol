import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMediaFaceHistoryClaimsForTests,
  mediaFaceOwnsBack,
} from './media-face-history';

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

  it('claims once per key and releases without a second twin push', async () => {
    vi.resetModules();
    const protoPush = vi.fn();
    const protoReplace = vi.fn();
    const back = vi.fn();
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: protoReplace },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/home', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 1,
        },
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back,
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('alice.near/1');
    history.claimMediaFaceHistory('alice.near/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(protoPush).toHaveBeenCalledTimes(1);
    expect(history.mediaFaceOwnsBack(0)).toBe(true);
    expect(history.mediaFaceOwnsBack(1)).toBe(false);

    history.noteMediaFaceHistoryPop();
    history.releaseMediaFaceHistory('alice.near/1');
    expect(history.mediaFaceHistoryClaimCount()).toBe(0);
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
  });

  it('defers history.back so a Strict remount re-claim cancels the pop', async () => {
    vi.resetModules();
    const protoPush = vi.fn();
    const back = vi.fn();
    vi.stubGlobal('History', {
      prototype: { pushState: protoPush, replaceState: vi.fn() },
    });
    vi.stubGlobal('window', {
      location: { pathname: '/home', search: '' },
      history: {
        state: {
          __NA: true,
          onsocialPostLayer: true,
          onsocialPostLayerDepth: 1,
        },
        pushState: vi.fn(),
        replaceState: vi.fn(),
        back,
        go: vi.fn(),
      },
      addEventListener: vi.fn(),
    });

    const history = await import('./media-face-history');
    history.clearMediaFaceHistoryClaimsForTests();
    history.claimMediaFaceHistory('bob.near/2');
    history.releaseMediaFaceHistory('bob.near/2');
    history.claimMediaFaceHistory('bob.near/2');
    await Promise.resolve();
    expect(back).not.toHaveBeenCalled();
    expect(history.mediaFaceHistoryClaimCount()).toBe(1);
    expect(protoPush).toHaveBeenCalledTimes(2);
  });
});
