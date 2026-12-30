import { describe, expect, it } from 'vitest';
import {
  aboutPath,
  essayLeaveHref,
  parsePortfolioEssayFromParam,
  parsePortfolioEssayParam,
  parseWritingArticleHref,
  portfolioFromEssayPath,
  authorWritingShelfHref,
  collectiblesReturnHref,
  resolveWritingShelfLeaveHref,
  writingOutsideOpenerHref,
  writingShelfBackHref,
  writingShelfOpenerHref,
  isAccountWritingPlace,
  withEssayReturnSearch,
  writingArticlePath,
  isWritingShelfPath,
  writingFromArticleHref,
  writingFromEssayPath,
  writingPath,
  discoverPath,
  isFullPagePanelLayout,
  isOverlayInterceptActive,
  isPortfolioOverlayPath,
  parseOverlayPanelKey,
  parsePortfolioSheetParam,
  parseRallySeasonParam,
  portfolioBoostPath,
  portfolioCollectiblesPath,
  endorsementsHardLoadPath,
  endorsementsPath,
  parsePortfolioEndorsementFocus,
  portfolioEndorsementPath,
  gateContinuePath,
  homeBoostPath,
  homeRallyPath,
  portfolioRallyPath,
  portfolioFeedPath,
  accountIdFromPath,
  networkAccountIdFromPath,
  networkPath,
  resolveOverlayPanelChrome,
  shouldOpenPortfolioGlassOverlay,
} from './overlay-routes';

describe('portfolioCollectiblesPath', () => {
  it('builds the held catalog route and optional kind filter', () => {
    expect(portfolioCollectiblesPath('alice.testnet')).toBe(
      '/@alice.testnet/collectibles'
    );
    expect(portfolioCollectiblesPath('alice.testnet', { kind: 'audio' })).toBe(
      '/@alice.testnet/collectibles?kind=audio'
    );
    expect(portfolioCollectiblesPath('alice.testnet', { kind: 'all' })).toBe(
      '/@alice.testnet/collectibles'
    );
    expect(portfolioCollectiblesPath('alice.testnet', { q: 'night' })).toBe(
      '/@alice.testnet/collectibles?q=night'
    );
    expect(
      portfolioCollectiblesPath('alice.testnet', { kind: 'audio', q: 'jazz' })
    ).toBe('/@alice.testnet/collectibles?kind=audio&q=jazz');
  });
});

describe('portfolioBoostPath', () => {
  it('deep-links the owner boost sheet', () => {
    expect(parsePortfolioSheetParam('boost')).toBe('boost');
    expect(parsePortfolioSheetParam('Boost')).toBe('boost');
    expect(parsePortfolioSheetParam('wallet')).toBeNull();
    expect(portfolioBoostPath('alice.testnet')).toBe(
      '/@alice.testnet?sheet=boost'
    );
  });
});

describe('portfolioRallyPath', () => {
  it('deep-links the owner rally sheet', () => {
    expect(parsePortfolioSheetParam('rally')).toBe('rally');
    expect(parsePortfolioSheetParam('Rally')).toBe('rally');
    expect(portfolioRallyPath('alice.testnet')).toBe(
      '/@alice.testnet?sheet=rally'
    );
    expect(homeRallyPath()).toBe('/home?sheet=rally');
  });

  it('deep-links a specific season, including past rallies', () => {
    expect(homeRallyPath('season-zero')).toBe(
      '/home?sheet=rally&season=season-zero'
    );
    expect(homeRallyPath(null)).toBe('/home?sheet=rally');
    expect(homeRallyPath('not a season')).toBe('/home?sheet=rally');
    expect(parseRallySeasonParam('season-one')).toBe('season-one');
    expect(parseRallySeasonParam(' Season-Two ')).toBe('Season-Two');
    expect(parseRallySeasonParam('../etc')).toBeNull();
    expect(parseRallySeasonParam('')).toBeNull();
    expect(parseRallySeasonParam(null)).toBeNull();
  });
});

describe('homeBoostPath', () => {
  it('deep-links the guest Boost sheet on Home', () => {
    expect(homeBoostPath()).toBe('/home?sheet=boost');
  });
});

