import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const pill = readFileSync(join(here, 'os-dock-pill.tsx'), 'utf8');
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('write dock pill column', () => {
  it('lands write without overlaying the rest face', () => {
    expect(pill).not.toContain('os-dock-pill-swap-out');
    expect(pill).not.toContain('writeAccessPending');
    expect(pill).toContain('setLanding(true)');
    expect(globalsCss).not.toContain('.os-dock-pill-swap-out');
    expect(globalsCss).toMatch(
      /\.os-dock-pill\.portfolio-summon\.is-crossfading\s*> :is\([^)]*\.os-write-dock[^)]*\) \{/
    );
  });

  it('keeps Back|avatar divider and drops avatar→write divider', () => {
    // Writing face ends at `{write}` then the rest-mode ternary arm.
    const writeBranch = pill.match(
      /const content = writing \? \([\s\S]*\{write\}\s*<\/>\s*\) : \(/
    )?.[0];
    expect(writeBranch).toBeTruthy();
    expect(writeBranch).toContain('backLeading');
    expect(writeBranch).toMatch(
      /backLeading \? \([\s\S]*?portfolio-summon-divider[\s\S]*?\) : null/
    );
    expect(writeBranch).toContain('{write}');
    // No divider after the account column / before write.
    expect(writeBranch).not.toMatch(
      /OsDockAccountZone[\s\S]*portfolio-summon-divider[\s\S]*\{write\}/
    );
  });

  it('spaces avatar from compose with the media-copy gutter token', () => {
    expect(globalsCss).toMatch(
      /\.os-dock-pill\.portfolio-summon\.is-writing > \.os-write-dock \{[\s\S]*?padding-inline-start: var\(--os-media-copy-gap/
    );
  });
});
