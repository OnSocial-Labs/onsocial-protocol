import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as proposalGet } from '@/app/api/governance/proposal/route';
import { GET as onApiGet } from '@/app/api/onapi/[...path]/route';
import { GET as seasonsGet } from '@/app/api/seasons/[...path]/route';
import {
  NO_STORE_CACHE_CONTROL,
  publicReadCacheControl,
} from '@/lib/public-read-cache';

const ORIGINAL_API_KEY = process.env.ONSOCIAL_API_KEY;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function onApiRequest(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3060/api/onapi/${path}`, {
    headers: { origin: 'http://localhost:3060', ...headers },
  });
}

describe('public read proxy cache headers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv('ONSOCIAL_API_KEY', ORIGINAL_API_KEY);
  });

  it('caches an anonymous scarces read and keeps auth and private GETs uncached', async () => {
    process.env.ONSOCIAL_API_KEY = 'test-key';
    const fetchMock = vi.fn(async (url: string) => {
      const path = String(url);
      const cache = path.includes('ft-balance-of')
        ? 'public, max-age=999'
        : 'no-store';
      return new Response('{}', {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': cache,
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const scarces = await onApiGet(
      onApiRequest('data/scarces-token?tokenId=s:15'),
      { params: Promise.resolve({ path: ['data', 'scarces-token'] }) }
    );
    expect(scarces.headers.get('cache-control')).toBe(
      publicReadCacheControl(30, 60)
    );

    const authed = await onApiGet(
      onApiRequest('data/scarces-token?tokenId=s:15', {
        authorization: 'Bearer viewer.jwt',
      }),
      { params: Promise.resolve({ path: ['data', 'scarces-token'] }) }
    );
    expect(authed.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);

    const balance = await onApiGet(
      onApiRequest('data/ft-balance-of?accountId=alice.testnet'),
      { params: Promise.resolve({ path: ['data', 'ft-balance-of'] }) }
    );
    expect(balance.headers.get('cache-control')).toBe('public, max-age=999');

    const count = await onApiGet(
      onApiRequest('developer/notifications/count', {
        authorization: 'Bearer viewer.jwt',
      }),
      {
        params: Promise.resolve({
          path: ['developer', 'notifications', 'count'],
        }),
      }
    );
    expect(count.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);
  });

  it('caches proposal and season registry reads unless the request is live or authenticated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"ok":true}', {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'cache-control': 'no-store',
            },
          })
      )
    );

    const proposal = await proposalGet(
      new NextRequest(
        'http://localhost:3060/api/governance/proposal?daoAccountId=dao.testnet&proposalId=1'
      )
    );
    expect(proposal.headers.get('cache-control')).toBe(
      publicReadCacheControl(15, 45)
    );

    const live = await proposalGet(
      new NextRequest(
        'http://localhost:3060/api/governance/proposal?daoAccountId=dao.testnet&proposalId=1&live=true'
      )
    );
    expect(live.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);

    const registry = await seasonsGet(
      new NextRequest('http://localhost:3060/api/seasons/registry'),
      { params: Promise.resolve({ path: ['registry'] }) }
    );
    expect(registry.headers.get('cache-control')).toBe(
      publicReadCacheControl(60, 120)
    );

    const mine = await seasonsGet(
      new NextRequest(
        'http://localhost:3060/api/seasons/season-one/me?account_id=alice.testnet'
      ),
      { params: Promise.resolve({ path: ['season-one', 'me'] }) }
    );
    expect(mine.headers.get('cache-control')).toBe(NO_STORE_CACHE_CONTROL);

    const authedRegistry = await seasonsGet(
      new NextRequest('http://localhost:3060/api/seasons/registry', {
        headers: { cookie: 'session=abc' },
      }),
      { params: Promise.resolve({ path: ['registry'] }) }
    );
    expect(authedRegistry.headers.get('cache-control')).toBe(
      NO_STORE_CACHE_CONTROL
    );
  });
});
