import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const togglesSrc = readFileSync(
  join(here, 'protocol-permission-toggles.tsx'),
  'utf8'
);
const settingsSrc = readFileSync(join(here, 'protocol-settings-sheet.tsx'), 'utf8');
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('ProtocolPermissionToggles', () => {
  it('uses Safe mode switch rows, not checkboxes', () => {
    expect(togglesSrc).toContain('account-action-toggle');
    expect(togglesSrc).toContain('account-safe-mode-switch');
    expect(togglesSrc).toContain('role="switch"');
    expect(togglesSrc).not.toContain('type="checkbox"');
    expect(settingsSrc).toContain('ProtocolPermissionToggles');
    expect(settingsSrc).not.toContain('protocol-permission-item');
    expect(settingsSrc).not.toContain('type="checkbox"');
  });

  it('locks the sole remaining permission when asked', () => {
    expect(togglesSrc).toContain('lockSole');
    expect(settingsSrc).toContain('lockSole');
  });
});

describe('Change type quiet meta', () => {
  it('drops underline on protocol-tool ghost', () => {
    const ghostStart = globalsCss.indexOf('.protocol-tool.is-ghost {');
    expect(ghostStart).toBeGreaterThan(0);
    const ghostBlock = globalsCss.slice(
      ghostStart,
      globalsCss.indexOf('.protocol-tool:hover', ghostStart)
    );
    expect(ghostBlock).toContain('text-decoration: none');
    expect(ghostBlock).not.toContain('text-decoration: underline');
  });
});
