import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = dirname(fileURLToPath(import.meta.url));
const cardSrc = readFileSync(join(dir, 'launcher-mine-card.tsx'), 'utf8');
const cssSrc = readFileSync(join(dir, '../../app/globals.css'), 'utf8');

describe('launcher mine card box', () => {
  it('shares one track width and foot height without a blank meta line', () => {
    expect(cardSrc).toContain('launcher-mine-foot-copy--title-only');
    expect(cardSrc).not.toContain('\\u00a0');
    expect(cardSrc).toMatch(/meta \? \([\s\S]*launcher-mine-card-meta/);
    expect(cssSrc).toContain('--os-launcher-mine-col-min');
    expect(cssSrc).toContain('--os-launcher-mine-col-peek');
    expect(cssSrc).toContain('--os-launcher-mine-col-cap');
    expect(cssSrc).toContain('42cqw');
    expect(cssSrc).toContain('10.5rem');
    expect(cssSrc).toContain('container-type: inline-size');
    expect(cssSrc).toMatch(/grid-auto-columns:\s*clamp\(/);
    expect(cssSrc).toContain('--os-launcher-mine-foot-copy-min');
    expect(cssSrc).toContain('launcher-mine-foot-copy--title-only');
    expect(cssSrc).toContain('justify-content: center');
  });
});
