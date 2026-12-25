import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dropsSrc = dirname(fileURLToPath(import.meta.url));

describe('drops loading contract', () => {
  it('derives cold, refresh, append, and error presentation from the shared contract', () => {
    const source = readFileSync(join(dropsSrc, 'drops-page-panel.tsx'), 'utf8');

    expect(source).toContain('resolveAppLoadingPresentation');
    expect(source).toContain('showCatalogSkeleton');
    expect(source).toContain('catalogRefreshing');
    expect(source).toContain('showAppendPending');
    expect(source).toContain("loadingPresentation === 'append-pending'");
    expect(source).toContain('PulsingDots');
    expect(source).toContain('errorPresentation');
    expect(source).not.toContain('showAppendSkeleton');
  });

  it('shows footer pending dots without replacing painted drops', () => {
    const source = readFileSync(join(dropsSrc, 'drops-page-panel.tsx'), 'utf8');

    expect(source).toContain(
      "resolveAppLoadingPresentation(hasPaintedRows ? 'appending' : 'cold'"
    );
    expect(source).toContain('list-append-pending');
    expect(source).toContain('INFINITE_SCROLL_LEAD_MARGIN');
    expect(source).toContain("failed && errorPresentation === 'overlay'");
  });

  it('paints in-panel cold with the shared catalog skeleton height', () => {
    const panelSource = readFileSync(
      join(dropsSrc, 'drops-page-panel.tsx'),
      'utf8'
    );

    expect(panelSource).toContain('DROPS_CATALOG_SKELETON_ROWS');
    expect(panelSource).toContain('MarketListSkeleton');
    expect(panelSource).toContain('variant="drops"');
  });

  it('keeps search on the URL and shows looking / no-match seats', () => {
    const panelSource = readFileSync(
      join(dropsSrc, 'drops-page-panel.tsx'),
      'utf8'
    );

    expect(panelSource).toContain('SEARCH_DRAFT_DEBOUNCE_MS');
    expect(panelSource).toContain('dropsQueryPath');
    expect(panelSource).toContain('emptyCopy.lookingForMatches');
    expect(panelSource).toContain('emptyCopy.noMatches');
    expect(panelSource).toContain('Clear search');
    expect(panelSource).not.toContain('dropsItemMatchesQuery');
    expect(panelSource).toContain('emptyCopy.youreOffline');
    expect(panelSource).toContain('emptyCopy.couldntSearch');
  });

  it('keeps painted rows while search refines — no skeleton dance', () => {
    const panelSource = readFileSync(
      join(dropsSrc, 'drops-page-panel.tsx'),
      'utf8'
    );

    expect(panelSource).toContain('keepPainted');
    expect(panelSource).toContain('softSearchMiss');
    expect(panelSource).toContain('leaveLens === nextLens');
    expect(panelSource).toContain('sameViewer');
    expect(panelSource).toContain("nextSort === 'saved' ? viewer : ''");
    expect(panelSource).toContain('showCatalogEmpty');
    expect(panelSource).toContain('searchSettled &&');
    expect(panelSource).toContain('(loading || refreshing)');
  });
});
