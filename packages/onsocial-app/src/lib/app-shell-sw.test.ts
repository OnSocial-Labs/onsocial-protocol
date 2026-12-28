import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sw = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../public/sw.js'),
  'utf8'
);

describe('app shell service worker', () => {
  it('keeps an offline Home shell with Try again instead of the gate', () => {
    expect(sw).toContain("You're offline.");
    expect(sw).toContain('Try again');
    expect(sw).toContain('offlineAppResponse');
    expect(sw).toContain('/_next/static/');
    expect(sw).not.toMatch(/networkOnlyNavigate[\s\S]*caches\.match\('\/'\)/);
    expect(sw).toContain('HTML_NAV_MAX');
    expect(sw).toContain('onsocial-clear-html-navigations');
  });
});
