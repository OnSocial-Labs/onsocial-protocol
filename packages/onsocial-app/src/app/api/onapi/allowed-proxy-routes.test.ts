import { describe, expect, it } from 'vitest';
import { ALLOWED_PROXY_ROUTES } from './allowed-proxy-routes';

describe('OnAPI proxy allowlist', () => {
  it('includes the scarce token read and the guild blacklist read', () => {
    const getPaths = ALLOWED_PROXY_ROUTES.filter(
      (route) => route.method === 'GET'
    ).map((route) => route.path);

    expect(getPaths).toContain('data/scarces-token');
    expect(getPaths).toContain('data/group-is-blacklisted');
    expect(getPaths).toContain('data/grants');
    expect(getPaths).toContain('developer/dm/v1/messages');
    expect(getPaths).toContain('developer/dm/v1/messages/*');
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'DELETE' &&
          route.path === 'developer/dm/v1/messages/*'
      )
    ).toBe(true);
    expect(getPaths).toContain('developer/dm/v1/backup');
    expect(getPaths).toContain('developer/dm/v1/history-grants');
    expect(getPaths).toContain('developer/dm/v1/media/*');
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'POST' &&
          route.path === 'developer/dm/v1/media' &&
          route.body === 'binary'
      )
    ).toBe(true);
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'POST' &&
          route.path === 'summaries/thread' &&
          route.optionalApiKey !== true &&
          route.forwardViewerToken === true
      )
    ).toBe(true);
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'POST' &&
          route.path === 'summaries/tighten' &&
          route.optionalApiKey !== true &&
          route.forwardViewerToken === true
      )
    ).toBe(true);
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'POST' &&
          route.path === 'ticket-pass/register' &&
          route.forwardViewerToken === true
      )
    ).toBe(true);
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'GET' && route.path === 'ticket-pass/resolve/*'
      )
    ).toBe(true);
    expect(
      ALLOWED_PROXY_ROUTES.some(
        (route) =>
          route.method === 'POST' &&
          route.path === 'ticket-pass/revoke' &&
          route.forwardViewerToken === true
      )
    ).toBe(true);
  });

  it('forwards every Web Push route the SDK calls with the viewer JWT', () => {
    const pushRoutes: Array<[string, string]> = [
      ['GET', 'developer/notifications/push/vapid-public-key'],
      ['GET', 'developer/notifications/push/status'],
      ['POST', 'developer/notifications/push/subscribe'],
      ['DELETE', 'developer/notifications/push/subscribe'],
      ['POST', 'developer/notifications/push/enabled'],
    ];
    for (const [method, path] of pushRoutes) {
      expect(
        ALLOWED_PROXY_ROUTES.some(
          (route) =>
            route.method === method &&
            route.path === path &&
            route.forwardAuthorization === true
        ),
        `${method} ${path}`
      ).toBe(true);
    }
  });

  it('lets the service worker rotate its subscription without a viewer JWT', () => {
    const rotate = ALLOWED_PROXY_ROUTES.find(
      (route) => route.path === 'developer/notifications/push/rotate'
    );
    expect(rotate).toMatchObject({ method: 'POST', body: 'json' });
    expect(rotate?.forwardAuthorization).toBeUndefined();
  });
});
