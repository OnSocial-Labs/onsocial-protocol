import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const host = readFileSync(join(__dirname, 'person-peek-host.tsx'), 'utf8');
const providers = readFileSync(
  join(__dirname, '../providers/app-providers.tsx'),
  'utf8'
);
const orbitContext = readFileSync(
  join(__dirname, '../panels/network-orbit-context.tsx'),
  'utf8'
);
const orbitContent = readFileSync(
  join(__dirname, '../panels/network-orbit-content.tsx'),
  'utf8'
);
const listRow = readFileSync(
  join(__dirname, '../panels/profile-social-list-row.tsx'),
  'utf8'
);
const catalog = readFileSync(
  join(__dirname, '../../features/discover/discover-catalog-results.tsx'),
  'utf8'
);
const launcherPeek = readFileSync(
  join(__dirname, '../launcher-home/launcher-peek-row.tsx'),
  'utf8'
);
const catchUpPanel = readFileSync(
  join(__dirname, '../../features/home/thread-catch-up-panel.tsx'),
  'utf8'
);

describe('PersonPeekHost contract', () => {
  it('exposes stable actions and one sheet', () => {
    expect(host).toContain('export function PersonPeekHost');
    expect(host).toContain('export function usePersonPeek');
    expect(host).toContain('export function usePersonPeekPress');
    expect(host).toContain('prefetchPostAuthorProfiles');
    expect(host).toContain('peekPostAuthorKind');
    expect(host).toContain('peekPostAuthorIndustry');
    expect(host).toContain('PersonPeekSheet');
    expect(host).toContain('useMemo');
    expect(host).toContain('usePathname');
  });

  it('is mounted once under the post layer', () => {
    expect(providers).toContain('PersonPeekHost');
    expect(providers).toContain('<PostThreadLayerProvider>');
  });

  it('Network uses the host press binder, not a local sheet', () => {
    expect(orbitContent).toContain('usePersonPeekPress');
    expect(orbitContent).toContain('onOpenNetwork');
    expect(orbitContent).not.toContain('PersonPeekSheet');
    expect(orbitContext).not.toContain('peekAccount');
    expect(orbitContext).not.toContain('openPersonPeek');
  });

  it('Standing and roster rows long-press into the host', () => {
    expect(listRow).toContain('usePersonPeekPress');
    expect(listRow).toContain('standing-row-hit');
    expect(listRow).toContain('onPointerDown={peekPress.onPointerDown}');
  });

  it('Discover people catalog and launcher person peeks use the host', () => {
    expect(catalog).toContain('usePersonPeekPress');
    expect(catalog).toContain('personPeek');
    expect(launcherPeek).toContain('usePersonPeekPress');
    expect(launcherPeek).toContain('personPeekable');
  });

  it('Catch me up AI mentions tap the host peek (not a portfolio hop)', () => {
    expect(catchUpPanel).toContain('usePersonPeek');
    expect(catchUpPanel).toContain('openPersonPeek');
    expect(catchUpPanel).toContain('button');
    expect(catchUpPanel).not.toContain('portfolioPath');
  });
});
