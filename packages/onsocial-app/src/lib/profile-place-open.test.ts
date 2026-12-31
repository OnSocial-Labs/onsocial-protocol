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

  it('waits for the settled cover before swapping the server face', () => {
    const frame = {
      closest: () => null,
      querySelector: (selector: string) =>
        selector === '.portfolio-identity' ? {} : null,
    };
    const unsettled = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place-settled')) return null;
        return null;
      },
      querySelectorAll() {
        return [frame];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', unsettled)).toBe(false);

    const settled = {
      querySelector(selector: string) {
        if (selector === '[data-account-not-found="true"]') return null;
        if (selector.includes('data-profile-place-settled')) return {};
        return null;
      },
      querySelectorAll() {
        return [frame];
      },
    } as unknown as ParentNode;
    expect(profilePlaceServerFaceReady('alice.testnet', settled)).toBe(true);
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
