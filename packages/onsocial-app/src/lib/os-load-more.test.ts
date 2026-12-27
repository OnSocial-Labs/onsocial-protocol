import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appSrc = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('os load more', () => {
  it('uses the ghost sm sheet action as the only Show more control', () => {
    const source = readFileSync(join(appSrc, 'lib/os-load-more.tsx'), 'utf8');
    expect(source).toContain("osLoadMoreClassName = 'os-load-more'");
    expect(source).toContain('variant="ghost"');
    expect(source).toContain('size="sm"');
    expect(source).toContain('borderless');
    expect(source).toContain('OsSheetAction');
  });

  it('wires catalog and feed load-more to OsLoadMore', () => {
    const wiring = [
      'components/portfolio/page-drawer-store.tsx',
      // Personal/guild thread retries via shared reply footer.
      'features/home/thread-reply-load-more-footer.tsx',
      'features/home/post-quotes-panel.tsx',
    ] as const;
    for (const file of wiring) {
      expect(readFileSync(join(appSrc, file), 'utf8')).toContain('OsLoadMore');
    }
  });

  it('pages catalog lists by scroll, with the feed lead and no Show more', () => {
    for (const file of [
      'features/events/events-page-panel.tsx',
      'features/drops/drops-page-panel.tsx',
      'features/collectibles/collectibles-page-panel.tsx',
      'features/market/market-page-panel.tsx',
    ]) {
      const source = readFileSync(join(appSrc, file), 'utf8');
      expect(source).toContain('useInfiniteScrollSentinel');
      expect(source).toContain('INFINITE_SCROLL_LEAD_MARGIN');
      expect(source).toContain('PulsingDots');
      expect(source).not.toContain('Show more');
      expect(source).not.toContain('Show less');
      expect(source).not.toMatch(/Show \{/);
    }
    const collectibles = readFileSync(
      join(appSrc, 'features/collectibles/collectibles-page-panel.tsx'),
      'utf8'
    );
    expect(collectibles).not.toContain('OsLoadMore');
    expect(collectibles).toContain('Couldn’t load more.');
    const market = readFileSync(
      join(appSrc, 'features/market/market-page-panel.tsx'),
      'utf8'
    );
    expect(market).not.toContain('OsLoadMore');
    expect(market).toContain('salesSentinelRef');
    expect(market).toContain('ttlMs: CATALOG_CACHE_TTL_MS');
    const drops = readFileSync(
      join(appSrc, 'features/drops/drops-page-panel.tsx'),
      'utf8'
    );
    expect(drops).toContain('ttlMs: CATALOG_CACHE_TTL_MS');
    expect(drops).not.toContain('Looking for secondary listings?');
  });

  it('pages DAO proposals by scroll without a Load more button', () => {
    const source = readFileSync(
      join(appSrc, 'features/protocol/dao-workspace-panel.tsx'),
      'utf8'
    );
    expect(source).toContain('useInfiniteScrollSentinel');
    expect(source).toMatch(
      /useInfiniteScrollSentinel\(\{\s*\n\s*scrollRootRef,/
    );
    expect(source).not.toContain('OsLoadMore');
    expect(source).not.toContain('Load more');
  });

  it('pages thread replies by scroll with footer dots', () => {
    const footer = readFileSync(
      join(appSrc, 'features/home/thread-reply-load-more-footer.tsx'),
      'utf8'
    );
    expect(footer).toContain('list-append-pending');
    expect(footer).toContain('PulsingDots');
    for (const file of [
      'features/home/live-personal-post-panel.tsx',
      'features/guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(appSrc, file), 'utf8');
      expect(source).toContain('useInfiniteScrollSentinel');
      expect(source).toContain('ThreadReplyLoadMoreFooter');
      expect(source).not.toContain('Show more replies');
    }
    // Guild thread retries via OsEmptyAction, not OsLoadMore.
    expect(
      readFileSync(
        join(appSrc, 'features/guilds/live-guild-post-panel.tsx'),
        'utf8'
      )
    ).not.toContain('OsLoadMore');
  });

  it('drops leftover Show more class names', () => {
    const sites = [
      'features/market/market-page-panel.tsx',
      'features/drops/drops-page-panel.tsx',
      'features/collectibles/collectibles-page-panel.tsx',
      'components/portfolio/page-drawer-store.tsx',
      'features/protocol/dao-workspace-panel.tsx',
    ] as const;
    for (const file of sites) {
      const source = readFileSync(join(appSrc, file), 'utf8');
      expect(source).not.toContain('market-sales-more');
      expect(source).not.toContain('protocol-feed-more');
      expect(source).not.toContain('daos-discover-more');
    }
    const css = readFileSync(join(appSrc, 'app/globals.css'), 'utf8');
    expect(css).not.toContain('.market-sales-more {');
    expect(css).not.toContain('.protocol-feed-more {');
    expect(css).not.toContain('.daos-discover-more {');
  });
});
