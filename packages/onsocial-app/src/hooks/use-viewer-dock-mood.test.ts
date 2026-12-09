import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('useViewerDockMood', () => {
  it('portfolio dock uses viewer mood unless own-face preview is live', () => {
    const dock = readFileSync(
      join(here, '../components/portfolio/portfolio-summon-dock.tsx'),
      'utf8'
    );
    expect(dock).toContain('useViewerDockMood(pageAccountId)');
    expect(dock).toContain('isOwner && isPreviewingMood');
    expect(dock).toContain(
      'pageContentDrawerPanelStyle(effectiveMood.cssVars)'
    );
    expect(dock).not.toMatch(
      /const dockMoodId = isOwner \? String\(effectiveMood\.id\)/
    );
  });

  it('seeds protocol mood vars before the wallet mood fetch lands', () => {
    const source = readFileSync(join(here, 'use-viewer-dock-mood.ts'), 'utf8');
    expect(source).toContain('portfolioMoodShellStyle(fallbackMood.cssVars)');
    expect(source).toContain(
      'pageContentDrawerPanelStyle(fallbackMood.cssVars)'
    );
    expect(source).toContain('fetchedMoodStyle) return fetchedMoodStyle');
    expect(source).not.toContain(
      'return undefined;\n  }, [accountId, fetchedMoodStyle]);'
    );
  });

  it('viewer wallet mood never pastes computed face shell onto dock chrome', () => {
    const source = readFileSync(
      join(here, 'use-viewer-wallet-mood-vars.ts'),
      'utf8'
    );
    expect(source).not.toContain('usePortfolioMoodVars');
    expect(source).not.toContain('liveShell');
    expect(source).not.toContain('isOnOwnPortfolioPage');
    expect(source).toContain('ViewerWalletMoodSync');
    expect(source).toContain(
      'return contextMood ? snapshotFromMood(contextMood) : fetched'
    );
  });
});
