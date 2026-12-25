import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const collectiblesSrc = dirname(fileURLToPath(import.meta.url));

describe('collectibles loading contract', () => {
  it('derives cold, refresh, append, and error presentation from the shared contract', () => {
    const source = readFileSync(
      join(collectiblesSrc, 'collectibles-page-panel.tsx'),
      'utf8'
    );

    expect(source).toContain('resolveAppLoadingPresentation');
    expect(source).toContain('loadingPresentation');
    expect(source).toContain('showVaultSkeleton');
    expect(source).toContain('showRefreshOverlay');
    expect(source).toContain('showStateError');
  });

  it('keeps painted vault rows during refresh and appends via footer dots', () => {
    const source = readFileSync(
      join(collectiblesSrc, 'collectibles-page-panel.tsx'),
      'utf8'
    );
    const skeletonSource = readFileSync(
      join(collectiblesSrc, 'collectibles-library-skeleton.tsx'),
      'utf8'
    );

    expect(source).toContain("hasPaintedRows ? 'refreshing' : 'cold'");
    expect(source).toContain("loadingPresentation === 'preserve'");
    expect(source).toContain('list-append-pending');
    expect(source).toContain('PulsingDots');
    expect(source).toContain('INFINITE_SCROLL_LEAD_MARGIN');
    expect(source).not.toContain('OsLoadMore');
    expect(source).not.toContain('Show more');
    expect(source).toContain('refreshing={loadingPresentation ===');
    const librarySource = readFileSync(
      join(collectiblesSrc, 'collectibles-vault-library.tsx'),
      'utf8'
    );
    expect(librarySource).toContain('countsReady');
    expect(source).toContain('countsReady={!holdings.hasMore}');
    expect(librarySource).toContain("refreshing ? ' is-refreshing' : ''");
    expect(librarySource).not.toContain('collectibles-library--refreshing');
    const cssSource = readFileSync(
      join(collectiblesSrc, '../../app/globals.css'),
      'utf8'
    );
    expect(cssSource).toContain('.collectibles-library.is-refreshing');
    expect(cssSource).not.toContain('collectibles-library--refreshing');
    expect(source).not.toContain('CollectiblesLibraryAppendSkeleton');
    expect(source).not.toContain('append-skeleton');
    expect(skeletonSource).not.toContain(
      'data-collectibles-library-append-skeleton'
    );
    expect(skeletonSource).toContain('collectibles-holding-row--skeleton');
  });

  it('uses the same query-aware vault shell for route loading', () => {
    const loadingSource = readFileSync(
      join(collectiblesSrc, 'collectibles-loading-screen.tsx'),
      'utf8'
    );

    expect(loadingSource).toContain('CollectiblesLibrarySkeleton');
    expect(loadingSource).toContain('CollectiblesFilterToolbar');
    expect(loadingSource).toContain('collectiblesVaultKnownEmpty');
    expect(loadingSource).toContain('inventoryKnownHeld');
    expect(loadingSource).toContain('data-collectibles-loading-screen');
    const panelSource = readFileSync(
      join(collectiblesSrc, 'collectibles-page-panel.tsx'),
      'utf8'
    );
    expect(panelSource).toContain('isCurrentLoadingRequest');
    expect(panelSource).toContain('inventoryKnownHeld');
    expect(loadingSource).toContain('VAULT_PAGE_CLASS');
    const routeLoading = readFileSync(
      join(collectiblesSrc, '../../app/[accountId]/collectibles/loading.tsx'),
      'utf8'
    );
    expect(routeLoading).toContain('resolveCollectiblesVaultHeldChrome');
    const vaultPage = readFileSync(
      join(collectiblesSrc, '../../app/[accountId]/collectibles/page.tsx'),
      'utf8'
    );
    expect(vaultPage).toContain('resolveCollectiblesVaultHeldChrome');
    const osPage = readFileSync(
      join(collectiblesSrc, '../../app/(app)/collectibles/page.tsx'),
      'utf8'
    );
    expect(osPage).toContain('walletAccountHintFromCookie');
    expect(osPage).toContain('redirect(');
    const osEntry = readFileSync(
      join(collectiblesSrc, 'collectibles-os-entry.tsx'),
      'utf8'
    );
    expect(osEntry).toContain('isLoading');
    expect(panelSource).toContain('walletLoading');
  });

  it('keeps search on the URL and shows looking / no-match seats', () => {
    const source = readFileSync(
      join(collectiblesSrc, 'collectibles-page-panel.tsx'),
      'utf8'
    );

    expect(source).toContain('SEARCH_DRAFT_DEBOUNCE_MS');
    expect(source).toContain('collectiblesQueryPath');
    expect(source).toContain('emptyCopy.lookingForMatches');
    expect(source).toContain('emptyCopy.noMatches');
    expect(source).toContain('Clear search');
    expect(source).toContain('emptyCopy.youreOffline');
    expect(source).toContain('emptyCopy.couldntSearch');
    expect(source).toContain('!liveListError');
    expect(source).toContain('liveListError &&');
    expect(source).toContain('hasPaintedRows');
  });

  it('gates full-vault fetch on settled search and soft-holds empty misses', () => {
    const source = readFileSync(
      join(collectiblesSrc, 'collectibles-page-panel.tsx'),
      'utf8'
    );

    expect(source).toContain('discoveryFetchActive');
    expect(source).toContain('settledSearch.trim().length > 0');
    expect(source).toContain(
      'settledSearch === trimmedSearch || settledSearch.length > 0'
    );
    expect(source).toContain('creatorDisplayName');
  });
});
