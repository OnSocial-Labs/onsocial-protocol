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
  });
});
