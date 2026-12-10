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
    expect(globalsCss).toMatch(
      /\.os-slide-over\.os-media-face:not\(\.is-closing\),\s*\.os-slide-over\.feed-article-slide:not\(\.is-closing\)\s*\{[^}]*opacity:\s*1/
    );
  });
});

describe('OsMediaFaceShell footer seat with tucked dock', () => {
  it('drops non-transport non-keepDock scarce-read footer to the safe edge', () => {
    expect(globalsCss).toMatch(
      /\.os-slide-over\.scarce-read-slide:not\(\.has-face-transport\)\[data-os-slide-over='true'\]:not\(\s*\[data-keep-dock='true'\]\s*\)\s*\.os-app-screen-footer\s*\{[^}]*bottom:\s*max\(\s*0\.45rem,\s*env\(safe-area-inset-bottom/
    );
    expect(globalsCss).toMatch(
      /\.os-slide-over\.scarce-read-slide:not\(\.has-face-transport\)\[data-os-slide-over='true'\]:not\(\s*\[data-keep-dock='true'\]\s*\)\[data-screen-footer='true'\]\s*\.os-app-screen-body\s*\{[^}]*max\(\s*0\.45rem,\s*env\(safe-area-inset-bottom/
    );
    expect(globalsCss).toMatch(
      /\.os-slide-over\.scarce-read-slide:not\(\.has-face-transport\)\[data-os-slide-over='true'\]:not\(\s*\[data-keep-dock='true'\]\s*\)\s*\.os-media-face-footer-glass/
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
