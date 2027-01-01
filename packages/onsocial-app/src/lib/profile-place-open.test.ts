import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import {
  peekOwnerPayoutMarks,
  writeOwnerPayoutMarks,
  emptyOwnerPayoutMarks,
} from '@/lib/owner-payout-marks-cache';
import {
  cancelProfilePlaceOpen,
  clearCancelledProfilePlaceCommit,
  closeProfilePlace,
  consumeCancelledProfilePlaceCommit,
  isProfilePlaceCoverSeatLive,
  isProfilePlaceOpenHref,
  navigateAppHref,
  PROFILE_PLACE_COVER_STATE_KEY,
  profilePlaceClickShouldOpen,
  openProfilePlace,
  profileFaceAccountId,
  profilePlaceLeftOpen,
  profilePlaceServerFaceReady,
  markProfilePlaceOpenSettled,
  noteProfileHopReturned,
  noteUnsettledProfilePlaceReturned,
  readCancelledProfilePlaceAccountId,
  readLastProfilePlaceOpen,
  readProfilePlace,
  requestProfilePlaceOpen,
  resetProfilePlaceForTests,
  subscribeProfilePlace,
} from '@/lib/profile-place-open';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  seedPublicProfileFace,
} from '@/lib/public-profile-face-seed';
import {
  clearViewerRelationshipCacheForTests,
  readViewerRelationship,
  writeViewerRelationship,
} from '@/lib/viewer-relationship-cache';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { E2E_WALLET_ACCOUNT_KEY } from '@/lib/e2e-wallet-account';
import {
  prefetchProfilePlace,
  resetProfilePlacePrefetchForTests,
  shouldPreloadOwnerPayoutMarks,
} from '@/lib/profile-place-prefetch';

function installBrowserStubs() {
  const dataset: Record<string, string> = {};
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', {
    documentElement: { dataset },
    querySelector: () => null,
    querySelectorAll: () => [],
  });
}

afterEach(() => {
  resetProfilePlaceForTests();
  resetProfilePlacePrefetchForTests();
  clearPublicProfileFaceCacheForTests();
  clearViewerRelationshipCacheForTests();
  vi.unstubAllGlobals();
});

describe('profile place open href', () => {
  it('opens a profile face and skips shelves, posts, and writing hops', () => {
    expect(profileFaceAccountId('/@alice.testnet')).toBe('alice.testnet');
    expect(isProfilePlaceOpenHref('/@alice.testnet')).toBe(true);
    expect(isProfilePlaceOpenHref('/@alice.testnet?from=home')).toBe(true);
    expect(isProfilePlaceOpenHref('/@alice.testnet/writing')).toBe(false);
    expect(isProfilePlaceOpenHref('/@alice.testnet/posts/1')).toBe(false);
    expect(isProfilePlaceOpenHref('/@alice.testnet?shelf=%2Fwriting')).toBe(
      false
    );
    expect(isProfilePlaceOpenHref('/home')).toBe(false);
  });

  it('skips the cover for the same face and the protocol pair switch', () => {
    expect(profilePlaceClickShouldOpen('/home', '/@alice.testnet')).toBe(true);
    expect(
      profilePlaceClickShouldOpen('/@alice.testnet', '/@alice.testnet')
    ).toBe(false);
    expect(
      profilePlaceClickShouldOpen(
        `/@${GOVERNANCE_DAO_ACCOUNT}`,
        `/@${TREASURY_DAO_ACCOUNT}`
      )
    ).toBe(false);
  });
});

