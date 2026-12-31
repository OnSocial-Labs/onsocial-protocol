import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchAppBrowserRequest,
  holdDmMailboxFetches,
  isDmMailboxAbortableFetch,
  resetDmMailboxFetchForTests,
} from '@/lib/dm-mailbox-fetch';
import { resetPublicReadFetchDedupeForTests } from '@/lib/public-read-fetch-dedupe';

afterEach(() => {
  vi.unstubAllGlobals();
  resetDmMailboxFetchForTests();
  resetPublicReadFetchDedupeForTests();
});

describe('isDmMailboxAbortableFetch', () => {
  it('aborts only mailbox list GET and wait', () => {
    expect(
      isDmMailboxAbortableFetch(
        '/api/onapi/developer/dm/v1/messages?limit=50',
        'GET'
      )
    ).toBe(true);
    expect(
      isDmMailboxAbortableFetch(
        '/api/onapi/developer/dm/v1/messages/wait?after=1',
        'GET'
      )
    ).toBe(true);
    expect(
      isDmMailboxAbortableFetch('/api/onapi/developer/dm/v1/messages', 'POST')
    ).toBe(false);
    expect(
      isDmMailboxAbortableFetch(
        '/api/onapi/developer/dm/v1/messages/0123456789abcdef',
        'DELETE'
      )
    ).toBe(false);
    expect(
      isDmMailboxAbortableFetch('/api/onapi/developer/dm/v1/backup', 'GET')
    ).toBe(false);
  });
});

describe('fetchAppBrowserRequest', () => {
  it('aborts list and wait when the last watcher leaves, and leaves send, unsend, and backup running', async () => {
    const started: Array<{
      url: string;
      method: string;
      signal?: AbortSignal;
    }> = [];
    const pending = new Map<string, (response: Response) => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const method = (init?.method ?? 'GET').toUpperCase();
        started.push({ url, method, signal: init?.signal ?? undefined });
        return new Promise<Response>((resolve, reject) => {
          const key = `${method} ${url}`;
          pending.set(key, resolve);
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      })
    );

    const release = holdDmMailboxFetches();
    const list = fetchAppBrowserRequest(
      '/api/onapi/developer/dm/v1/messages?limit=50',
      { method: 'GET' }
    );
    const wait = fetchAppBrowserRequest(
      '/api/onapi/developer/dm/v1/messages/wait',
      { method: 'GET' }
    );
    const send = fetchAppBrowserRequest('/api/onapi/developer/dm/v1/messages', {
      method: 'POST',
    });
    const unsend = fetchAppBrowserRequest(
      '/api/onapi/developer/dm/v1/messages/0123456789abcdef',
      { method: 'DELETE' }
    );
    const backup = fetchAppBrowserRequest('/api/onapi/developer/dm/v1/backup', {
      method: 'GET',
    });

    release();

    await expect(list).rejects.toMatchObject({ name: 'AbortError' });
    await expect(wait).rejects.toMatchObject({ name: 'AbortError' });

    pending.get('POST /api/onapi/developer/dm/v1/messages')?.(
      new Response('{}', { status: 200 })
    );
    pending.get(
      'DELETE /api/onapi/developer/dm/v1/messages/0123456789abcdef'
    )?.(new Response('{}', { status: 200 }));
    pending.get('GET /api/onapi/developer/dm/v1/backup')?.(
      new Response('{}', { status: 200 })
    );

    await expect(send).resolves.toMatchObject({ status: 200 });
    await expect(unsend).resolves.toMatchObject({ status: 200 });
    await expect(backup).resolves.toMatchObject({ status: 200 });

    expect(
      started.find((entry) => entry.method === 'POST')?.signal?.aborted
    ).not.toBe(true);
    expect(
      started.find((entry) => entry.method === 'DELETE')?.signal?.aborted
    ).not.toBe(true);
    expect(
      started.find((entry) => entry.url.endsWith('/backup'))?.signal?.aborted
    ).not.toBe(true);
  });
});