describe('gateContinuePath', () => {
  it('keeps Boost and Rally intent after the gate connects', () => {
    expect(gateContinuePath('alice.testnet', '?sheet=boost')).toBe(
      '/@alice.testnet?sheet=boost'
    );
    expect(gateContinuePath('alice.testnet', 'sheet=rally')).toBe(
      '/@alice.testnet?sheet=rally'
    );
    expect(gateContinuePath('alice.testnet', '')).toBe('/@alice.testnet');
  });
});

describe('portfolioFeedPath', () => {
  it('deep-links the page drawer via the one-shot feed anchor', () => {
    expect(portfolioFeedPath('alice.testnet')).toBe(
      '/@alice.testnet#portfolio-feed'
    );
  });
});

describe('endorsementsPath', () => {
  it('defaults to the received rail (bare overlay URL)', () => {
    expect(endorsementsPath('alice.testnet')).toBe(
      '/@alice.testnet/endorsements'
    );
    expect(endorsementsPath('alice.testnet', { mode: 'received' })).toBe(
      '/@alice.testnet/endorsements'
    );
  });

  it('deep-links the given rail', () => {
    expect(endorsementsPath('alice.testnet', { mode: 'given' })).toBe(
      '/@alice.testnet/endorsements?mode=given'
    );
    expect(endorsementsPath('alice.testnet', { mode: 'GIVEN' })).toBe(
      '/@alice.testnet/endorsements?mode=given'
    );
  });

  it('ignores unknown modes', () => {
    expect(endorsementsPath('alice.testnet', { mode: 'mutual' })).toBe(
      '/@alice.testnet/endorsements'
    );
  });
});

describe('portfolioEndorsementPath', () => {
  it('deep-links a legacy spend id on the recipient face', () => {
    expect(
      portfolioEndorsementPath('alice.testnet', {
        id: 'legacy:bob.testnet:alice.testnet:design',
      })
    ).toBe(
      '/@alice.testnet?endorsement=legacy%3Abob.testnet%3Aalice.testnet%3Adesign'
    );
  });

  it('adds issuer when the spend id is a UUID', () => {
    expect(
      portfolioEndorsementPath('alice.testnet', {
        id: '550e8400-e29b-41d4-a716-446655440000',
        issuer: 'bob.testnet',
        topic: 'design',
      })
    ).toBe(
      '/@alice.testnet?endorsement=550e8400-e29b-41d4-a716-446655440000&issuer=bob.testnet'
    );
  });

  it('falls back to issuer + topic when there is no spend id', () => {
    expect(
      portfolioEndorsementPath('alice.testnet', {
        issuer: 'bob.testnet',
        topic: 'design',
      })
    ).toBe('/@alice.testnet?issuer=bob.testnet&topic=design');
  });
});

describe('endorsementsHardLoadPath', () => {
  it('bounces to the bare face when there is no vouch deep link', () => {
    expect(endorsementsHardLoadPath('alice.testnet')).toBe('/@alice.testnet');
    expect(endorsementsHardLoadPath('alice.testnet', {})).toBe(
      '/@alice.testnet'
    );
    expect(endorsementsHardLoadPath('alice.testnet', { mode: 'given' })).toBe(
      '/@alice.testnet'
    );
  });

  it('forwards an app-native vouch deep link to the face', () => {
    expect(
      endorsementsHardLoadPath('alice.testnet', {
        endorsement: '550e8400-e29b-41d4-a716-446655440000',
        issuer: 'bob.testnet',
      })
    ).toBe(
      '/@alice.testnet?endorsement=550e8400-e29b-41d4-a716-446655440000&issuer=bob.testnet'
    );
  });

  it('maps legacy portal endorsementId links onto the face', () => {
    expect(
      endorsementsHardLoadPath('alice.testnet', {
        endorsementId: 'legacy:bob.testnet:alice.testnet:design',
      })
    ).toBe(
      '/@alice.testnet?endorsement=legacy%3Abob.testnet%3Aalice.testnet%3Adesign'
    );
  });

  it('keeps an issuer-only focus and takes the first of repeated keys', () => {
    expect(
      endorsementsHardLoadPath('alice.testnet', {
        issuer: ['bob.testnet', 'carol.testnet'],
        topic: 'design',
      })
    ).toBe('/@alice.testnet?issuer=bob.testnet&topic=design');
  });
});