describe('profile place open and close', () => {
  it('paints from the seed, then closes', () => {
    installBrowserStubs();
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice Anderson',
      avatarUrl: 'https://cdn.test/a.png',
    });
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    expect(readProfilePlace()).toMatchObject({
      accountId: 'alice.testnet',
      seed: { displayName: 'Alice Anderson' },
    });
    closeProfilePlace();
    expect(readProfilePlace()).toBeNull();
  });

  it('keeps the cover while the origin path is still showing', () => {
    expect(
      profilePlaceLeftOpen({
        originPath: '/home',
        pathname: '/home',
        accountId: 'alice.testnet',
      })
    ).toBe(false);
    expect(
      profilePlaceLeftOpen({
        originPath: '/home',
        pathname: '/@alice.testnet',
        accountId: 'alice.testnet',
      })
    ).toBe(false);
    expect(
      profilePlaceLeftOpen({
        originPath: '/home',
        pathname: '/discover',
        accountId: 'alice.testnet',
      })
    ).toBe(true);
  });

  it('opens through the shared helper and still navigates', () => {
    installBrowserStubs();
    const push = vi.fn();
    openProfilePlace({ push }, '/@alice.testnet', {
      seed: { accountId: 'alice.testnet', displayName: 'Alice' },
    });
    expect(readProfilePlace()?.accountId).toBe('alice.testnet');
    expect(push).toHaveBeenCalledWith('/@alice.testnet');
    const other = vi.fn();
    navigateAppHref({ push: other }, '/messages');
    expect(other).toHaveBeenCalledWith('/messages');
  });

  it('closes on the explicit missing-account mark', () => {
    const root = {
      querySelector(selector: string) {
        return selector === '[data-account-not-found="true"]' ? {} : null;
      },
      querySelectorAll() {
        return [];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('missing.testnet', root)).toBe(true);
  });

  it('waits for the server hero and face avatar to decode before swapping', () => {
    const undecoded = {
      closest: () => null,
      getAttribute: (name: string) =>
        name === 'data-hero-layout' ? 'known' : null,
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') {
          return {
            classList: { contains: () => false },
            querySelector: (inner: string) =>
              inner === 'img' ? { complete: false } : null,
          };
        }
        return null;
      },
    };
    const waiting = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place')) return null;
        return null;
      },
      querySelectorAll() {
        return [undecoded];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', waiting)).toBe(false);

    const decoded = {
      closest: () => null,
      getAttribute: (name: string) => {
        if (name === 'data-hero-layout') return 'known';
        if (name === 'data-avatar-mode') return 'standard';
        return null;
      },
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') {
          return {
            classList: { contains: (token: string) => token === 'is-loaded' },
            querySelector: () => null,
          };
        }
        return null;
      },
    };
    const ready = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        return null;
      },
      querySelectorAll() {
        return [decoded];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', ready)).toBe(true);
  });

  it('lets a decoded known server face drop an unknown-layout cover immediately', () => {
    const coverUnknown = {
      getAttribute: (name: string) =>
        name === 'data-hero-layout' ? 'unknown' : null,
      querySelector: () => null,
    };
    const decodedServer = {
      closest: () => null,
      getAttribute: (name: string) => {
        if (name === 'data-hero-layout') return 'known';
        if (name === 'data-face-media') return 'ready';
        if (name === 'data-avatar-mode') return 'standard';
        return null;
      },
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') {
          return {
            classList: { contains: (token: string) => token === 'is-loaded' },
            querySelector: () => null,
          };
        }
        return null;
      },
    };
    const root = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place')) return coverUnknown;
        return null;
      },
      querySelectorAll() {
        return [decodedServer];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', root)).toBe(true);
  });

  it('swaps after the 300ms decode cap even if the server face is still waiting on media', () => {
    const late = {
      closest: () => null,
      getAttribute: (name: string) => {
        if (name === 'data-hero-layout') return 'known';
        if (name === 'data-face-media') return 'late';
        if (name === 'data-avatar-mode') return 'standard';
        return null;
      },
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') {
          return {
            classList: { contains: () => false },
            querySelector: (inner: string) =>
              inner === 'img' ? { complete: false } : null,
          };
        }
        if (selector.includes('portfolio-profile-banner')) {
          return { complete: false };
        }
        return null;
      },
    };
    const root = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        return null;
      },
      querySelectorAll() {
        return [late];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', root)).toBe(true);
  });

  it('keeps the cover until the live face has the painted membership marks', () => {
    const decodedAvatar = {
      classList: { contains: (token: string) => token === 'is-loaded' },
      querySelector: () => null,
    };
    const livePending = {
      closest: () => null,
      getAttribute: (name: string) => {
        if (name === 'data-hero-layout') return 'known';
        if (name === 'data-avatar-mode') return 'standard';
        return null;
      },
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') return decodedAvatar;
        if (selector.includes('is-pending')) return {};
        return null;
      },
    };
    const coverResolved = {
      getAttribute: (name: string) => {
        if (name === 'data-hero-layout') return 'known';
        if (name === 'data-avatar-mode') return 'standard';
        return null;
      },
      querySelector: (selector: string) =>
        selector.includes('is-pending') ? null : {},
    };
    const waiting = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place')) return coverResolved;
        return null;
      },
      querySelectorAll() {
        return [livePending];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', waiting)).toBe(false);

    const liveResolved = {
      ...livePending,
      querySelector: (selector: string) => {
        if (selector === '.portfolio-identity') return {};
        if (selector === '.portfolio-avatar') return decodedAvatar;
        return null;
      },
    };
    const ready = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place')) return coverResolved;
        return null;
      },
      querySelectorAll() {
        return [liveResolved];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', ready)).toBe(true);
  });
});

