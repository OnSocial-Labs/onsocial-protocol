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
    expect(sw).toContain('navigator.onLine === false');
    expect(sw).toContain('navigationFetch');
    expect(sw).toContain('request.destination === \'document\'');
    expect(sw).toContain("includes('text/html')");
    expect(sw).toContain('isAppPagePath');
    expect(sw).toContain("pathname.startsWith('/developer/')");
    expect(sw).toContain('offlineNavigationResponse');
    expect(sw).toContain('onsocial-offline-shell');
  });

  it('shows a sender icon, a monochrome badge, and Open / Mark read', () => {
    expect(sw).toContain('/onsocial_badge_96.png');
    expect(sw).toContain("badge: '/onsocial_badge_96.png'");
    expect(sw).toContain("'/onsocial_icon_192.png'");
    expect(sw).toContain("event.action === 'mark-read'");
    expect(sw).toContain('onsocial:push-mark-read');
    expect(sw).toContain('safePushHttpsUrl(data.icon)');
    expect(sw).toContain('safePushHttpsUrl(data.image)');
    expect(sw).not.toContain("badge: '/onsocial_icon_192.png'");
  });
});