describe('parsePortfolioEndorsementFocus', () => {
  it('reads endorsement / issuer / topic query keys', () => {
    const params = new URLSearchParams(
      'endorsement=legacy:bob.testnet:alice.testnet:design'
    );
    expect(parsePortfolioEndorsementFocus(params)).toEqual({
      id: 'legacy:bob.testnet:alice.testnet:design',
      issuer: null,
      topic: null,
    });
    expect(
      parsePortfolioEndorsementFocus(
        new URLSearchParams('issuer=bob.testnet&topic=design')
      )
    ).toEqual({
      id: null,
      issuer: 'bob.testnet',
      topic: 'design',
    });
    expect(
      parsePortfolioEndorsementFocus(new URLSearchParams('q=hi'))
    ).toBeNull();
  });
});

describe('networkPath', () => {
  it('builds the bare orbit route', () => {
    expect(networkPath('alice.testnet')).toBe('/@alice.testnet/network');
  });

  it('carries a relationship filter and skips all', () => {
    expect(networkPath('alice.testnet', { filter: 'mutual' })).toBe(
      '/@alice.testnet/network?filter=mutual'
    );
    expect(networkPath('alice.testnet', { filter: 'all' })).toBe(
      '/@alice.testnet/network'
    );
    expect(networkPath('alice.testnet', { filter: 'everything' })).toBe(
      '/@alice.testnet/network'
    );
  });

  it('carries a search query only when it is a real search', () => {
    expect(networkPath('alice.testnet', { q: 'bo' })).toBe(
      '/@alice.testnet/network?q=bo'
    );
    expect(networkPath('alice.testnet', { q: ' b ' })).toBe(
      '/@alice.testnet/network'
    );
  });

  it('combines filter and query', () => {
    expect(networkPath('alice.testnet', { filter: 'outgoing', q: 'bob' })).toBe(
      '/@alice.testnet/network?filter=outgoing&q=bob'
    );
  });
});

describe('networkAccountIdFromPath', () => {
  it('reads the account on the network screen', () => {
    expect(networkAccountIdFromPath('/@alice.testnet/network')).toBe(
      'alice.testnet'
    );
    expect(networkAccountIdFromPath('/@alice.testnet/network/')).toBe(
      'alice.testnet'
    );
    expect(networkAccountIdFromPath('/@a%2Fb.testnet/network')).toBe(
      'a/b.testnet'
    );
  });

  it('ignores other screens', () => {
    expect(
      networkAccountIdFromPath('/@alice.testnet/standing/incoming')
    ).toBeNull();
    expect(networkAccountIdFromPath('/@alice.testnet')).toBeNull();
  });
});

describe('accountIdFromPath', () => {
  it('reads the account from a portfolio screen', () => {
    expect(accountIdFromPath('/@alice.testnet')).toBe('alice.testnet');
    expect(accountIdFromPath('/@alice.testnet/standing/incoming')).toBe(
      'alice.testnet'
    );
    expect(accountIdFromPath('/@a%2Fb.testnet/network')).toBe('a/b.testnet');
  });

  it('ignores app routes', () => {
    expect(accountIdFromPath('/home')).toBeNull();
    expect(accountIdFromPath('/')).toBeNull();
  });
});

describe('aboutPath', () => {
  it('builds the shareable About route', () => {
    expect(aboutPath('alice.testnet')).toBe('/@alice.testnet/about');
  });
});

describe('writingPath', () => {
  it('builds the Writing shelf and article routes', () => {
    expect(writingPath('alice.testnet')).toBe('/@alice.testnet/writing');
    expect(writingArticlePath('alice.testnet', '42')).toBe(
      '/@alice.testnet/writing/42'
    );
  });
});

