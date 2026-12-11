import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ACTIVE_API_URL } from '@/lib/app-config';
import { GET, POST } from './[...path]/route';

const ORIGINAL_API_KEY = process.env.ONSOCIAL_API_KEY;

function restoreApiKey() {
  if (ORIGINAL_API_KEY === undefined) delete process.env.ONSOCIAL_API_KEY;
  else process.env.ONSOCIAL_API_KEY = ORIGINAL_API_KEY;
}

function routeContext(path: string) {
  return { params: Promise.resolve({ path: path.split('/') }) };
}

describe('OnAPI proxy DM v1', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    restoreApiKey();
  });

  it('forwards device-auth headers and a JSON message body', async () => {
    process.env.ONSOCIAL_API_KEY = 'dm-proxy-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: { id: 'm1' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/messages',
      {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3060',
          'content-type': 'application/json',
          'x-onsocial-dm-device': 'device-1',
          'x-onsocial-dm-sig': 'c2ln',
          'x-onsocial-dm-ts': '1700000000000',
        },
        body: JSON.stringify({ ciphertext: 'aabb' }),
      }
    );

    const response = await POST(
      request,
      routeContext('developer/dm/v1/messages')
    );
    expect(response.status).toBe(201);
    const [target, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(target).toBe(
      `${ACTIVE_API_URL.replace(/\/$/, '')}/developer/dm/v1/messages`
    );
    const headers = new Headers(init.headers);
    expect(headers.get('X-API-Key')).toBe('dm-proxy-key');
    expect(headers.get('x-onsocial-dm-device')).toBe('device-1');
    expect(headers.get('x-onsocial-dm-sig')).toBe('c2ln');
    expect(headers.get('x-onsocial-dm-ts')).toBe('1700000000000');
    expect(init.body).toBe(JSON.stringify({ ciphertext: 'aabb' }));
  });

  it('passes media upload and download bytes through without decoding text', async () => {
    process.env.ONSOCIAL_API_KEY = 'dm-proxy-key';
    const ciphertext = Uint8Array.from([0, 255, 10, 32, 127]);
    let uploaded: Uint8Array | null = null;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        uploaded = new Uint8Array(init.body as ArrayBuffer);
        return new Response(JSON.stringify({ media: { id: 'media-1' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(ciphertext, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'X-OnSocial-DM-Media-Content-Type': 'image/png',
          'X-OnSocial-DM-Media-Nonce': 'bm9uY2U=',
          'X-OnSocial-DM-Media-Sha256': 'abc123',
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const upload = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/media',
      {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3060',
          'content-type': 'multipart/form-data; boundary=dm',
          'x-onsocial-dm-device': 'device-1',
          'x-onsocial-dm-sig': 'c2ln',
          'x-onsocial-dm-ts': '1700000000000',
        },
        body: ciphertext,
      }
    );
    const posted = await POST(upload, routeContext('developer/dm/v1/media'));
    expect(posted.status).toBe(201);
    expect(Array.from(uploaded ?? [])).toEqual(Array.from(ciphertext));
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('content-type')
    ).toContain('multipart/form-data');

    const download = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/media/media-1',
      {
        method: 'GET',
        headers: {
          origin: 'http://localhost:3060',
          'x-onsocial-dm-device': 'device-1',
          'x-onsocial-dm-sig': 'c2ln',
          'x-onsocial-dm-ts': '1700000000000',
        },
      }
    );
    const response = await GET(
      download,
      routeContext('developer/dm/v1/media/media-1')
    );
    expect(response.status).toBe(200);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(ciphertext)
    );
    expect(response.headers.get('X-OnSocial-DM-Media-Content-Type')).toBe(
      'image/png'
    );
    expect(response.headers.get('X-OnSocial-DM-Media-Nonce')).toBe('bm9uY2U=');
    expect(response.headers.get('X-OnSocial-DM-Media-Sha256')).toBe('abc123');
  });

  it('rejects an unlisted DM route and a parent-segment traversal', async () => {
    process.env.ONSOCIAL_API_KEY = 'dm-proxy-key';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const unlisted = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/x',
      {
        method: 'GET',
        headers: { origin: 'http://localhost:3060' },
      }
    );
    const missing = await GET(unlisted, routeContext('developer/dm/v1/x'));
    expect(missing.status).toBe(404);

    const traversal = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/..',
      {
        method: 'GET',
        headers: { origin: 'http://localhost:3060' },
      }
    );
    const escaped = await GET(traversal, routeContext('developer/dm/v1/..'));
    expect(escaped.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
