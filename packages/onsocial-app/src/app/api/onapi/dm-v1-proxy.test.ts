import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ACTIVE_API_URL } from '@/lib/app-config';
import { GET, POST } from './[...path]/route';
import {
  DM_APP_MEDIA_MAX_BYTES,
  DM_APP_MEDIA_PROXY_MAX_BYTES,
} from '@/features/messages/dm-plaintext';

const ORIGINAL_API_KEY = process.env.ONSOCIAL_API_KEY;

function restoreApiKey() {
  if (ORIGINAL_API_KEY === undefined) delete process.env.ONSOCIAL_API_KEY;
  else process.env.ONSOCIAL_API_KEY = ORIGINAL_API_KEY;
}

function routeContext(path: string) {
  return { params: Promise.resolve({ path: path.split('/') }) };
}

const SIGNING_ACCOUNT = 'alice.testnet';

/** Full user JWT: accountId, no appId. Gateway copies this payload onto req.auth. */
function userJwt(accountId: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'none', typ: 'JWT' })
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ accountId, kind: 'access', tier: 'free' })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

function gatewayAuthAccount(authorization: string | null): {
  accountId: string;
  appId?: string;
} {
  const token = authorization?.replace(/^Bearer\s+/i, '') ?? '';
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
    accountId: string;
    appId?: string;
  };
}

const USER_AUTH = `Bearer ${userJwt(SIGNING_ACCOUNT)}`;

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
          authorization: USER_AUTH,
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
    expect(headers.get('X-API-Key')).toBeNull();
    expect(headers.get('Authorization')).toBe(USER_AUTH);
    const auth = gatewayAuthAccount(headers.get('Authorization'));
    expect(auth.accountId).toBe(SIGNING_ACCOUNT);
    expect(auth.appId).toBeUndefined();
    expect(response.headers.get('cache-control')).toBe('no-store');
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
          'cache-control': 'public, max-age=60',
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
          authorization: USER_AUTH,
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
          authorization: USER_AUTH,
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
    expect(response.headers.get('cache-control')).toBe('no-store');
    const downloadHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(downloadHeaders.get('X-API-Key')).toBeNull();
    expect(downloadHeaders.get('Authorization')).toBe(USER_AUTH);
  });

  it('accepts a 4 MiB multipart ciphertext and rejects a body over the proxy cap', async () => {
    process.env.ONSOCIAL_API_KEY = 'dm-proxy-key';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ media: { id: 'media-1' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const boundary = 'dmboundary';
    const multipart = (fileBytes: number) => {
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="id"\r\n\r\nmedia-1\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="contentType"\r\n\r\nimage/png\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="nonce"\r\n\r\nbm9uY2U=\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="media.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      return Buffer.concat([head, Buffer.alloc(fileBytes, 7), tail]);
    };
    const accepted = multipart(DM_APP_MEDIA_MAX_BYTES);
    expect(accepted.byteLength).toBeGreaterThan(DM_APP_MEDIA_MAX_BYTES);
    expect(accepted.byteLength).toBeLessThanOrEqual(DM_APP_MEDIA_PROXY_MAX_BYTES);
    const posted = await POST(
      new NextRequest('http://localhost:3060/api/onapi/developer/dm/v1/media', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3060',
          authorization: USER_AUTH,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        body: new Uint8Array(accepted),
      }),
      routeContext('developer/dm/v1/media')
    );
    expect(posted.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledOnce();

    const rejectedBody = multipart(DM_APP_MEDIA_PROXY_MAX_BYTES);
    expect(rejectedBody.byteLength).toBeGreaterThan(DM_APP_MEDIA_PROXY_MAX_BYTES);
    const rejected = await POST(
      new NextRequest('http://localhost:3060/api/onapi/developer/dm/v1/media', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3060',
          authorization: USER_AUTH,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        body: new Uint8Array(rejectedBody),
      }),
      routeContext('developer/dm/v1/media')
    );
    expect(rejected.status).toBe(413);
    expect(await rejected.json()).toEqual({
      error: 'Photos and videos need to be 4 MB or smaller.',
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    const anonymous = new NextRequest(
      'http://localhost:3060/api/onapi/developer/dm/v1/messages',
      {
        method: 'GET',
        headers: { origin: 'http://localhost:3060' },
      }
    );
    const denied = await GET(
      anonymous,
      routeContext('developer/dm/v1/messages')
    );
    expect(denied.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledOnce();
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
