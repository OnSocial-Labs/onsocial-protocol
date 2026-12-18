import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dedupePublicReadFetch,
  resetPublicReadFetchDedupeForTests,
} from '@/lib/public-read-fetch-dedupe';

describe('dedupePublicReadFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetPublicReadFetchDedupeForTests();
  });

  it('shares one in-flight graph query and scarces read, then fetches again', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const graphInit = {
      method: 'POST',
      body: '{"query":"q"}',
    } satisfies RequestInit;
    const pending = Promise.all([
      dedupePublicReadFetch('/api/onapi/graph/query', graphInit),
      dedupePublicReadFetch('/api/onapi/graph/query', graphInit),
      dedupePublicReadFetch('/api/onapi/data/scarces-token?tokenId=s:1'),
      dedupePublicReadFetch('/api/onapi/data/scarces-token?tokenId=s:1'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    const bodies = await Promise.all((await pending).map((res) => res.json()));
    expect(bodies).toEqual([
      { ok: true },
      { ok: true },
      { ok: true },
      { ok: true },
    ]);

    await dedupePublicReadFetch('/api/onapi/graph/query', graphInit);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not share a different body, auth header, or unrelated request', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([
      dedupePublicReadFetch('/api/onapi/graph/query', {
        method: 'POST',
        body: '{"query":"a"}',
      }),
      dedupePublicReadFetch('/api/onapi/graph/query', {
        method: 'POST',
        body: '{"query":"b"}',
        headers: { authorization: 'Bearer a' },
      }),
      dedupePublicReadFetch('/api/onapi/data/ft-balance-of?accountId=alice'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
