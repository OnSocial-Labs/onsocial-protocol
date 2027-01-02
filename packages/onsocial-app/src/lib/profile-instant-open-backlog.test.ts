import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appSrc = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(join(appSrc, rel), 'utf8');
}

describe('profile instant-open backlog contracts', () => {
  it('prefetches through createAppCache and writes offers and article presence', () => {
    const source = read('lib/profile-place-prefetch.ts');
    expect(source).toContain('createAppCache');
    expect(source).toContain('prefetchInflight');
    expect(source).not.toContain('new Map');
    expect(source).toContain('fetchPrefetchOffers');
    expect(source).toContain('fetchPrefetchArticlePresence');
    expect(source).toContain('photos: shell?.photos');
    expect(source).toContain('articlePresence');
    expect(source).toContain('offersKnown: true');
    expect(source).toContain('resolvePageAvatarMode(config, null)');
    expect(source).toContain('readPageHeroSourceExplicit(config)');
    expect(source).toContain('resolvePortfolioMood(config)');
    expect(source).toContain('pinsKnown: true');
    expect(source).toContain('fetchCollectionPreferIndexer');
    expect(source).toContain('resolvePinnedDropHold');
    expect(source).toContain('songHoldsCopy');
    expect(source).toContain('seedPinsFromPageMain');
    expect(source).toContain('fetchDaoMembershipsClient');
    expect(source).toContain('prefetchProfilePlacePins');
    const host = read('components/providers/intent-prefetch-host.tsx');
    expect(host).toContain('prefetchProfilePlacePinsHref');
    expect(host).toContain('IntersectionObserver');
    expect(source).not.toContain(
      'Object.keys(config).length > 0 ? resolvePageAvatarMode'
    );
  });

  it('paints About and Writing on the tap from seed or opening chrome', () => {
    const host = read('components/overlay/portfolio-glass-host.tsx');
    expect(host).toContain("panelKey === 'about'");
    expect(host).toContain("panelKey === 'writing'");
    expect(host).toContain('PortfolioAboutOverlayLoading');
    expect(host).toContain('PortfolioWritingOverlayLoading');

    const loading = read('app/[accountId]/@overlay/loading.tsx');
    expect(loading).toContain('OverlayInterceptRoot');
    expect(loading).toContain('PortfolioAboutOverlayLoading');
    expect(loading).toContain('PortfolioWritingOverlayLoading');

    const about = read(
      'components/portfolio/portfolio-about-route-loading.tsx'
    );
    expect(about).toContain('peekPublicProfileFace');
    expect(about).toContain('publicProfileFaceAboutKnown');
    expect(about).toContain('PortfolioAboutPanel');
    expect(about).toContain('photos={seed.photos}');
    expect(about).toContain('prefetchProfilePlace');
    expect(about).toContain('onDockBack={dismiss}');
    expect(about).toContain('useOverlayDismiss');

    const writing = read(
      'components/portfolio/portfolio-writing-route-loading.tsx'
    );
    expect(writing).toContain('startWritingShelfWarm');
    expect(writing).toContain('PortfolioWritingList');
    expect(writing).toContain('writingArticlePath');
    expect(writing).toContain(
      '? filterDeletedPersonalPosts(warm.articles).length'
    );
    expect(writing).toContain(': null;');
    expect(writing).toContain('onDockBack={dismiss}');
    expect(writing).toContain('useOverlayDismiss');

    const opening = read('components/portfolio/writing-shelf-opening.tsx');
    expect(opening).toContain('? filterDeletedPersonalPosts(warm.articles)');
    expect(opening).toContain('articles ? articles.length : null');
    expect(opening).toContain('usePersonalPostDeleteEpoch()');

    const chrome = read('components/portfolio/portfolio-writing-chrome.tsx');
    expect(chrome).toContain('articleCount?: number | null');

    const aboutLink = read('components/portfolio/portfolio-about-link.tsx');
    expect(aboutLink).toContain('openPortfolioFaceOverlay');
    expect(aboutLink).toContain('router.replace');
    expect(aboutLink).not.toContain('pushBrowserUrl');
    expect(aboutLink).toContain('portfolioSwipeOpensPage');
    expect(aboutLink).toContain('subscribeBrowserPath');

    const writingLink = read('components/portfolio/portfolio-writing-link.tsx');
    expect(writingLink).toContain('openPortfolioFaceOverlay');
    expect(writingLink).toContain('router.replace');

    const overlayNav = read('lib/portfolio-face-overlay-nav.ts');
    expect(overlayNav).toContain('pushBrowserUrl');
    expect(overlayNav).not.toContain('restoreHistoryPatch');
    expect(overlayNav).not.toContain('convertOnce');

    const glassHost = read('components/overlay/portfolio-glass-host.tsx');
    expect(glassHost).toContain('history={false}');
  });
});