describe('portfolioFromEssayPath', () => {
  it('marks the real face so dock leave is the essay', () => {
    expect(portfolioFromEssayPath('alice.testnet', '42')).toBe(
      '/@alice.testnet?essay=42'
    );
    expect(parsePortfolioEssayParam('42')).toBe('42');
    expect(parsePortfolioEssayParam('')).toBeNull();
  });

  it('remembers the overlay you left', () => {
    expect(portfolioFromEssayPath('alice.testnet', '42', '/home')).toBe(
      '/@alice.testnet?essay=42&from=%2Fhome'
    );
    expect(parsePortfolioEssayFromParam('/home')).toBe('/home');
    expect(parsePortfolioEssayFromParam('https://evil.test/x')).toBeNull();
    expect(parseWritingArticleHref('/@alice.testnet/writing/42')).toEqual({
      accountId: 'alice.testnet',
      postId: '42',
    });
    expect(parseWritingArticleHref('/@alice.testnet/writing')).toBeNull();
    expect(essayLeaveHref('alice.testnet', '42', '/home')).toBe('/home');
    expect(
      essayLeaveHref('alice.testnet', '42', '/@alice.testnet/writing/42')
    ).toBe('/@alice.testnet/writing/42');
    expect(essayLeaveHref('alice.testnet', '42')).toBe(
      '/@alice.testnet/writing/42'
    );
    expect(writingFromEssayPath('alice.testnet', '42', '/home')).toBe(
      '/@alice.testnet/writing?essay=42&from=%2Fhome'
    );
    expect(
      withEssayReturnSearch(
        '/@alice.testnet/writing/99',
        'essay=42&from=%2Fhome'
      )
    ).toBe('/@alice.testnet/writing/99?essay=42&from=%2Fhome');
    expect(
      isAccountWritingPlace('alice.testnet', '/@alice.testnet/writing')
    ).toBe(true);
    expect(
      isAccountWritingPlace('alice.testnet', '/@alice.testnet/writing/99')
    ).toBe(true);
    expect(isAccountWritingPlace('alice.testnet', '/home')).toBe(false);
    expect(isWritingShelfPath('alice.testnet', '/@alice.testnet/writing')).toBe(
      true
    );
    expect(
      isWritingShelfPath('alice.testnet', '/@alice.testnet/writing/99')
    ).toBe(false);
    expect(writingFromArticleHref('alice.testnet', '99', '/home')).toBe(
      '/@alice.testnet/writing?essay=99&from=%2Fhome'
    );
    expect(
      writingFromArticleHref(
        'alice.testnet',
        '99',
        '/@alice.testnet/writing/42',
        'essay=7&from=%2Fhome'
      )
    ).toBe('/@alice.testnet/writing?essay=7&from=%2Fhome');
  });

  it('authorWritingShelfHref resolves author from sourcePostPath or id', () => {
    expect(
      authorWritingShelfHref({
        authorId: 'alice.testnet',
        pathname: '/collectibles',
      })
    ).toBe('/@alice.testnet/writing?from=%2Fcollectibles');
    expect(
      authorWritingShelfHref({
        authorId: 'alice.testnet',
        pathname: '/@alice.testnet',
      })
    ).toBe('/@alice.testnet/writing');
    expect(
      authorWritingShelfHref({
        sourcePostPath: 'alice.testnet/post/42',
        pathname: '/collectibles',
      })
    ).toBe('/@alice.testnet/writing?essay=42&from=%2Fcollectibles');
    expect(authorWritingShelfHref({ pathname: '/collectibles' })).toBeNull();
  });

  it('writing shelf back returns to the opener, else the face', () => {
    expect(writingShelfBackHref('alice.testnet', '')).toBe('/@alice.testnet');
    expect(writingShelfBackHref('alice.testnet', 'from=%2Fcollectibles')).toBe(
      '/collectibles'
    );
    expect(
      writingShelfBackHref(
        'alice.testnet',
        'from=%2F%40alice.testnet%2Fcollectibles'
      )
    ).toBe('/@alice.testnet/collectibles');
    expect(
      writingShelfBackHref(
        'alice.testnet',
        'from=%2F%40alice.testnet%3Ftab%3Dcollection'
      )
    ).toBe('/@alice.testnet?tab=collection');
    expect(
      writingShelfBackHref('alice.testnet', 'from=%2Fcollection%2Fdrop-1')
    ).toBe('/collection/drop-1');
    expect(
      writingShelfBackHref('alice.testnet', 'from=%2F%40alice.testnet')
    ).toBe('/@alice.testnet');
    expect(
      writingShelfBackHref(
        'alice.testnet',
        'from=%2F%40alice.testnet%2Fwriting%2F9'
      )
    ).toBe('/@alice.testnet');
  });

  it('keeps Collectibles when Writing is opened from an article', () => {
    expect(
      collectiblesReturnHref('/@alice.testnet', 'tab=collection')
    ).toBe('/@alice.testnet?tab=collection');
    expect(
      authorWritingShelfHref({
        authorId: 'alice.testnet',
        pathname: '/@alice.testnet',
        search: 'tab=collection',
      })
    ).toBe('/@alice.testnet/writing?from=%2F%40alice.testnet%3Ftab%3Dcollection');
    expect(
      writingOutsideOpenerHref('/@alice.testnet/writing/9', 'alice.testnet')
    ).toBeNull();
    expect(
      writingOutsideOpenerHref('/collection/drop-1', 'alice.testnet')
    ).toBe('/collection/drop-1');
    expect(
      writingShelfOpenerHref(
        [
          '/@alice.testnet/collectibles',
          '/@alice.testnet/writing/9',
          '/@alice.testnet/writing',
        ],
        'alice.testnet'
      )
    ).toBe('/@alice.testnet/collectibles');
    expect(
      writingShelfOpenerHref(
        [
          '/@alice.testnet?tab=collection',
          '/@alice.testnet/writing/9',
        ],
        'alice.testnet'
      )
    ).toBe('/@alice.testnet?tab=collection');
    expect(
      writingShelfOpenerHref(
        ['/@alice.testnet', '/@alice.testnet/writing/9'],
        'alice.testnet'
      )
    ).toBeNull();
  });

  it('prefers Collectibles over a drop opened from it', () => {
    expect(
      writingShelfOpenerHref(
        [
          '/@alice.testnet/collectibles',
          '/collection/drop-1',
          '/@bob.testnet/writing',
        ],
        'bob.testnet'
      )
    ).toBe('/@alice.testnet/collectibles');
    expect(
      resolveWritingShelfLeaveHref(
        'bob.testnet',
        'from=%2Fcollection%2Fdrop-1',
        ['/@alice.testnet/collectibles', '/collection/drop-1']
      )
    ).toBe('/@alice.testnet/collectibles');
    expect(
      authorWritingShelfHref({
        authorId: 'bob.testnet',
        pathname: '/collection/drop-1',
        openerHref: '/@alice.testnet/collectibles',
      })
    ).toBe(
      '/@bob.testnet/writing?from=%2F%40alice.testnet%2Fcollectibles'
    );
    expect(
      writingShelfOpenerHref(
        ['/drops', '/collection/drop-1', '/@bob.testnet/writing'],
        'bob.testnet'
      )
    ).toBe('/drops');
  });
});

