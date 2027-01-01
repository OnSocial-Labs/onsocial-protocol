import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearViewerAppCaches } from '@/lib/app-cache';
import {
  GOVERNANCE_DAO_ACCOUNT,
  TREASURY_DAO_ACCOUNT,
} from '@/lib/app-config';
import {
  peekOwnerPayoutMarks,
  writeOwnerPayoutMarks,
  emptyOwnerPayoutMarks,
} from '@/lib/owner-payout-marks-cache';
import {
  closeProfilePlace,
  isProfilePlaceOpenHref,
  navigateAppHref,
  profilePlaceClickShouldOpen,
  openProfilePlace,
  profileFaceAccountId,
  profilePlaceLeftOpen,
  profilePlaceServerFaceReady,
  readProfilePlace,
  requestProfilePlaceOpen,
  resetProfilePlaceForTests,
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
import { shouldPreloadOwnerPayoutMarks } from '@/lib/profile-place-prefetch';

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
    expect(readViewerRelationship('alice.testnet', 'bob.testnet')).toBeUndefined();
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