describe('viewer caches on account switch', () => {
  it('clears owner marks and relationship, and keeps the public face', () => {
    seedPublicProfileFace({
      accountId: 'alice.testnet',
      displayName: 'Alice',
    });
    writeOwnerPayoutMarks({
      ...emptyOwnerPayoutMarks('alice.testnet'),
      claimableYocto: '1',
    });
    writeViewerRelationship({
      pageAccountId: 'bob.testnet',
      viewerAccountId: 'alice.testnet',
      viewerStanding: true,
      theyStandWithViewer: false,
      viewerEndorsed: false,
      viewerEndorsementTopics: [],
    });
    clearViewerAppCaches();
    expect(peekOwnerPayoutMarks('alice.testnet')).toBeUndefined();
    expect(
      readViewerRelationship('alice.testnet', 'bob.testnet')
    ).toBeUndefined();
    expect(peekPublicProfileFace('alice.testnet')?.displayName).toBe('Alice');
  });
});

describe('owner payout marks prefetch gate', () => {
  it('only preloads owner payout marks for the signed-in account', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
      },
    });
    try {
      expect(shouldPreloadOwnerPayoutMarks('alice.testnet')).toBe(false);

      storage.set(APP_WALLET_ACCOUNT_KEY, 'alice.testnet');
      expect(shouldPreloadOwnerPayoutMarks('bob.testnet')).toBe(false);
      expect(shouldPreloadOwnerPayoutMarks('Alice.Testnet')).toBe(true);

      storage.delete(APP_WALLET_ACCOUNT_KEY);
      storage.set(E2E_WALLET_ACCOUNT_KEY, 'owner.testnet');
      expect(shouldPreloadOwnerPayoutMarks('other.testnet')).toBe(false);
      expect(shouldPreloadOwnerPayoutMarks('owner.testnet')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('profile place cover seat and pre-commit Back cancellation', () => {
  function installHistoryWindow(
    initialPath = '/home',
    initialState: Record<string, unknown> = {
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: ['home-tree'],
    }
  ) {
    const entries: Array<{ state: unknown; url: string }> = [
      { state: initialState, url: initialPath },
    ];
    let index = 0;
    const dataset: Record<string, string> = {};
    const location = {
      origin: 'https://onsocial.test',
      get pathname() {
        return (entries[index]?.url ?? '/').split('?')[0] ?? '/';
      },
      get search() {
        const q = (entries[index]?.url ?? '').indexOf('?');
        return q === -1 ? '' : (entries[index]?.url ?? '').slice(q);
      },
    };
    const history = {
      get state() {
        return entries[index]?.state ?? null;
      },
      pushState: vi.fn(
        (state: unknown, _unused: string, url?: string | URL | null) => {
          entries.splice(index + 1);
          entries.push({ state, url: String(url ?? '') });
          index = entries.length - 1;
        }
      ),
      replaceState: vi.fn(
        (state: unknown, _unused: string, url?: string | URL | null) => {
          entries[index] = { state, url: String(url ?? '') };
        }
      ),
    };
    vi.stubGlobal('window', { history, location });
    vi.stubGlobal('document', {
      documentElement: { dataset },
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    return { entries, history, location };
  }

  it('pushes a frame-0 __NA cover seat and marks it live until Next replaces it', () => {
    const { entries, history } = installHistoryWindow('/home');
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    expect(history.pushState).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(2);
    expect(entries[1]?.url).toBe('/@alice.testnet');
    expect(entries[1]?.state).toMatchObject({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: ['home-tree'],
      [PROFILE_PLACE_COVER_STATE_KEY]: 'alice.testnet',
    });
    expect(isProfilePlaceCoverSeatLive('alice.testnet')).toBe(true);
    expect(readProfilePlace()).toMatchObject({
      accountId: 'alice.testnet',
      originHref: '/home',
      hasCoverHistorySeat: true,
    });

    // Next's HistoryUpdater upgrades matching URLs via replaceState without the cover marker.
    history.replaceState(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['alice-tree'] },
      '',
      '/@alice.testnet'
    );
    expect(isProfilePlaceCoverSeatLive('alice.testnet')).toBe(false);
  });

  it('replaces an uncommitted cover seat when tapping another profile before commit', () => {
    const { entries, history } = installHistoryWindow('/home');
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    expect(entries).toHaveLength(2);
    expect(requestProfilePlaceOpen('/@bob.testnet')).toBe(true);
    expect(history.pushState).toHaveBeenCalledTimes(1);
    expect(history.replaceState).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(2);
    expect(entries[1]?.url).toBe('/@bob.testnet');
    expect(readProfilePlace()).toMatchObject({
      accountId: 'bob.testnet',
      originHref: '/home',
      hasCoverHistorySeat: true,
    });
  });

  it('skips pushing a cover seat on replace navigation or over place/media/back-stack entries', () => {
    const { history } = installHistoryWindow('/home', {
      __NA: true,
      onsocialPostLayer: true,
    });
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    expect(history.pushState).not.toHaveBeenCalled();
    expect(isProfilePlaceCoverSeatLive('alice.testnet')).toBe(false);

    resetProfilePlaceForTests();
    const sheet = installHistoryWindow('/home', {
      __NA: true,
      osBackStack: true,
    });
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    expect(sheet.history.pushState).not.toHaveBeenCalled();

    resetProfilePlaceForTests();
    const clean = installHistoryWindow('/home');
    const replace = vi.fn();
    openProfilePlace({ push: vi.fn(), replace }, '/@alice.testnet', {
      replace: true,
    });
    expect(clean.history.pushState).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith('/@alice.testnet');
  });

  it('arms a late-commit guard and aborts in-flight client prefetch on early Back cancel', async () => {
    installHistoryWindow('/home');
    const signals: AbortSignal[] = [];
    const fetchMock = vi.fn(
      (_input: unknown, init?: { signal?: AbortSignal }) => {
        if (init?.signal) signals.push(init.signal);
        return new Promise<Response>(() => {});
      }
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    void prefetchProfilePlace('alice.testnet');
    expect(signals.length).toBeGreaterThan(0);

    const cancelled = cancelProfilePlaceOpen();
    expect(cancelled).toEqual({
      accountId: 'alice.testnet',
      originHref: '/home',
      hadCoverSeat: true,
    });
    expect(readProfilePlace()).toBeNull();
    expect(signals.every((signal) => signal.aborted)).toBe(true);

    // Late Next commit for the cancelled profile stays guarded if it lands again.
    expect(consumeCancelledProfilePlaceCommit('/home')).toBeNull();
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/home',
    });
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/home',
    });
  });

  it('clears a cancelled-open record when the user opens a new profile or navigates away', () => {
    installHistoryWindow('/home');
    requestProfilePlaceOpen('/@alice.testnet');
    cancelProfilePlaceOpen();

    // Navigating to a different route clears the guard.
    expect(consumeCancelledProfilePlaceCommit('/discover')).toBeNull();
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toBeNull();

    // Explicitly re-opening the same profile clears the guard.
    requestProfilePlaceOpen('/@alice.testnet');
    cancelProfilePlaceOpen();
    requestProfilePlaceOpen('/@alice.testnet');
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toBeNull();
  });

  it('rewinds a profile hop that lands again after Back reached the underlay', () => {
    installHistoryWindow('/discover');
    noteProfileHopReturned('alice.testnet', '/discover?q=night');
    expect(readCancelledProfilePlaceAccountId()).toBe('alice.testnet');
    expect(consumeCancelledProfilePlaceCommit('/discover')).toBeNull();
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/discover?q=night',
    });
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/discover?q=night',
    });
  });

  it('rewinds Back from a profile whose cover closed before the route settled', () => {
    installHistoryWindow('/discover');
    requestProfilePlaceOpen('/@alice.testnet');
    closeProfilePlace();
    expect(readLastProfilePlaceOpen()).toMatchObject({
      accountId: 'alice.testnet',
      settled: false,
    });
    expect(noteUnsettledProfilePlaceReturned('/discover?q=night')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/discover?q=night',
    });
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toEqual({
      accountId: 'alice.testnet',
      originHref: '/discover?q=night',
    });

    requestProfilePlaceOpen('/@alice.testnet');
    markProfilePlaceOpenSettled('alice.testnet');
    expect(noteUnsettledProfilePlaceReturned('/discover?q=night')).toBeNull();
    clearCancelledProfilePlaceCommit();
    expect(consumeCancelledProfilePlaceCommit('/@alice.testnet')).toBeNull();
  });

  it('reuses the live place on a same-account reopen', () => {
    installHistoryWindow('/home');
    expect(requestProfilePlaceOpen('/@alice.testnet')).toBe(true);
    const first = readProfilePlace();
    expect(first).not.toBeNull();
    expect(requestProfilePlaceOpen('/@alice.testnet?essay=harbor')).toBe(true);
    expect(readProfilePlace()).toBe(first);
    expect(readProfilePlace()).toMatchObject({
      accountId: 'alice.testnet',
      href: '/@alice.testnet?essay=harbor',
    });
  });

  it('notifies subscribers with readCancelledProfilePlaceAccountId on early Back', () => {
    installHistoryWindow('/collectibles');
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeProfilePlace(() => {
      seen.push(readCancelledProfilePlaceAccountId());
    });
    try {
      requestProfilePlaceOpen('/@alice.testnet');
      expect(readCancelledProfilePlaceAccountId()).toBeNull();
      cancelProfilePlaceOpen();
      expect(readCancelledProfilePlaceAccountId()).toBe('alice.testnet');
      expect(seen).toEqual([null, 'alice.testnet']);
    } finally {
      unsubscribe();
    }
  });
});
