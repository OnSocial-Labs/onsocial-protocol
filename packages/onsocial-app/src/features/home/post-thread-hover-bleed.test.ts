import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('open-post hover wash matches feed side bleed', () => {
  it('keeps the feed ±0.25rem bleed on open root and ancestors', () => {
    expect(globalsCss).toMatch(
      /\.post-card\s*\{[^}]*margin:\s*0 -0\.25rem;[^}]*padding:\s*var\(--os-feed-card-pad-y,\s*0\.68rem\) 0\.25rem;/s
    );
    expect(globalsCss).toMatch(
      /\.guild-thread-root > \.post-card\s*\{[^}]*margin:\s*0 -0\.25rem;[^}]*padding:\s*var\(--os-post-open-pad-top\) 0\.25rem;/s
    );
    expect(globalsCss).toMatch(
      /\.guild-thread-ancestor > \.post-card\s*\{[^}]*margin:\s*0 -0\.25rem;[^}]*padding:\s*0\.35rem 0\.25rem 0\.85rem;/s
    );
    expect(globalsCss).not.toMatch(
      /\.guild-thread-root > \.post-card\s*\{[^}]*padding:\s*var\(--os-post-open-pad-top\) 0;/s
    );
  });
});
