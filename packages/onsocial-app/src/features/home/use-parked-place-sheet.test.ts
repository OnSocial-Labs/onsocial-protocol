import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const hook = readFileSync(join(here, 'use-parked-place-sheet.ts'), 'utf8');
const globals = readFileSync(
  join(here, '../../app/globals.css'),
  'utf8'
);

describe('useParkedPlaceSheet', () => {
  it('inerts the glass root and stops sheet-targeted wheel/touch', () => {
    expect(hook).toContain('root.inert = true');
    expect(hook).toContain("root.setAttribute('aria-hidden', 'true')");
    expect(hook).toContain("addEventListener('wheel', allowScroll, true)");
    expect(hook).toContain("addEventListener('touchmove', allowScroll, true)");
    expect(hook).toContain('event.stopPropagation()');
  });

  it('forces parked descendants off hit-testing so pe:auto islands cannot steal scroll', () => {
    expect(globals).toContain(
      '.glass-sheet-root.post-thread-sheet-parked,\n.glass-sheet-root.post-thread-sheet-parked *'
    );
    expect(globals).toMatch(
      /\.post-thread-sheet-parked \* \{[^}]*pointer-events:\s*none !important/
    );
  });
});
