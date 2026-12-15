import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  OsSurfaceRow,
  OsSurfaceRowItem,
  OsSurfaceRowList,
  osSurfaceRowArrowClassName,
  osSurfaceRowClassName,
  osSurfaceRowItemClassName,
  osSurfaceRowListClassName,
  osSurfaceRowNavigateClassName,
} from './os-surface-row.js';

const here = dirname(fileURLToPath(import.meta.url));

describe('OsSurfaceRow', () => {
  it('exports stable class tokens', () => {
    expect(osSurfaceRowListClassName).toBe('os-surface-row-list');
    expect(osSurfaceRowItemClassName).toBe('os-surface-row-item');
    expect(osSurfaceRowClassName).toBe('os-surface-row');
    expect(osSurfaceRowNavigateClassName).toBe('os-surface-row--navigate');
    expect(osSurfaceRowArrowClassName).toBe('os-surface-row-arrow');
  });

  it('exports list + row + item components', () => {
    expect(typeof OsSurfaceRowList).toBe('function');
    expect(typeof OsSurfaceRowItem).toBe('function');
    expect(typeof OsSurfaceRow).toBe('function');
  });

  it('wires navigate rows for ProtocolMotionArrow group hover', () => {
    const source = readFileSync(join(here, 'os-surface-row.tsx'), 'utf8');
    const css = readFileSync(
      join(here, '../os-surface-interactive.css'),
      'utf8'
    );
    expect(source).toContain("navigate && 'group'");
    expect(source).toContain('ProtocolMotionArrow');
    expect(css).not.toMatch(
      /\.os-surface-row--navigate[^{]*hover[^{]*\.os-surface-row-arrow[^{]*\{[^}]*opacity/
    );
  });
});
