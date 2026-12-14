import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const globals = readFileSync(
  join(process.cwd(), 'src/app/globals.css'),
  'utf8'
);

describe('on-media edit header chrome', () => {
  it('caps title pill pad so the back disc and title pill do not touch', () => {
    expect(globals).toContain('--os-chrome-on-media-title-pill-pad-x: 0.35rem');
    expect(globals).not.toContain('--os-profile-edit-title-pill-pad-x: 0.72rem');
    expect(globals).toContain(
      'margin-left: calc(-1 * var(--os-chrome-on-media-title-pill-pad-x))'
    );
    expect(globals).toContain(
      'padding: 0.28rem var(--os-chrome-on-media-title-pill-pad-x)'
    );
  });

  it('shares the pill on profile, guild, and hub-manage edit slides', () => {
    const blockStart = globals.indexOf(
      '.profile-edit-slide .os-app-screen-heading,\n.guild-edit-slide .os-app-screen-heading,\n.hub-manage-slide .os-app-screen-heading {'
    );
    expect(blockStart).toBeGreaterThan(-1);
  });

  it('does not revive a slide-over immersive title pill beside back', () => {
    expect(globals).not.toContain(
      ".os-app-screen-header:not(.is-elevated)\n  .os-app-screen-title {\n  display: inline-flex"
    );
    expect(globals).toContain(
      'Immersive Reads keep chevron-only chrome (empty heading). No title pill.'
    );
  });
});
