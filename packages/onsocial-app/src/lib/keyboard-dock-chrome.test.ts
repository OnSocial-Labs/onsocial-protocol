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

  it('paints host frost through the keyboard pad without a second pill blur', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\]::before,/
    );
    expect(globalsCss).toMatch(
      /\.drop-create-form\[data-keyboard='open'\]:not\(\.hub-create-form\)[\s\S]*?> \.portfolio-summon-dock::before \{/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\][\s\S]*?\.os-dock-pill\.portfolio-summon::before[\s\S]*?background: transparent;/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\[data-keyboard='open'\][\s\S]*?\.os-dock-pill\.portfolio-summon\.is-writing \{[\s\S]*?border-bottom-left-radius: 0/
    );
  });

  it('keeps resizes-content seating and solid fill under reduced transparency', () => {
    expect(layout).toContain("interactiveWidget: 'resizes-content'");
    expect(globalsCss).toMatch(
      /prefers-reduced-transparency: reduce[\s\S]*?\.portfolio-summon-dock\[data-keyboard='open'\]::before[\s\S]*?backdrop-filter: none;/
    );
  });
});
