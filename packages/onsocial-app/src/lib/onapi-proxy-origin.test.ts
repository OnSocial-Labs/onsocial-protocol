import { afterEach, describe, expect, it } from 'vitest';
import {
  isOnApiSameOriginRequest,
  onApiDeploymentOrigins,
} from '@/lib/onapi-proxy-origin';

const APP = {
  nextOrigin: 'https://testnet.onsocial.id',
  host: 'testnet.onsocial.id',
  protocol: 'https:',
} as const;

describe('isOnApiSameOriginRequest', () => {
  const originalVercel = process.env.VERCEL_URL;
  const originalBranch = process.env.VERCEL_BRANCH_URL;

  afterEach(() => {
    if (originalVercel === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = originalVercel;
    if (originalBranch === undefined) delete process.env.VERCEL_BRANCH_URL;
    else process.env.VERCEL_BRANCH_URL = originalBranch;
  });

  it('rejects a request with no site headers', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: null,
        nextOrigin: 'http://0.0.0.0:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(false);
  });

  it('allows Sec-Fetch-Site same-origin when Origin is omitted', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: null,
        secFetchSite: 'same-origin',
        nextOrigin: 'http://localhost:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(true);
    expect(
      isOnApiSameOriginRequest({
        origin: null,
        secFetchSite: 'Same-Origin',
        nextOrigin: 'http://localhost:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(true);
  });

  it('rejects other Sec-Fetch-Site values even when Origin matches', () => {
    for (const secFetchSite of ['cross-site', 'same-site', 'none']) {
      expect(
        isOnApiSameOriginRequest({
          ...APP,
          origin: APP.nextOrigin,
          referer: `${APP.nextOrigin}/home`,
          secFetchSite,
        })
      ).toBe(false);
    }
  });

  it('allows Origin that matches nextUrl.origin', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: 'http://localhost:3060',
        nextOrigin: 'http://localhost:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(true);
  });

  it('allows localhost Origin when Next bound to 0.0.0.0', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: 'http://localhost:3060',
        nextOrigin: 'http://0.0.0.0:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(true);
  });

  it('rejects a foreign site', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: 'https://evil.example',
        nextOrigin: 'https://testnet.onsocial.id',
        host: 'testnet.onsocial.id',
        protocol: 'https:',
      })
    ).toBe(false);
  });

  it('uses forwarded host behind Caddy or Vercel', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: 'https://onsocial-git-feature-team.vercel.app',
        nextOrigin: 'http://0.0.0.0:3060',
        host: '127.0.0.1:3060',
        forwardedHost: 'onsocial-git-feature-team.vercel.app',
        forwardedProto: 'https',
        protocol: 'http:',
      })
    ).toBe(true);
  });

  it('allows a deployment origin when the internal host does not match', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: 'https://proj-abc123.vercel.app',
        nextOrigin: 'http://127.0.0.1:3000',
        host: '127.0.0.1:3000',
        protocol: 'http:',
        extraOrigins: ['https://proj-abc123.vercel.app'],
      })
    ).toBe(true);
  });

  it('allows a same-app Referer when Origin is omitted', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: null,
        referer: 'http://localhost:3060/home?tab=recent',
        nextOrigin: 'http://0.0.0.0:3060',
        host: 'localhost:3060',
        protocol: 'http:',
      })
    ).toBe(true);
  });

  it('rejects a foreign Referer', () => {
    expect(
      isOnApiSameOriginRequest({
        origin: null,
        referer: 'https://evil.example/phish',
        ...APP,
      })
    ).toBe(false);
  });

  it('reads Vercel preview hosts into extra origins', () => {
    process.env.VERCEL_URL = 'proj-abc123.vercel.app';
    process.env.VERCEL_BRANCH_URL =
      'https://onsocial-git-feature-team.vercel.app/path';
    expect(onApiDeploymentOrigins()).toEqual([
      'https://proj-abc123.vercel.app',
      'https://onsocial-git-feature-team.vercel.app',
    ]);
  });
});
