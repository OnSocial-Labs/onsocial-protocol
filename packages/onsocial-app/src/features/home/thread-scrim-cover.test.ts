import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FEED_THREAD_PEEK, threadScrimCover } from './use-feed-thread-band';

const here = dirname(fileURLToPath(import.meta.url));
const sheetSource = readFileSync(
  join(here, 'feed-media-thread-sheet.tsx'),
  'utf8'
);
const glassSheetSource = readFileSync(
  join(here, '../../../../onsocial-ui/src/glass-sheet.tsx'),
  'utf8'
);
const glassCss = readFileSync(
  join(here, '../../../../onsocial-ui/glass-sheet.css'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('threadScrimCover', () => {
  it('stays fully covered at peek and above so the open fade does not grow the blur', () => {
    expect(threadScrimCover(FEED_THREAD_PEEK)).toBe(1);
    expect(threadScrimCover(0.9)).toBe(1);
    expect(threadScrimCover(1)).toBe(1);
  });

  it('scales with coverage only while the band is below peek', () => {
    expect(threadScrimCover(0)).toBe(0);
    expect(threadScrimCover(-0.2)).toBe(0);
    expect(threadScrimCover(FEED_THREAD_PEEK / 2)).toBeCloseTo(0.5);
  });
});

describe('reply drawer blur stack', () => {
  it('uses the band page sheet like soft post overlay (keepDock + page surface)', () => {
    expect(sheetSource).toContain('sizing="band"');
    expect(sheetSource).toContain('surface="page"');
    expect(sheetSource).toContain('keepDock');
    expect(sheetSource).toContain('SheetHeader');
    expect(sheetSource).not.toContain('feed-photo-thread-scrim');
    expect(sheetSource).not.toContain('feed-photo-thread-chrome');
    expect(glassSheetSource).toContain('glass-sheet-band-scrim');
    expect(glassSheetSource).toContain('var(--feed-thread-cover, 1)');
    expect(glassSheetSource).toContain('GLASS_SHEET_BACKDROP_BLUR_PX');
    expect(glassSheetSource).toContain('GLASS_SHEET_OS_PANEL_BLUR_PX');
  });

  it('keeps absolute pane seating and soft-post dock chrome (no glass frost under pill)', () => {
    expect(globalsCss).toContain('--glass-shadow: none');
    expect(glassCss).toContain('box-shadow: var(--glass-shadow, none)');
    expect(glassCss).toContain('border: none');
    expect(glassCss).not.toContain(
      'border: 1px solid var(--glass-border, transparent)'
    );
    expect(glassCss).toContain(
      '.glass-sheet-root--band {\n  position: relative;'
    );
    expect(
      glassCss.slice(glassCss.indexOf('.glass-sheet-root--band {'))
    ).toContain('clip-path: inset(0 round 1.25rem 1.25rem 0 0)');
    expect(globalsCss).toContain(
      '.feed-face-thread-pane {\n    position: absolute;'
    );
    expect(
      globalsCss.slice(globalsCss.indexOf('.feed-face-thread-pane {'))
    ).toContain('bottom: 0;');
    expect(
      globalsCss.slice(globalsCss.indexOf('.feed-face-thread-pane {'))
    ).toContain('height: var(--feed-thread-band, 58%)');
    expect(
      globalsCss.slice(globalsCss.indexOf('.feed-face-thread-pane {'))
    ).toContain('clip-path: inset(0 round 1.25rem 1.25rem 0 0)');
    expect(globalsCss).not.toContain('.feed-photo-thread-host {');
    expect(globalsCss).toMatch(
      /\.feed-photo-slide--thread\.os-media-face--fixed-stage\s+\.os-media-face-body::after \{[\s\S]*?flex: 0 0 var\(--feed-thread-band/
    );
    expect(glassCss).not.toContain('--glass-shadow: 0');
    expect(globalsCss).not.toMatch(
      /\.feed-photo-thread-panel > \.glass-sheet-frost \{/
    );
    expect(globalsCss).not.toContain(
      '.feed-photo-thread-panel {\n  --glass-sheet-body-opacity: 0.92;'
    );
    expect(globalsCss).toMatch(
      /\.feed-photo-thread-body \{\s*padding: 0\.2rem var\(--os-sheet-pad-inline/
    );
    expect(globalsCss).toMatch(
      /\.feed-photo-thread-body \.feed-media-thread-embed \{[\s\S]*?--os-summon-dock-occupied/
    );
    expect(sheetSource).toContain('bodyClassName="feed-photo-thread-body"');
    expect(sheetSource).not.toMatch(
      /bodyClassName="[^"]*os-hug-sheet-body[^"]*"/
    );
    expect(sheetSource).toContain('export function FeedFaceThreadPane');
    expect(globalsCss).toMatch(
      /\.feed-photo-slide--thread\.os-media-face--fixed-stage \.os-media-face-body \{[\s\S]*?padding-bottom: 0;/
    );
    expect(globalsCss).toMatch(
      /\.os-slide-over\.feed-photo-slide--thread\[data-os-slide-over='true'\]\[data-screen-footer='true'\]\s*\.os-app-screen-body \{\s*padding-bottom: 0;/
    );
    expect(globalsCss).toMatch(
      /\.feed-face-thread-pane \.feed-photo-thread-sheet \{\s*height: 100%;/
    );
  });
});
