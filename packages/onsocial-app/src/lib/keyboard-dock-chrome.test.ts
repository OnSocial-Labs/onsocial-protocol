import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../app/globals.css'), 'utf8');
const writeDock = readFileSync(
  join(here, '../components/os/os-write-dock.tsx'),
  'utf8'
);
const layout = readFileSync(join(here, '../app/layout.tsx'), 'utf8');

describe('keyboard dock chrome', () => {
  it('seats the write dock with the shared keyboard lift and pad token', () => {
    expect(writeDock).toContain("dock.setAttribute('data-keyboard', 'open')");
    expect(writeDock).toContain('OS_KEYBOARD_LIFT_VAR');
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\] \{[\s\S]*?bottom: var\(--os-keyboard-lift/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\] \{[\s\S]*?padding-bottom: var\(--os-sheet-footer-pad-bottom-keyboard/
    );
  });

  it('tucks write/reply onto the shared keyboard footer pad without the idle float', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\.is-writing:not\(\[data-keyboard='open'\]\) \{[\s\S]*?padding-bottom: calc\(\s*var\(--os-sheet-footer-pad-bottom-keyboard/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock \{[\s\S]*?padding:[\s\S]*?var\(--os-dock-bottom-offset\)/
    );
  });

  it('keeps soft post clearance in the scrollport like feed', () => {
    /* Outside-scroller occupied pad on the opaque sheet was the footer tray. */
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel\.post-thread-sheet-panel\s*>\s*\.glass-sheet-body\.post-thread-sheet-body \{\s*padding-bottom: 0;/
    );
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel\.post-thread-sheet-panel\s*\.os-app-screen--embedded\s*>\s*\.os-app-screen-column\s*>\s*\.os-app-screen-body \{[\s\S]*?padding-bottom: calc\(\s*var\(--os-summon-dock-occupied/
    );
  });

  it('keeps media reply-drawer on article absolute pane with film flex spacer', () => {
    /* Soft post parity — sheet body pad 0; occupied clearance on embed. */
    expect(globalsCss).toMatch(
      /\.feed-photo-thread-body \{\s*padding: 0\.2rem var\(--os-sheet-pad-inline/
    );
    expect(globalsCss).toMatch(
      /\.feed-photo-thread-body \.feed-media-thread-embed \{[\s\S]*?--os-summon-dock-occupied/
    );
    expect(globalsCss).not.toMatch(
      /\.feed-photo-thread-body\.os-hug-sheet-body \{[\s\S]*?--os-summon-dock-occupied/
    );
    expect(globalsCss).toMatch(
      /\.feed-face-thread-pane \{\s*position: absolute;[\s\S]*?bottom: 0;/
    );
    expect(globalsCss).toMatch(
      /\.feed-photo-slide--thread\.os-media-face--fixed-stage\s+\.os-media-face-body::after \{[\s\S]*?flex: 0 0 var\(--feed-thread-band/
    );
    expect(globalsCss).not.toContain('.feed-photo-thread-host {');
    /* Writing-read body footer pad must not sit under the absolute pane. */
    expect(globalsCss).toMatch(
      /\.feed-photo-slide--thread\.os-media-face--fixed-stage \.os-media-face-body \{[\s\S]*?padding-bottom: 0;/
    );
    /* Screen-footer band pad must not reserve a tray under the pane either. */
    expect(globalsCss).toMatch(
      /\.os-slide-over\.feed-photo-slide--thread\[data-os-slide-over='true'\]\[data-screen-footer='true'\]\s*\.os-app-screen-body \{\s*padding-bottom: 0;/
    );
    expect(globalsCss).toMatch(
      /\.feed-face-thread-pane \.feed-photo-thread-sheet \{\s*height: 100%;/
    );
    expect(globalsCss).not.toMatch(
      /\.feed-photo-thread-panel > \.glass-sheet-frost \{/
    );
  });

  it('paints one write-pad frost for idle and keyboard-open (pill stays round)', () => {
    const writePadFrost = globalsCss.match(
      /\.portfolio-summon-dock\.is-writing::before,[\s\S]*?\.portfolio-summon-dock::before \{[^}]*\}/
    )?.[0];
    expect(writePadFrost).toBeTruthy();
    expect(writePadFrost).toContain('left: 0');
    expect(writePadFrost).toContain('right: 0');
    expect(writePadFrost).toContain('bottom: 0');
    expect(writePadFrost).toMatch(
      /height: calc\(\s*var\(--os-sheet-footer-pad-bottom-keyboard/
    );
    expect(writePadFrost).toMatch(/var\(--os-write-dock-radius/);
    expect(writePadFrost).toMatch(/var\(--os-dock-bottom-offset/);
    expect(writePadFrost).toMatch(/background: linear-gradient\(/);
    expect(writePadFrost).toMatch(/mask-image: linear-gradient\(to top/);
    expect(writePadFrost).toContain('backdrop-filter: blur(20px)');
    expect(writePadFrost).not.toContain('inset: 0');
    expect(writePadFrost).not.toContain('--os-dock-fill');
    expect(globalsCss).not.toMatch(
      /post-thread-sheet-panel[\s\S]{0,180}?\.portfolio-summon-dock\.is-writing::before[\s\S]{0,80}?content:\s*none/
    );
    /* No second keyboard plate / squared pill — frost covers gap + corners. */
    expect(globalsCss).not.toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\]::before,/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\][\s\S]*?\.os-dock-pill\.portfolio-summon\.is-writing \{[\s\S]*?border-bottom-left-radius: 0/
    );
  });

  it('zeros post keepDock root pad so reply does not sit on a second footer band', () => {
    expect(globalsCss).toMatch(
      /\.glass-sheet-root\[data-keep-dock='true'\]\[data-os-chrome~='drop-panel'\],\s*\.glass-sheet-root\[data-keep-dock='true'\]\[data-os-chrome~='post-panel'\] \{\s*padding-bottom: 0;/
    );
  });

  it('seats the sort list flush like other choice drawers', () => {
    const sort = readFileSync(
      join(here, '../features/home/thread-replies-sort.tsx'),
      'utf8'
    );
    expect(sort).not.toContain('keepDock');
    expect(globalsCss).not.toMatch(
      /\.glass-sheet-root\[data-keep-dock='true'\]\[data-sizing='hug'\]/
    );
  });

  it('keeps resizes-content seating and solid write frost under reduced transparency', () => {
    expect(layout).toContain("interactiveWidget: 'resizes-content'");
    expect(globalsCss).toMatch(
      /prefers-reduced-transparency: reduce[\s\S]*?\.portfolio-summon-dock\.is-writing::before[\s\S]*?backdrop-filter: none;/
    );
  });
});
