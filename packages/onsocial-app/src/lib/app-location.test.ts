import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  appLocationHref,
  captureUnderlayHref,
  hrefAppLocation,
  isProfileHopLocation,
  isSameAppLocation,
  placeLeaveIsUnderlay,
  profileHopClear,
  profileHopPhase,
  shouldRepairUnderlayHrefOnSheetClosed,
  underlayClearTarget,
  underlayRoutePath,
} from '@/lib/app-location';

const layerSrc = join(
  dirname(fileURLToPath(import.meta.url)),
  '../features/home/post-thread-layer.tsx'
);

describe('app location', () => {
  it('treats pathname + search as the location and drops the hash', () => {
    expect(hrefAppLocation('/market?creator=alice.near#shop')).toBe(
      '/market?creator=alice.near'
    );
    expect(appLocationHref('/market', 'creator=alice.near')).toBe(
      '/market?creator=alice.near'
    );
    expect(appLocationHref('/market', '?creator=alice.near')).toBe(
      '/market?creator=alice.near'
    );
    expect(hrefAppLocation('/@alice.near/collectibles')).toBe(
      '/@alice.near/collectibles'
    );
  });

  it('matches the same query regardless of param order', () => {
    expect(appLocationHref('/market', 'kind=audio&creator=alice.near')).toBe(
      hrefAppLocation('/market?creator=alice.near&kind=audio')
    );
  });

  it('pushes /market to /market?creator= and skips an exact match', () => {
    expect(isSameAppLocation('/market', '', '/market?creator=alice.near')).toBe(
      false
    );
    expect(
      isSameAppLocation(
        '/market',
        'creator=alice.near',
        '/market?creator=alice.near'
      )
    ).toBe(true);
    expect(
      isSameAppLocation(
        '/market',
        'creator=bob.near',
        '/market?creator=alice.near'
      )
    ).toBe(false);
  });

  it('skips a collectibles leave that is already the current URL', () => {
    expect(
      isSameAppLocation(
        '/@alice.near/collectibles',
        '',
        '/@alice.near/collectibles'
      )
    ).toBe(true);
    expect(
      isSameAppLocation(
        '/@alice.near/collectibles',
        'kind=audio',
        '/@alice.near/collectibles'
      )
    ).toBe(false);
    expect(isSameAppLocation('/home', '', '/@alice.near/collectibles')).toBe(
      false
    );
  });

  it('dismisses a leave that targets the place underlay (same series)', () => {
    const series = '/series/alice.near/ink';
    expect(
      placeLeaveIsUnderlay({
        underlay: series,
        pathname: series,
        search: '',
        href: series,
      })
    ).toBe(true);
    expect(
      placeLeaveIsUnderlay({
        underlay: series,
        pathname: series,
        search: '',
        href: '/series/alice.near/other',
      })
    ).toBe(false);
    expect(
      placeLeaveIsUnderlay({
        underlay: '/@alice.near/collectibles',
        pathname: '/@alice.near/collectibles',
        search: '',
        href: '/@alice.near/collectibles',
      })
    ).toBe(true);
    expect(
      placeLeaveIsUnderlay({
        underlay: null,
        pathname: series,
        search: '',
        href: series,
      })
    ).toBe(false);
  });

  it('lands a profile hop when the face drops the essay query', () => {
    const hop = '/@alice.testnet?essay=harbor&from=/discover';
    expect(isProfileHopLocation('/@alice.testnet', '', hop)).toBe(true);
    expect(
      isProfileHopLocation(
        '/@alice.testnet',
        'essay=harbor&from=/discover',
        hop
      )
    ).toBe(true);
    expect(isProfileHopLocation('/discover', 'q=night', hop)).toBe(false);
    expect(
      profileHopPhase('/@alice.testnet', '', hop, false, 'q=night')
    ).toEqual({ landed: true, active: true, abandoned: false });
  });

  it('parks a creator hop only after the search matches', () => {
    const hop = '/market?creator=alice.near';
    expect(isProfileHopLocation('/market', '', hop)).toBe(false);
    expect(isProfileHopLocation('/market', 'creator=alice.near', hop)).toBe(
      true
    );
    expect(isProfileHopLocation('/market', 'creator=bob.near', hop)).toBe(
      false
    );
    expect(isProfileHopLocation('/home', '', hop)).toBe(false);
    expect(isProfileHopLocation('/market', '', null)).toBe(false);
  });

  it('stays in flight only while the pre-hop search is unchanged', () => {
    const hop = '/market?creator=alice.near';
    expect(profileHopPhase('/market', '', hop, false, '')).toEqual({
      landed: false,
      active: true,
      abandoned: false,
    });
    expect(
      profileHopPhase('/market', 'creator=alice.near', hop, false, '')
    ).toEqual({ landed: true, active: true, abandoned: false });
    expect(profileHopPhase('/market', 'sort=ending', hop, false, '')).toEqual({
      landed: false,
      active: false,
      abandoned: true,
    });
    expect(profileHopPhase('/home', '', hop, false, '')).toEqual({
      landed: false,
      active: false,
      abandoned: false,
    });
  });

  it('abandons a hop that never matches and keeps a landed shop across search edits', () => {
    const hop = '/market?creator=alice.near';
    const base = {
      sawProfileHop: false,
      pathname: '/market',
      underlayPath: '/market',
      profileHop: hop,
      search: 'sort=ending',
      hopStartSearch: '',
      popped: false,
      timedOut: false,
      phase: profileHopPhase('/market', 'sort=ending', hop, false, ''),
    };
    expect(profileHopClear(base)).toBe('abandon');
    expect(
      profileHopClear({
        ...base,
        search: '',
        phase: profileHopPhase('/market', '', hop, false, ''),
        timedOut: true,
      })
    ).toBe('abandon');

    const landed = profileHopPhase(
      '/market',
      'creator=alice.near&sort=ending',
      hop,
      true,
      ''
    );
    expect(landed).toEqual({
      landed: false,
      active: true,
      abandoned: false,
    });
    expect(
      profileHopClear({
        ...base,
        sawProfileHop: true,
        search: 'creator=alice.near&sort=ending',
        phase: landed,
      })
    ).toBeNull();
    expect(
      profileHopClear({
        ...base,
        sawProfileHop: true,
        search: '',
        phase: profileHopPhase('/market', '', hop, true, ''),
      })
    ).toBeNull();
    expect(
      profileHopClear({
        ...base,
        sawProfileHop: true,
        search: '',
        popped: true,
        phase: profileHopPhase('/market', '', hop, true, ''),
      })
    ).toBe('return');
  });

  it('parks a path-only collectibles hop on that pathname', () => {
    const hop = '/@alice.near/collectibles';
    expect(isProfileHopLocation('/@alice.near/collectibles', '', hop)).toBe(
      true
    );
    expect(
      isProfileHopLocation('/@alice.near/collectibles', 'kind=audio', hop)
    ).toBe(true);
    expect(isProfileHopLocation('/market', '', hop)).toBe(false);
  });

  it('keeps Market filters on the underlay and matches the route without them', () => {
    expect(captureUnderlayHref('/market', 'kind=audio&sort=price-asc')).toBe(
      '/market?kind=audio&sort=price-asc'
    );
    expect(captureUnderlayHref('/market', '?sort=price-asc&kind=audio')).toBe(
      '/market?kind=audio&sort=price-asc'
    );
    expect(underlayRoutePath('/market?kind=audio&sort=price-asc')).toBe(
      '/market'
    );
    expect(underlayRoutePath('/market')).toBe('/market');
    expect(underlayRoutePath(null)).toBeNull();
    expect(
      underlayClearTarget(
        '/market?kind=audio&sort=price-asc',
        '/collection/night-drive',
        ''
      )
    ).toBe('/market?kind=audio&sort=price-asc');
    expect(
      underlayClearTarget('/market?kind=audio&sort=price-asc', '/market', '')
    ).toBe('/market?kind=audio&sort=price-asc');
    expect(underlayClearTarget('/discover', '/discover', 'q=night')).toBe(
      '/discover?q=night'
    );
    // Overlay path still showing after close without a pending history.back.
    expect(
      shouldRepairUnderlayHrefOnSheetClosed({
        liveHref: '/@alice.near/posts/1',
        targetHref: '/discover',
        closePopPending: false,
      })
    ).toBe(true);
    expect(
      shouldRepairUnderlayHrefOnSheetClosed({
        liveHref: '/@alice.near/posts/1',
        targetHref: '/discover',
        closePopPending: true,
      })
    ).toBe(false);
    expect(
      shouldRepairUnderlayHrefOnSheetClosed({
        liveHref: '/discover',
        targetHref: '/discover',
        closePopPending: false,
      })
    ).toBe(false);
    const hop = '/market?creator=alice.near';
    const filtered = '/market?kind=audio&sort=price-asc';
    expect(
      profileHopClear({
        phase: profileHopPhase(
          '/market',
          'kind=audio&sort=price-asc',
          hop,
          true,
          ''
        ),
        sawProfileHop: true,
        pathname: '/market',
        underlayPath: filtered,
        profileHop: hop,
        search: 'kind=audio&sort=price-asc',
        hopStartSearch: 'kind=audio&sort=price-asc',
        popped: true,
        timedOut: false,
      })
    ).toBe('return');
    expect(
      profileHopClear({
        phase: profileHopPhase(
          '/market',
          'kind=audio&sort=ending',
          hop,
          true,
          'kind=audio'
        ),
        sawProfileHop: true,
        pathname: '/market',
        underlayPath: '/market?kind=audio',
        profileHop: hop,
        search: 'kind=audio&sort=ending',
        hopStartSearch: 'kind=audio',
        popped: false,
        timedOut: false,
      })
    ).toBeNull();
  });

  it('both place-leave pushes compare pathname and search', () => {
    const layer = readFileSync(layerSrc, 'utf8');
    expect(layer).not.toContain('path !== pathname');
    const pushes = layer.match(
      /isSameAppLocation\(pathname, routerSearch, href\)/g
    );
    expect(pushes).toHaveLength(2);
    expect(layer).toContain('profileHopPhase');
    expect(layer).toContain('profileHopClear');
    const clear = layer.slice(
      layer.indexOf('const hopClear = profileHopClear('),
      layer.indexOf('const mediaFaceCovered')
    );
    expect(clear).toContain('setProfileHop(null)');
    expect(clear).toContain('profileHopRef.current = null');
    expect(clear).not.toContain('pendingHopRestoreRef.current = false');
    expect(layer).toContain('pathname !== underlay');
    expect(layer).toContain(
      "window.addEventListener('popstate', cancelIfAborted)"
    );
  });
});