describe('discoverPath', () => {
  it('defaults to bare discover (Moving)', () => {
    expect(discoverPath('alice.testnet')).toBe('/@alice.testnet/discover');
  });

  it('deep-links Profiles from Standings entry', () => {
    expect(discoverPath('alice.testnet', { tab: 'profiles' })).toBe(
      '/@alice.testnet/discover?tab=profiles'
    );
  });

  it('deep-links DAOs catalog tab', () => {
    expect(discoverPath('alice.testnet', { tab: 'daos' })).toBe(
      '/@alice.testnet/discover?tab=daos'
    );
  });

  it('deep-links Guilds browse tab', () => {
    expect(discoverPath('alice.testnet', { tab: 'guilds' })).toBe(
      '/@alice.testnet/discover?tab=guilds'
    );
  });

  it('deep-links Hubs directory tab', () => {
    expect(discoverPath('alice.testnet', { tab: 'hubs' })).toBe(
      '/@alice.testnet/discover?tab=hubs'
    );
  });

  it('combines tab and search query', () => {
    expect(discoverPath('alice.testnet', { tab: 'profiles', q: 'near' })).toBe(
      '/@alice.testnet/discover?tab=profiles&q=near'
    );
  });
});

describe('parseOverlayPanelKey', () => {
  it('parses standing tab routes', () => {
    expect(parseOverlayPanelKey('/@alice.testnet/standing/incoming')).toBe(
      'standing:incoming'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/standing/outgoing')).toBe(
      'standing:outgoing'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/standing/mutual')).toBe(
      'standing:mutual'
    );
  });

  it('defaults bare standing routes to incoming', () => {
    expect(parseOverlayPanelKey('/@alice.testnet/standing')).toBe(
      'standing:incoming'
    );
  });

  it('parses other overlay panels', () => {
    expect(parseOverlayPanelKey('/@alice.testnet/discover')).toBe('discover');
    expect(parseOverlayPanelKey('/@alice.testnet/about')).toBe('about');
    expect(parseOverlayPanelKey('/@alice.testnet/discover?q=test')).toBe(
      'discover'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/feed')).toBe('feed');
    expect(parseOverlayPanelKey('/@alice.testnet/endorsements')).toBe(
      'endorsements'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/reputation')).toBeNull();
    expect(parseOverlayPanelKey('/@alice.testnet/network')).toBe('network');
    expect(parseOverlayPanelKey('/@alice.testnet/network?filter=mutual')).toBe(
      'network'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/collectibles')).toBe(
      'collectibles'
    );
    expect(parseOverlayPanelKey('/@alice.testnet/writing')).toBe('writing');
    expect(parseOverlayPanelKey('/@alice.testnet/writing/42')).toBe(
      'writing:42'
    );
  });

  it('returns null for portfolio root and unrelated paths', () => {
    expect(parseOverlayPanelKey('/@alice.testnet')).toBeNull();
    expect(parseOverlayPanelKey('/@alice.testnet/posts/abc')).toBeNull();
    expect(parseOverlayPanelKey('/discover')).toBeNull();
    expect(parseOverlayPanelKey('/discover?tab=hubs')).toBeNull();
    expect(parseOverlayPanelKey('/home')).toBeNull();
    expect(parseOverlayPanelKey('/writing')).toBeNull();
    expect(parseOverlayPanelKey('/standing')).toBeNull();
  });
});

describe('isPortfolioOverlayPath', () => {
  it('matches overlay drawer paths', () => {
    expect(isPortfolioOverlayPath('/@alice.testnet/discover')).toBe(true);
    expect(isPortfolioOverlayPath('/@alice.testnet/about')).toBe(true);
    expect(isPortfolioOverlayPath('/@alice.testnet/network')).toBe(true);
    expect(isPortfolioOverlayPath('/@alice.testnet/writing')).toBe(true);
    expect(isPortfolioOverlayPath('/@alice.testnet/writing/42')).toBe(false);
  });

  it('does not match full-page panel routes', () => {
    expect(isPortfolioOverlayPath('/@alice.testnet/collectibles')).toBe(false);
    expect(isPortfolioOverlayPath('/@alice.testnet/feed')).toBe(false);
  });

  it('does not match portfolio root', () => {
    expect(isPortfolioOverlayPath('/@alice.testnet')).toBe(false);
  });

  it('does not match the app Discover index', () => {
    expect(isPortfolioOverlayPath('/discover')).toBe(false);
    expect(isPortfolioOverlayPath('/discover?tab=hubs')).toBe(false);
  });
});

describe('isOverlayInterceptActive', () => {
  it('is false for the default @overlay slot (hard refresh)', () => {
    expect(isOverlayInterceptActive([])).toBe(false);
  });

  it('is true when an intercept overlay route is mounted', () => {
    expect(isOverlayInterceptActive(['standing', 'incoming'])).toBe(true);
    expect(isOverlayInterceptActive(['discover'])).toBe(true);
  });
});

describe('isFullPagePanelLayout', () => {
  it('is false when the portfolio page is the active child', () => {
    expect(isFullPagePanelLayout([])).toBe(false);
  });

  it('is true for full-page panel routes', () => {
    expect(isFullPagePanelLayout(['standing', 'incoming'])).toBe(true);
    expect(isFullPagePanelLayout(['network'])).toBe(true);
    expect(isFullPagePanelLayout(['discover'])).toBe(true);
    expect(isFullPagePanelLayout(['about'])).toBe(true);
    expect(isFullPagePanelLayout(['writing'])).toBe(true);
    expect(isFullPagePanelLayout(['writing', '42'])).toBe(true);
    expect(isFullPagePanelLayout(['feed'])).toBe(true);
    expect(isFullPagePanelLayout(['collectibles'])).toBe(true);
    expect(isFullPagePanelLayout(['posts', 'abc'])).toBe(true);
  });
});

describe('shouldOpenPortfolioGlassOverlay', () => {
  it('opens on soft intercept (panel URL, portfolio still mounted)', () => {
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/standing/incoming', [])
    ).toBe(true);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/discover', [])
    ).toBe(true);
    expect(shouldOpenPortfolioGlassOverlay('/@alice.testnet/about', [])).toBe(
      true
    );
    expect(shouldOpenPortfolioGlassOverlay('/@alice.testnet/writing', [])).toBe(
      true
    );
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/writing/42', [])
    ).toBe(false);
  });

  it('does not open on hard refresh full-page panel URLs', () => {
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/standing/incoming', [
        'standing',
        'incoming',
      ])
    ).toBe(false);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/discover', ['discover'])
    ).toBe(false);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/about', ['about'])
    ).toBe(false);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/writing', ['writing'])
    ).toBe(false);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/writing/42', [
        'writing',
        '42',
      ])
    ).toBe(false);
  });

  it('does not open on portfolio root', () => {
    expect(shouldOpenPortfolioGlassOverlay('/@alice.testnet', [])).toBe(false);
  });

  it('does not open for feed (page drawer instead)', () => {
    expect(shouldOpenPortfolioGlassOverlay('/@alice.testnet/feed', [])).toBe(
      false
    );
  });

  it('does not open for collectibles (PanelPage vault)', () => {
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/collectibles', [])
    ).toBe(false);
    expect(
      shouldOpenPortfolioGlassOverlay('/@alice.testnet/collectibles', [
        'collectibles',
      ])
    ).toBe(false);
  });
});

