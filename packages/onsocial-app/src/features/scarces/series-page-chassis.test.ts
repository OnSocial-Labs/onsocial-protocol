import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = join(process.cwd(), 'src/features/scarces');
const appSeriesPage = join(
  process.cwd(),
  'src/app/(app)/series/[creatorId]/[seriesId]/page.tsx'
);

describe('series page chassis', () => {
  it('remounts the panel when the series route identity changes', () => {
    const page = readFileSync(appSeriesPage, 'utf8');
    expect(page).toContain('key={`${data.creatorId}:${data.seriesId}`}');
  });

  it('keeps one OsAppScreen; cold miss settles, SSR hit paints opaque', () => {
    const panel = readFileSync(join(here, 'series-page-panel.tsx'), 'utf8');
    expect(panel).toContain('OsRouteSettle');
    expect(panel).toContain('settle={ssrMiss}');
    expect(panel).toContain('ready={ssrMiss ? catalogReady : undefined}');
    expect(panel).toContain('dockBack');
    expect(panel).toContain('dockBackHidden={editing}');
    expect(panel).toContain('useImmersiveTitleHandoff');
    expect(panel).toContain('immersiveHeader');
    expect(panel).toContain('os-chrome-glass');
    // Place page — not the feed underlay. Hub/guild omit feedSession here too.
    expect(panel).not.toContain('feedSession');
    expect(panel).not.toContain('feedColumnSession');
    expect(panel).not.toContain('heading={<></>}');
    expect(panel).not.toContain('glassChrome');
    expect(panel).not.toContain("if (catalogShell === 'skeleton')");
    // Owner chrome opens Edit only — pen, not gear (gear = settings menu).
    expect(panel).toContain('EditPenIcon');
    expect(panel).toContain('ariaLabel="Edit series"');
    expect(panel).not.toContain('SettingsIcon');
  });

  it('does not nest series-page on the skeleton (double immersive pad)', () => {
    const skeleton = readFileSync(join(here, 'series-page-skeleton.tsx'), 'utf8');
    expect(skeleton).toContain('series-page--skeleton');
    expect(skeleton).not.toContain('className="series-page series-page--skeleton"');
  });

  it('matches the live Series by face identity on the cold skeleton', () => {
    const skeleton = readFileSync(join(here, 'series-page-skeleton.tsx'), 'utf8');
    expect(skeleton).toContain('series-hero-creator');
    expect(skeleton).toContain('os-media-face-identity');
    expect(skeleton).toContain('os-media-face-identity-copy');
    expect(skeleton).not.toContain('standing-row series-hero-creator');
    expect(skeleton).not.toContain('standing-row-main');
    expect(skeleton).toContain('series-skeleton-role');
    expect(skeleton).toContain('series-skeleton-handle');
    const panel = readFileSync(join(here, 'series-page-panel.tsx'), 'utf8');
    expect(panel).toContain('MediaFaceIdentity');
    expect(panel).toContain('series-hero-creator');
    expect(panel).toContain('series-hero-creator-role');
    expect(panel).not.toContain('StandingIdentity');
    expect(panel).not.toContain('standing-row-hit');
    const globals = readFileSync(
      join(process.cwd(), 'src/app/globals.css'),
      'utf8'
    );
    expect(globals).toContain('.series-hero-creator-role');
    expect(globals).toContain('ink hover only');
  });

  it('route loading paints the same immersive glass as the live panel', () => {
    const loading = readFileSync(join(here, 'series-route-loading.tsx'), 'utf8');
    expect(loading).toContain('os-chrome-glass');
    expect(loading).toContain('immersiveHeader');
    expect(loading).toContain('dockBack');
  });

  it('stays logo-only — no hub cover invent', () => {
    const panel = readFileSync(join(here, 'series-page-panel.tsx'), 'utf8');
    expect(panel).toContain('series-hero-logo');
    expect(panel).toContain('series-hero-identity');
    expect(panel).not.toContain('app-hub-cover');
    expect(panel).not.toContain('guild-hero-cover--fallback');
    const skeleton = readFileSync(join(here, 'series-page-skeleton.tsx'), 'utf8');
    expect(skeleton).not.toContain('app-hub-cover');
  });

  it('keeps title + N drops beside the logo while title owns immersive handoff', () => {
    const globals = readFileSync(
      join(process.cwd(), 'src/app/globals.css'),
      'utf8'
    );
    const identity = globals.indexOf('.series-hero-identity {');
    const identityBlock = globals.slice(identity, identity + 280);
    expect(identityBlock).toContain('flex-direction: row');
    expect(identityBlock).toContain('align-items: center');
    expect(identityBlock).toContain('gap: 0.9rem');
    expect(globals).toContain(
      ".os-app-screen[data-immersive-header='true']:not(.os-slide-over)\n    .series-hero-title {"
    );
    const panel = readFileSync(join(here, 'series-page-panel.tsx'), 'utf8');
    expect(panel).toContain('useImmersiveTitleHandoff');
    expect(panel).toContain('series-hero-title');
    expect(panel).toContain('series-hero-meta');
  });

  it('clears immersive chrome with an unlayered series-page pad', () => {
    const globals = readFileSync(
      join(process.cwd(), 'src/app/globals.css'),
      'utf8'
    );
    const unlayered = globals.indexOf(
      ".os-app-screen[data-immersive-header='true']\n  .os-app-chrome-page.series-page"
    );
    const layeredComponents = globals.indexOf('@layer components {');
    expect(unlayered).toBeGreaterThan(-1);
    expect(unlayered).toBeLessThan(layeredComponents);
    expect(globals).toContain(
      'var(--os-app-screen-elevated-chrome-height) + var(--os-gutter, 0.75rem)'
    );
  });

  it('edits series logo-led: shared manage chrome + on-media header, logo-only', () => {
    const sheet = readFileSync(join(here, 'series-edit-sheet.tsx'), 'utf8');
    expect(sheet).toContain('HubManageSheetChrome');
    expect(sheet).not.toContain('slideClassName=');
    expect(sheet).not.toContain('series-edit-slide');
    expect(sheet).toContain('HubLookPreview');
    expect(sheet).toContain('logoOnly');
    expect(sheet).toContain('title="Edit series"');
    expect(sheet).not.toContain('subtitle=');
    expect(sheet).not.toContain('series-logo-picker');
    expect(sheet).not.toContain('OsSlideOverScreen');
    const chrome = readFileSync(join(here, 'hub-manage-sheets.tsx'), 'utf8');
    expect(chrome).toContain('export function HubManageSheetChrome');
    expect(chrome).toContain("slideClassName = 'hub-manage-slide'");
    expect(chrome).toContain('ariaLabel="Back"');
    const preview = readFileSync(join(here, 'hub-look-preview.tsx'), 'utf8');
    expect(preview).toContain('logoOnly ? null');
    expect(preview).toContain('is-logo-only');
    const globals = readFileSync(
      join(process.cwd(), 'src/app/globals.css'),
      'utf8'
    );
    expect(globals).not.toContain('series-edit-slide');
    expect(globals).toContain(
      '.hub-look-preview.is-logo-only .hub-look-preview-head {\n  margin-top: var(--os-screen-chrome-height);'
    );
    expect(globals).toContain(
      '.hub-manage-slide .hub-manage-form {\n    padding: 0 var(--os-screen-body-pad-x, 0.75rem) 1.35rem;'
    );
  });
});



