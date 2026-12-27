import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const shellSource = readFileSync(join(here, 'os-media-face-shell.tsx'), 'utf8');

describe('OsMediaFaceShell opaque open', () => {
  it('paints every media face opaque on frame 1 via the shared shell class', () => {
    expect(shellSource).toMatch(/['"]os-media-face['"]/);
    expect(shellSource).toContain('OsSlideOverScreen');
    expect(shellSource).toContain('actions={screenHeader ? actions : undefined}');
    expect(globalsCss).toMatch(
      /\.os-slide-over\.os-media-face:not\(\.is-closing\),\s*\.os-slide-over\.feed-article-slide:not\(\.is-closing\)\s*\{[^}]*opacity:\s*1/
    );
  });

  it('seats the jacket chevron on the Post chrome grid', () => {
    expect(shellSource).toContain('os-media-face-hero');
    expect(globalsCss).toMatch(
      /\.feed-photo-slide:not\(\.feed-photo-slide--thread\)\s+\.os-media-face-hero,[\s\S]*?margin-top:\s*calc\(\s*var\(--os-app-chrome-pad-y,\s*0\.3rem\)\s*\+\s*1px\s*\)/
    );
    expect(globalsCss).toContain(
      'max(var(--os-gutter, 0.75rem), env(safe-area-inset-left, 0px)) + 1px'
    );
  });
});

describe('OsMediaFaceShell footer seat with tucked dock', () => {
  it('drops non-transport non-keepDock scarce-read footer to the safe edge', () => {
    const scarceReadPlain =
      String.raw`\.os-slide-over\.scarce-read-slide:not\(\s*\.has-face-transport\s*\)\[data-os-slide-over='true'\]:not\(\s*\[data-keep-dock='true'\]\s*\)`;
    expect(globalsCss).toMatch(
      new RegExp(
        `${scarceReadPlain}\\s*\\.os-app-screen-footer\\s*\\{[^}]*bottom:\\s*max\\(\\s*0\\.45rem,\\s*env\\(safe-area-inset-bottom`
      )
    );
    expect(globalsCss).toMatch(
      new RegExp(
        `${scarceReadPlain}\\s*\\[data-screen-footer='true'\\]\\s*\\.os-app-screen-body\\s*\\{[^}]*max\\(\\s*0\\.45rem,\\s*env\\(safe-area-inset-bottom`
      )
    );
    expect(globalsCss).toMatch(
      new RegExp(`${scarceReadPlain}\\s*\\.os-media-face-footer-glass`)
    );
  });

  it('keeps transport and keepDock seats on dock clearance', () => {
    expect(globalsCss).toMatch(
      /\.os-slide-over\.scarce-read-slide\.has-face-transport\[data-os-slide-over='true'\]\s*\.os-app-screen-footer[\s\S]*?bottom:\s*var\(--portfolio-dock-clearance/
    );
    expect(globalsCss).toMatch(
      /\.os-slide-over\.scarce-read-slide\[data-os-slide-over='true'\]\s*\.os-app-screen-footer\s*\{[^}]*--portfolio-dock-clearance/
    );
  });
});
