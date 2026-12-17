import { describe, expect, it } from 'vitest';
import {
  governanceProposalPublicCacheControl,
  NO_STORE_CACHE_CONTROL,
  onApiPublicGetCacheControl,
  publicReadCacheControl,
  requestCarriesAuthCredential,
  resolveAnonymousReadCacheControl,
  resolveOnApiProxyCacheControl,
  seasonsPublicReadCacheControl,
} from '@/lib/public-read-cache';

function headers(init: Record<string, string> = {}) {
  return new Headers(init);
}

describe('requestCarriesAuthCredential', () => {
  it('ignores hint cookies and empty authorization', () => {
    expect(requestCarriesAuthCredential(headers())).toBe(false);
    expect(
      requestCarriesAuthCredential(headers({ authorization: '   ' }))
    ).toBe(false);
    expect(
      requestCarriesAuthCredential(
        headers({
          cookie: 'os-wallet-account=alice.near; os-home-feed=1; author=ada',
        })
      )
    ).toBe(false);
  });

  it('treats a credential header or auth cookie as private', () => {
    expect(
      requestCarriesAuthCredential(
        headers({ authorization: 'Bearer viewer.jwt' })
      )
    ).toBe(true);
    expect(
      requestCarriesAuthCredential(headers({ cookie: 'session=abc' }))
    ).toBe(true);
    expect(
      requestCarriesAuthCredential(
        headers({ cookie: 'os-home-feed=1; next-auth.session-token=xyz' })
      )
    ).toBe(true);
  });
});

describe('public read cache headers', () => {
  it('caches anonymous public GETs and keeps auth, mutations, and live reads uncached', () => {
    expect(onApiPublicGetCacheControl('GET', 'data/scarces-token')).toBe(
      publicReadCacheControl(30, 60)
    );
    expect(onApiPublicGetCacheControl('GET', 'intents/near-usd')).toBe(
      publicReadCacheControl(15, 45)
    );
    expect(onApiPublicGetCacheControl('POST', 'graph/query')).toBeNull();
    expect(onApiPublicGetCacheControl('GET', 'data/ft-balance-of')).toBeNull();
    expect(
      onApiPublicGetCacheControl('GET', 'developer/notifications/count')
    ).toBeNull();

    expect(
      resolveOnApiProxyCacheControl({
        method: 'GET',
        path: 'data/scarces-token',
        status: 200,
        headers: headers(),
        forwardAuthorization: false,
        pinNoStore: false,
      })
    ).toBe(publicReadCacheControl(30, 60));

    expect(
      resolveOnApiProxyCacheControl({
        method: 'GET',
        path: 'data/scarces-token',
        status: 200,
        headers: headers({ authorization: 'Bearer secret' }),
        forwardAuthorization: false,
        pinNoStore: false,
      })
    ).toBe(NO_STORE_CACHE_CONTROL);

    expect(
      resolveOnApiProxyCacheControl({
        method: 'GET',
        path: 'developer/notifications/count',
        status: 200,
        headers: headers({ authorization: 'Bearer secret' }),
        forwardAuthorization: true,
        pinNoStore: false,
      })
    ).toBe(NO_STORE_CACHE_CONTROL);

    expect(
      resolveOnApiProxyCacheControl({
        method: 'GET',
        path: 'data/ft-balance-of',
        status: 200,
        headers: headers(),
        forwardAuthorization: false,
        pinNoStore: false,
      })
    ).toBeNull();

    expect(
      resolveOnApiProxyCacheControl({
        method: 'GET',
        path: 'data/scarces-token',
        status: 502,
        headers: headers(),
        forwardAuthorization: false,
        pinNoStore: false,
      })
    ).toBe(NO_STORE_CACHE_CONTROL);
  });

  it('caches registry, status, and standings, and skips account or live reads', () => {
    expect(seasonsPublicReadCacheControl(['registry'])).toBe(
      publicReadCacheControl(60, 120)
    );
    expect(seasonsPublicReadCacheControl(['season-one', 'status'])).toBe(
      publicReadCacheControl(30, 60)
    );
    expect(seasonsPublicReadCacheControl(['season-one', 'standings'])).toBe(
      publicReadCacheControl(15, 45)
    );
    expect(seasonsPublicReadCacheControl(['season-one', 'me'])).toBeNull();
    expect(
      seasonsPublicReadCacheControl(['season-one', 'claims', 'alice.testnet'])
    ).toBeNull();

    expect(governanceProposalPublicCacheControl(new URLSearchParams())).toBe(
      publicReadCacheControl(15, 45)
    );
    expect(
      governanceProposalPublicCacheControl(new URLSearchParams('live=true'))
    ).toBeNull();

    expect(
      resolveAnonymousReadCacheControl({
        headers: headers({ cookie: 'session=1' }),
        status: 200,
        cacheControl: publicReadCacheControl(60, 120),
      })
    ).toBe(NO_STORE_CACHE_CONTROL);
    expect(
      resolveAnonymousReadCacheControl({
        headers: headers(),
        status: 200,
        cacheControl: null,
      })
    ).toBe(NO_STORE_CACHE_CONTROL);
  });
});
