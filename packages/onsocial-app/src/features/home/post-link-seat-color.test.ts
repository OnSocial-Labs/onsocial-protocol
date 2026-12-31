import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const seat = readFileSync(join(here, 'post-link-seat.tsx'), 'utf8');
const feedMeta = readFileSync(join(here, '../../app/feed-meta.css'), 'utf8');
const globals = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('link card site-name ink', () => {
  it('marks the site name so feed-meta can paint it like .os-link', () => {
    expect(seat).toContain("titleIsHost ? ' is-host' : ''");
    expect(seat).toContain('post-card-link-card-title is-host');
    expect(seat).toContain('post-card-link-card-host');
  });

  it('keeps site-name colour in feed-meta, including mood screens', () => {
    expect(feedMeta).toContain(
      ':is(.post-card-link-card-host, .post-card-link-card-title.is-host)'
    );
    expect(feedMeta).toContain('--signal-reputation');
    expect(feedMeta).toMatch(
      /:is\(\s*\.os-app-screen\.os-app-screen--mood,[\s\S]*?:is\(\.post-card-link-card-host, \.post-card-link-card-title\.is-host\) \{\s*color: var\(\s*--signal-reputation/
    );
  });

  it('leaves card titles as body ink and stops muting the host', () => {
    expect(globals).toMatch(
      /\.post-card-link-card-title \{\s*overflow: hidden;\s*color: inherit;/
    );
    const hostRule = globals.slice(
      globals.indexOf('/* Site-name ink lives in feed-meta.css'),
      globals.indexOf('.post-compose-link {')
    );
    expect(hostRule).toContain('.post-card-link-card-host');
    expect(hostRule).not.toContain('color:');
    expect(globals).toMatch(
      /\.post-card-link-card-desc \{\s*overflow: hidden;\s*color: var\(--mood-muted/
    );
  });
});
