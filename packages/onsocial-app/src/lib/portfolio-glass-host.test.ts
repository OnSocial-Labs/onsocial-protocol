import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { OverlayInterceptRoot } from '@/components/overlay/overlay-intercept-root';
import OverlayDefault from '@/app/[accountId]/@overlay/default';
import {
  portfolioPanelIsFullScreen,
  resolveOverlaySlotMode,
  routeKeepsPortfolioGlassSheet,
  shouldKeepStandingGlassHost,
  shouldMountPortfolioGlassHost,
} from './portfolio-glass-host';

describe('resolveOverlaySlotMode', () => {
  it('returns idle for the default parallel slot', () => {
    expect(resolveOverlaySlotMode(createElement(OverlayDefault))).toBe('idle');
    expect(resolveOverlaySlotMode(null)).toBe('idle');
  });

  it('returns intercept for intercept overlay pages', () => {
    expect(
      resolveOverlaySlotMode(
        createElement(OverlayInterceptRoot, null, 'content')
      )
    ).toBe('intercept');
  });
});

describe('shouldMountPortfolioGlassHost', () => {
  it('mounts on soft intercept from profile', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/standing/incoming',
        layoutSegments: [],
        overlaySlotMode: 'intercept',
      })
    ).toBe(true);
  });

  it('mounts when portfolio is still active before slot mode commits', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/discover',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(true);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/writing',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(true);
  });

  it('does not mount on hard refresh full-page panel routes', () => {
    // Face-peek soft open can leave children on the peek with an idle slot —
    // still mount so the Opening cover paints. Hard refresh redirects away.
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/standing/incoming',
        layoutSegments: ['standing', 'incoming'],
        overlaySlotMode: 'idle',
      })
    ).toBe(true);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/discover',
        layoutSegments: ['discover'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/about',
        layoutSegments: ['about'],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/writing',
        layoutSegments: ['writing'],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
  });

  it('does not mount glass for the solid article reader', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/writing/42',
        layoutSegments: ['writing'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/writing/42',
        layoutSegments: [],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
  });

  it('does not mount on portfolio root', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
  });

  it('does not mount for the app Discover index', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/discover',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
  });

  it('does not mount for inline feed scroll redirect', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/feed',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
  });

  it('keeps the network map full screen and still peeks standing over it', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/network',
        layoutSegments: ['network'],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/network',
        layoutSegments: [],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/standing/incoming',
        layoutSegments: ['network'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(true);
  });

  it('mounts face-peek soft intercept while children still name the peek', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/endorsements',
        layoutSegments: ['endorsements'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(true);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/standing/incoming',
        layoutSegments: ['standing', 'incoming'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(true);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/endorsements',
        layoutSegments: ['endorsements'],
        overlaySlotMode: 'idle',
      })
    ).toBe(true);
  });

  it('does not treat writing or about as face peeks over their own underlay', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/writing',
        layoutSegments: ['writing'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/about',
        layoutSegments: ['about'],
        overlaySlotMode: 'intercept',
      })
    ).toBe(false);
  });

  it('does not mount for collectibles PanelPage vault', () => {
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/collectibles',
        layoutSegments: ['collectibles'],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
    expect(
      shouldMountPortfolioGlassHost({
        pathname: '/@alice.testnet/collectibles',
        layoutSegments: [],
        overlaySlotMode: 'idle',
      })
    ).toBe(false);
  });
});

describe('portfolioPanelIsFullScreen', () => {
  it('treats the map as the screen and standing as a sheet', () => {
    expect(portfolioPanelIsFullScreen('network')).toBe(true);
    expect(portfolioPanelIsFullScreen('standing:incoming')).toBe(false);
    expect(portfolioPanelIsFullScreen(null)).toBe(false);
  });
});

describe('routeKeepsPortfolioGlassSheet', () => {
  it('keeps standing and about, and drops the map', () => {
    expect(
      routeKeepsPortfolioGlassSheet('/@alice.testnet/standing/incoming')
    ).toBe(true);
    expect(routeKeepsPortfolioGlassSheet('/@alice.testnet/about')).toBe(true);
    expect(routeKeepsPortfolioGlassSheet('/@alice.testnet/network')).toBe(
      false
    );
    expect(routeKeepsPortfolioGlassSheet('/@alice.testnet')).toBe(false);
  });
});

describe('shouldKeepStandingGlassHost', () => {
  it('drops the sheet when the globe opens the map', () => {
    expect(
      shouldKeepStandingGlassHost({
        panelKey: 'network',
        handoffPhase: null,
      })
    ).toBe(false);
    expect(
      shouldKeepStandingGlassHost({
        panelKey: 'network',
        handoffPhase: 'open',
      })
    ).toBe(false);
  });

  it('holds the sheet only while the map handoff is opening', () => {
    expect(
      shouldKeepStandingGlassHost({
        panelKey: null,
        handoffPhase: 'open',
      })
    ).toBe(true);
    expect(
      shouldKeepStandingGlassHost({
        panelKey: null,
        handoffPhase: null,
      })
    ).toBe(false);
  });
});