describe('resolveOverlayPanelChrome', () => {
  it('expects toolbar chrome for standing, network, discover, and endorsements', () => {
    expect(resolveOverlayPanelChrome('standing:incoming')).toEqual({
      ariaTitle: 'Standing',
      expectsToolbar: true,
    });
    expect(resolveOverlayPanelChrome('network')).toEqual({
      ariaTitle: 'Network',
      expectsToolbar: true,
    });
    expect(resolveOverlayPanelChrome('discover')).toEqual({
      ariaTitle: 'Discover',
      expectsToolbar: true,
    });
    expect(resolveOverlayPanelChrome('endorsements')).toEqual({
      ariaTitle: 'Endorsements',
      expectsToolbar: true,
    });
  });

  it('uses panel labels for simple overlay panels', () => {
    expect(resolveOverlayPanelChrome('about')).toEqual({
      ariaTitle: 'About',
      hideTitle: true,
      expectsToolbar: false,
    });
    expect(resolveOverlayPanelChrome('writing')).toEqual({
      ariaTitle: 'Writing',
      hideTitle: true,
      expectsToolbar: false,
    });
    expect(resolveOverlayPanelChrome('writing:42')).toBeNull();
    expect(resolveOverlayPanelChrome('reputation')).toBeNull();
    expect(resolveOverlayPanelChrome('collectibles')).toEqual({
      ariaTitle: 'Collectibles',
      title: 'Collectibles',
      expectsToolbar: false,
    });
  });

  it('returns null for unknown keys', () => {
    expect(resolveOverlayPanelChrome(null)).toBeNull();
    expect(resolveOverlayPanelChrome('unknown')).toBeNull();
  });
});
