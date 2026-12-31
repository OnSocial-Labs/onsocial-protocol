import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, '../../..');

function readApp(relativePath: string): string {
  return readFileSync(join(appRoot, relativePath), 'utf8');
}

const chrome = readApp('src/components/panels/sheet-chrome-header.tsx');
const globals = readApp('src/app/globals.css');

const titleSheets = [
  'src/features/rally/portfolio-rally-sheet.tsx',
  'src/features/boost/portfolio-boost-sheet.tsx',
  'src/features/protocol/dao-boost-sheet.tsx',
  'src/components/portfolio/portfolio-support-collect-info-sheet.tsx',
  'src/components/portfolio/portfolio-scarce-earnings-sheet.tsx',
];

const compactSheets = [
  'src/components/os/summon-launcher.tsx',
  'src/features/discover/discover-sheet-header.tsx',
  'src/components/wallet/account-drawer-chrome.tsx',
];

describe('title sheet header', () => {
  it('keeps compact single-line rows on the nav band', () => {
    expect(chrome).toContain("variant = 'compact'");
    expect(chrome).toContain('standing-sheet-header--compact');
    expect(globals).toContain(
      '.standing-sheet-header--compact .standing-sheet-subject-row'
    );
    expect(globals).toMatch(
      /\.standing-sheet-header--compact \.standing-sheet-subject-row \{[^}]*max-height:\s*var\(--os-app-screen-nav-row-height,\s*2\.35rem\)/s
    );
    for (const path of compactSheets) {
      expect(readApp(path)).not.toContain('variant="title"');
    }
  });

  it('keeps the launcher sheet up until the route under it swaps', () => {
    const summon = readApp('src/components/os/summon-launcher.tsx');
    expect(summon).toContain('useDeferSheetCloseUntilRoute');
    expect(summon).toContain('osAppNavHref');
  });

  it('lets stacked payout titles grow and sit the close on the amount', () => {
    const compactAt = globals.indexOf(
      '.standing-sheet-header--compact .standing-sheet-subject-row'
    );
    const titleAt = globals.indexOf(
      '.standing-sheet-header--compact.standing-sheet-header--title'
    );
    expect(compactAt).toBeGreaterThan(-1);
    expect(titleAt).toBeGreaterThan(compactAt);

    const titleBlock = globals.slice(titleAt, titleAt + 2200);
    expect(titleBlock).toContain('height: auto');
    expect(titleBlock).toContain('max-height: none');
    expect(titleBlock).toContain('overflow: visible');
    expect(titleBlock).toContain('var(--os-stamp-size, 0.75rem) * 1.2');
    expect(titleBlock).toContain('var(--os-app-chrome-chip-gap, 0.28rem)');
    expect(titleBlock).toContain('var(--os-sheet-kind-offset)');
    expect(titleBlock).not.toMatch(/height:\s*4\.\d+rem/);

    expect(chrome).toContain("variant === 'title'");
    expect(chrome).toContain('standing-sheet-header--title');

    for (const path of titleSheets) {
      const source = readApp(path);
      expect(source).toContain('variant="title"');
      expect(source).not.toContain('portfolio-support-collect-info-header');
    }
    expect(readApp('src/features/boost/portfolio-boost-sheet.tsx')).toContain(
      'data-sheet-initial-focus-skip=""'
    );
  });
});
