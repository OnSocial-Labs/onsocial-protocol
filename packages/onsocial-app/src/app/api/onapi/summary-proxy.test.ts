import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './[...path]/route';

const ORIGINAL_API_KEY = process.env.ONSOCIAL_API_KEY;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function summaryRequest(
  path: 'summaries/thread' | 'summaries/tighten',
  headers: Record<string, string>,
  body: unknown
): NextRequest {
  return new NextRequest(`http://localhost:3060/api/onapi/${path}`, {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3060',
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function routeContext(path: string) {
  return { params: Promise.resolve({ path: path.split('/') }) };
}

describe('OnAPI proxy summaries', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    restoreEnv('ONSOCIAL_API_KEY', ORIGINAL_API_KEY);
  });

  it.each(['summaries/thread', 'summaries/tighten'] as const)(
    'forwards the viewer JWT for %s and drops the client account header',
    async (path) => {
      process.env.ONSOCIAL_API_KEY = 'summary-service-key';
      const fetchMock = vi.fn(
        async () =>
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
      );
      vi.stubGlobal('fetch', fetchMock);

      const response = await POST(
        summaryRequest(
          path,
          {
            authorization: 'Bearer viewer.jwt.token',
            'x-onsocial-viewer': 'alice.near',
            'x-onsocial-viewer-token': 'client-supplied-token',
          },
          path.endsWith('tighten')
            ? { text: 'Ship Friday.' }
            : { author: 'alice.near', postId: 'root' }
        ),
        routeContext(path)
      );

      expect(response.status).toBe(200);
      const [target, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(target).toContain(`/${path}`);
      const headers = new Headers(init.headers);
      expect(headers.get('X-API-Key')).toBe('summary-service-key');
      expect(headers.get('x-onsocial-viewer-token')).toBe('viewer.jwt.token');
      expect(headers.get('x-onsocial-viewer')).toBeNull();
      expect(headers.get('authorization')).toBeNull();
    }
  );

  it('still attaches the API key when the browser has no JWT', async () => {
    process.env.ONSOCIAL_API_KEY = 'summary-service-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      summaryRequest(
        'summaries/thread',
        { 'x-onsocial-viewer': 'alice.near' },
        { author: 'alice.near', postId: 'root' }
      ),
      routeContext('summaries/thread')
    );

    expect(response.status).toBe(200);
    const headers = new Headers(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers
    );
    expect(headers.get('X-API-Key')).toBe('summary-service-key');
    expect(headers.get('x-onsocial-viewer-token')).toBeNull();
    expect(headers.get('x-onsocial-viewer')).toBeNull();
    expect(headers.get('x-onsocial-client-ip')).toBeNull();
  });

  it('replaces a client-supplied visitor IP with the platform address', async () => {
    process.env.ONSOCIAL_API_KEY = 'summary-service-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      summaryRequest(
        'summaries/thread',
        {
          'x-onsocial-client-ip': '198.51.100.99',
          'x-forwarded-for': '198.51.100.20, 10.0.0.1',
          'x-real-ip': '203.0.113.8',
          'x-vercel-forwarded-for': '203.0.113.4, 10.0.0.2',
        },
        { author: 'alice.near', postId: 'root' }
      ),
      routeContext('summaries/thread')
    );

    expect(response.status).toBe(200);
    const headers = new Headers(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers
    );
    expect(headers.get('x-onsocial-client-ip')).toBe('203.0.113.4');
  });

  it('uses x-real-ip when Vercel has not set x-vercel-forwarded-for', async () => {
    process.env.ONSOCIAL_API_KEY = 'summary-service-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    await POST(
      summaryRequest(
        'summaries/tighten',
        {
          'x-onsocial-client-ip': '198.51.100.99',
          'x-forwarded-for': '198.51.100.20, 10.0.0.1',
          'x-real-ip': '203.0.113.8',
        },
        { text: 'Ship Friday.' }
      ),
      routeContext('summaries/tighten')
    );

    const headers = new Headers(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers
    );
    expect(headers.get('x-onsocial-client-ip')).toBe('203.0.113.8');
  });

  it('uses the first x-forwarded-for hop when that is the only platform IP', async () => {
    process.env.ONSOCIAL_API_KEY = 'summary-service-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    await POST(
      summaryRequest(
        'summaries/thread',
        {
          'x-onsocial-client-ip': '198.51.100.99',
          'x-forwarded-for': '198.51.100.20, 10.0.0.1',
        },
        { author: 'alice.near', postId: 'root' }
      ),
      routeContext('summaries/thread')
    );

    const headers = new Headers(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers
    );
    expect(headers.get('x-onsocial-client-ip')).toBe('198.51.100.20');
  });

  it('rejects a script that sends no browser site headers', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      new NextRequest('http://localhost:3060/api/onapi/summaries/thread', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ author: 'alice.near', postId: 'root' }),
      }),
      routeContext('summaries/thread')
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Cross-origin OnAPI proxy requests are not allowed',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a same-origin GET-style fetch that omits Origin', async () => {
    process.env.ONSOCIAL_API_KEY = 'summary-service-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(
      new NextRequest('http://localhost:3060/api/onapi/summaries/thread', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'sec-fetch-site': 'same-origin',
        },
        body: JSON.stringify({ author: 'alice.near', postId: 'root' }),
      }),
      routeContext('summaries/thread')
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
