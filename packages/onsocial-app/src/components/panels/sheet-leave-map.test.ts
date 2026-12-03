import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const standing = readFileSync(join(here, 'standing-sheet-header.tsx'), 'utf8');
const network = readFileSync(
  join(here, 'network-orbit-sheet-header.tsx'),
  'utf8'
);
const chrome = readFileSync(join(here, 'sheet-chrome-header.tsx'), 'utf8');
const endorsements = readFileSync(
  join(here, '../overlay/endorsements-overlay-frame.tsx'),
  'utf8'
);
const overlayFallback = readFileSync(
  join(here, '../overlay/overlay-glass-header.tsx'),
  'utf8'
);
const overlayChrome = readFileSync(
  join(here, '../overlay/overlay-panel-chrome.tsx'),
  'utf8'
);
const discover = readFileSync(
  join(here, '../../features/discover/discover-sheet-header.tsx'),
  'utf8'
);
const pageDrawer = readFileSync(
  join(here, '../portfolio/page-content-drawer.tsx'),
  'utf8'
);
const leaderboard = readFileSync(
  join(here, '../../features/leaderboard/leaderboard-sheet.tsx'),
  'utf8'
);
const reputationFacts = readFileSync(
  join(here, '../../features/leaderboard/reputation-facts-sheet.tsx'),
  'utf8'
);

describe('sheet leave map', () => {
  it('uses leading SheetBackButton on Standing / Network / Endorsements overlays', () => {
    for (const src of [standing, network, endorsements, overlayFallback]) {
      expect(src).toContain('SheetBackButton');
      expect(src).not.toContain('SheetCloseButton');
    }
    expect(overlayChrome).toContain('SheetBackButton');
    expect(overlayChrome).not.toContain('SheetCloseButton');
    // Standing masks face dock Back while header ‹ owns leave.
    expect(standing).toContain('useHiddenDockLeave');
  });

  it('uses leading SheetBackButton on Leaderboard; facts hug keeps ×', () => {
    expect(leaderboard).toContain('SheetBackButton');
    expect(leaderboard).toContain('dockBackHidden');
    expect(leaderboard).not.toContain('MultiplyIcon');
    expect(leaderboard).not.toContain("You're #");
    expect(reputationFacts).toContain('SheetCloseButton');
    expect(reputationFacts).not.toContain('SheetBackButton');
  });

  it('keeps SheetChromeHeader dismiss modes for overlay vs drawer', () => {
    expect(chrome).toContain("dismiss?: 'back' | 'close'");
    expect(chrome).toContain("dismiss = 'close'");
    expect(chrome).toContain('SheetBackButton');
    expect(chrome).toContain('SheetCloseButton');
    expect(discover).toContain('dismiss="back"');
  });

  it('keeps trailing SheetCloseButton on the page drawer', () => {
    expect(pageDrawer).toContain('SheetCloseButton');
    expect(pageDrawer).not.toContain('SheetBackButton');
  });
});
