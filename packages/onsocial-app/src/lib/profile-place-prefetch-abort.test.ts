import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
} from '@/lib/public-profile-face-seed';
import {
  dedupePublicReadFetch,
  resetPublicReadFetchDedupeForTests,
} from '@/lib/public-read-fetch-dedupe';
import { clearDaoRolesClientCacheForTests } from '@/lib/fetch-dao-roles-client';

vi.mock('@/lib/profile-face-decode', () => ({
  decodeProfileFaceAvatar: async () => undefined,
  decodeProfileHero: async () => undefined,
}));

import {
  abortProfilePlacePrefetch,
  prefetchProfilePlace,
  prefetchProfilePlacePins,
  resetProfilePlacePrefetchForTests,
} from '@/lib/profile-place-prefetch';

const ACCOUNT = 'alice.near';

const PAGE_CONFIG = {
  mood: { id: 'moss' },
  face: { avatarMode: 'standard', heroSource: 'none' },
};

type FetchCall = {
  url: string;
  init?: RequestInit;
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function graphqlPageConfig(accountId: string, config: unknown) {
  return {
    data: {
      pagesCurrent: [
        {
          accountId,
          dataId: 'main',
          value: JSON.stringify(config),
          blockHeight: 1,
          blockTimestamp: '1',
          operation: 'set',
        },
      ],
    },
  };
}

function gatewayPageMain(config: unknown) {
  return { value: JSON.stringify(config) };
}

function isIndexerRequest(url: string): boolean {
  return url.includes('/graph/query');
}

function isGatewayPageMain(url: string): boolean {
  return url.includes('key=page%2Fmain') || url.includes('key=page/main');
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function hangUntilAbort(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    signal?.addEventListener('abort', () => reject(abortError()), {
      once: true,
    });
  });
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 1500
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function shellWithoutPageConfig() {
  return jsonResponse({
    displayName: 'Alice',
    offers: [],
    offersKnown: true,
    articlePresence: false,
  });
}

describe('profile place prefetch abort', () => {
  afterEach(() => {
    resetProfilePlacePrefetchForTests();
    clearPublicProfileFaceCacheForTests();
    clearDaoRolesClientCacheForTests();
    resetPublicReadFetchDedupeForTests();
    vi.unstubAllGlobals();
  });

  it('aborts the in-flight indexer page/main request when the last prefetch waiter cancels', async () => {
    const indexerCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          return hangUntilAbort(init);
        }
        if (isGatewayPageMain(url)) {
          throw new Error(
            'gateway must not run while the indexer read is in flight'
          );
        }
        return jsonResponse({});
      })
    );

    const pending = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => indexerCalls.length === 1, 'indexer page/main request');
    const signal = indexerCalls[0]?.init?.signal;
    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);

    abortProfilePlacePrefetch(ACCOUNT);
    expect(signal?.aborted).toBe(true);
    await pending;
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);
  });

  it('keeps the shared page/main read alive when pins join a full prefetch, in either order', async () => {
    for (const order of ['full-then-pins', 'pins-then-full'] as const) {
      resetProfilePlacePrefetchForTests();
      clearPublicProfileFaceCacheForTests();
      const indexerCalls: FetchCall[] = [];
      let releaseIndexer: ((value: Response) => void) | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('/api/profile/shell')) {
            return shellWithoutPageConfig();
          }
          if (url.includes('/api/profile/dao-roles')) {
            return jsonResponse({ memberships: {} });
          }
          if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
          if (isIndexerRequest(url)) {
            indexerCalls.push({ url, init });
            return new Promise<Response>((resolve, reject) => {
              releaseIndexer = resolve;
              init?.signal?.addEventListener(
                'abort',
                () => reject(abortError()),
                { once: true }
              );
            });
          }
          return jsonResponse({});
        })
      );

      const full =
        order === 'full-then-pins'
          ? prefetchProfilePlace(ACCOUNT)
          : Promise.resolve();
      if (order === 'full-then-pins') {
        await waitFor(
          () => indexerCalls.length === 1,
          `${order} indexer start`
        );
      }
      const pins = prefetchProfilePlacePins(ACCOUNT);
      if (order === 'pins-then-full') {
        await waitFor(
          () => indexerCalls.length === 1,
          `${order} indexer start`
        );
        void prefetchProfilePlace(ACCOUNT);
      }
      await waitFor(
        () => indexerCalls.length === 1,
        `${order} shared indexer request`
      );

      abortProfilePlacePrefetch(ACCOUNT);
      expect(indexerCalls[0]?.init?.signal?.aborted).not.toBe(true);
      releaseIndexer?.(jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG)));
      await pins;
      await full;
      expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
        moodId: 'moss',
        pinsKnown: true,
      });
      expect(indexerCalls).toHaveLength(1);
    }
  });

  it('cancels only the leaving waiter and aborts when the last signal waiter leaves', async () => {
    const indexerCalls: FetchCall[] = [];
    let releaseIndexer: ((value: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          return new Promise<Response>((resolve, reject) => {
            releaseIndexer = resolve;
            init?.signal?.addEventListener(
              'abort',
              () => reject(abortError()),
              { once: true }
            );
          });
        }
        return jsonResponse({});
      })
    );

    const first = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => indexerCalls.length === 1, 'first indexer request');
    const pins = prefetchProfilePlacePins(ACCOUNT);
    abortProfilePlacePrefetch(ACCOUNT);
    expect(indexerCalls[0]?.init?.signal?.aborted).not.toBe(true);
    releaseIndexer?.(jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG)));
    await pins;
    await first;
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).toBe(true);

    resetProfilePlacePrefetchForTests();
    clearPublicProfileFaceCacheForTests();
    indexerCalls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          return hangUntilAbort(init);
        }
        return jsonResponse({});
      })
    );
    const only = prefetchProfilePlace(ACCOUNT);
    await waitFor(
      () => indexerCalls.length === 1,
      'last waiter indexer request'
    );
    abortProfilePlacePrefetch(ACCOUNT);
    expect(indexerCalls[0]?.init?.signal?.aborted).toBe(true);
    await only;
  });

  it('does not start page/main after abort before the fallback read, and a retry issues a fresh request', async () => {
    let releaseShell: ((value: Response) => void) | undefined;
    let shellCalls = 0;
    const indexerCalls: FetchCall[] = [];
    const gatewayCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) {
          shellCalls += 1;
          if (shellCalls > 1) return shellWithoutPageConfig();
          return new Promise<Response>((resolve, reject) => {
            releaseShell = resolve;
            init?.signal?.addEventListener(
              'abort',
              () => reject(abortError()),
              { once: true }
            );
          });
        }
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          return jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG));
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push({ url, init });
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    const pending = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => releaseShell != null, 'shell request');
    abortProfilePlacePrefetch(ACCOUNT);
    releaseShell?.(shellWithoutPageConfig());
    await pending;
    expect(indexerCalls).toHaveLength(0);
    expect(gatewayCalls).toHaveLength(0);
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);

    const retry = prefetchProfilePlace(ACCOUNT);
    await retry;
    expect(indexerCalls.length).toBeGreaterThan(0);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('rethrows an aborted indexer read, skips the gateway, caches nothing, and retries fresh', async () => {
    const indexerCalls: FetchCall[] = [];
    const gatewayCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          if (indexerCalls.length === 1) return hangUntilAbort(init);
          return jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG));
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push({ url, init });
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    const pending = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => indexerCalls.length === 1, 'indexer request');
    abortProfilePlacePrefetch(ACCOUNT);
    await pending;
    expect(gatewayCalls).toHaveLength(0);
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);

    await prefetchProfilePlace(ACCOUNT);
    expect(indexerCalls).toHaveLength(2);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('aborts the gateway fallback, caches nothing, and retries with a new request', async () => {
    const gatewayCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          return jsonResponse({ errors: [{ message: 'indexer down' }] }, 500);
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push({ url, init });
          if (gatewayCalls.length === 1) return hangUntilAbort(init);
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    const pending = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => gatewayCalls.length === 1, 'gateway fallback');
    abortProfilePlacePrefetch(ACCOUNT);
    expect(gatewayCalls[0]?.init?.signal?.aborted).toBe(true);
    await pending;
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);

    await prefetchProfilePlace(ACCOUNT);
    expect(gatewayCalls).toHaveLength(2);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('does not cache {} when abort lands during the gateway body read', async () => {
    let releaseBody: (() => void) | undefined;
    const gatewayCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          return jsonResponse({ errors: [{ message: 'indexer down' }] }, 500);
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push({ url, init });
          if (gatewayCalls.length === 1) {
            return {
              ok: true,
              json: () =>
                new Promise((_resolve, reject) => {
                  releaseBody = () => reject(abortError());
                  init?.signal?.addEventListener(
                    'abort',
                    () => reject(abortError()),
                    { once: true }
                  );
                }),
            } as Response;
          }
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    const pending = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => releaseBody != null, 'gateway body read');
    abortProfilePlacePrefetch(ACCOUNT);
    releaseBody?.();
    await pending;
    expect(peekPublicProfileFace(ACCOUNT)?.moodId).not.toBe('moss');
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);

    await prefetchProfilePlace(ACCOUNT);
    expect(gatewayCalls).toHaveLength(2);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('ignores a late aborted result so it cannot clobber a newer page/main read', async () => {
    let releaseFirst: ((value: Response) => void) | undefined;
    const indexerCalls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push({ url, init });
          if (indexerCalls.length === 1) {
            return new Promise<Response>((resolve) => {
              releaseFirst = resolve;
            });
          }
          return jsonResponse(
            graphqlPageConfig(ACCOUNT, {
              mood: { id: 'ember' },
              face: { avatarMode: 'cover', heroSource: 'none' },
            })
          );
        }
        return jsonResponse({});
      })
    );

    const first = prefetchProfilePlace(ACCOUNT);
    await waitFor(() => indexerCalls.length === 1, 'first indexer request');
    abortProfilePlacePrefetch(ACCOUNT);
    await first;

    await prefetchProfilePlace(ACCOUNT);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'ember',
      pinsKnown: true,
    });

    releaseFirst?.(jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG)));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'ember',
      pinsKnown: true,
    });
  });

  it('still falls back to the gateway after a genuine indexer error', async () => {
    const gatewayCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          return jsonResponse({ errors: [{ message: 'indexer down' }] }, 500);
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push(url);
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    await prefetchProfilePlace(ACCOUNT);
    expect(gatewayCalls).toHaveLength(1);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('reuses a successful page/main read on the next prefetch', async () => {
    const indexerCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          indexerCalls.push(url);
          return jsonResponse(graphqlPageConfig(ACCOUNT, PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    await prefetchProfilePlace(ACCOUNT);
    await prefetchProfilePlace(ACCOUNT);
    expect(indexerCalls).toHaveLength(1);
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).toBe(true);
  });

  it('does not cache a 503 gateway fallback', async () => {
    const gatewayCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/profile/shell')) return shellWithoutPageConfig();
        if (url.includes('/api/profile/dao-roles')) {
          return jsonResponse({ memberships: {} });
        }
        if (url.includes('/api/offers')) return jsonResponse({ offers: [] });
        if (isIndexerRequest(url)) {
          return jsonResponse({ errors: [{ message: 'indexer down' }] }, 500);
        }
        if (isGatewayPageMain(url)) {
          gatewayCalls.push(url);
          if (gatewayCalls.length === 1) {
            return new Response('unavailable', { status: 503 });
          }
          return jsonResponse(gatewayPageMain(PAGE_CONFIG));
        }
        return jsonResponse({});
      })
    );

    await prefetchProfilePlace(ACCOUNT);
    expect(peekPublicProfileFace(ACCOUNT)?.pinsKnown).not.toBe(true);
    await prefetchProfilePlace(ACCOUNT);
    expect(gatewayCalls).toHaveLength(2);
    expect(peekPublicProfileFace(ACCOUNT)).toMatchObject({
      moodId: 'moss',
      pinsKnown: true,
    });
  });

  it('keeps dedupePublicReadFetch on the no-argument readonly client', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => {
        await gate;
        return jsonResponse({ data: { pagesCurrent: [] } });
      }
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = createReadOnlyOnSocialClient();
    const second = createReadOnlyOnSocialClient();
    const pending = Promise.all([
      first.query.pages.getConfig(ACCOUNT),
      second.query.pages.getConfig(ACCOUNT),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeUndefined();
    release();
    await pending;

    await dedupePublicReadFetch('/api/onapi/graph/query', {
      method: 'POST',
      body: '{"query":"q"}',
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
  });
});
