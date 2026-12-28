import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAppNearRpcRequestAuthorized } from '@/lib/app-near-rpc-auth';

function rpcRequest(url: string, origin: string): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      origin,
      referer: `${origin}/home`,
      'sec-fetch-site': 'same-origin',
    },
  });
}

describe('app NEAR RPC auth', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows a production loopback preview origin', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      isAppNearRpcRequestAuthorized(
        rpcRequest(
          'http://127.0.0.1:3071/api/near/rpc',
          'http://127.0.0.1:3071'
        )
      )
    ).toBe(true);
  });

  it('allows 127.0.0.1 when Next reports the request URL as localhost', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const request = new Request('http://localhost:3071/api/near/rpc', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3071',
        origin: 'http://127.0.0.1:3071',
        referer: 'http://127.0.0.1:3071/home',
        'sec-fetch-site': 'same-origin',
      },
    });
    expect(isAppNearRpcRequestAuthorized(request)).toBe(true);
  });

  it('allows a loopback preview served on every interface, but not on Vercel', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const request = () =>
      new Request('http://0.0.0.0:3071/api/near/rpc', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:3071',
          origin: 'http://127.0.0.1:3071',
          referer: 'http://127.0.0.1:3071/home',
          'sec-fetch-site': 'same-origin',
        },
      });
    vi.stubEnv('VERCEL', '');
    expect(isAppNearRpcRequestAuthorized(request())).toBe(true);
    vi.stubEnv('VERCEL', '1');
    expect(isAppNearRpcRequestAuthorized(request())).toBe(false);
  });

  it('rejects any other loopback address than the one serving the preview', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const served = 'http://127.0.0.1:3071/api/near/rpc';
    expect(
      isAppNearRpcRequestAuthorized(rpcRequest(served, 'http://127.0.0.1:4000'))
    ).toBe(false);
    expect(
      isAppNearRpcRequestAuthorized(rpcRequest(served, 'http://localhost:3071'))
    ).toBe(false);
  });

  it('does not trust a public Host header on a loopback request URL', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const request = new Request('http://localhost:3071/api/near/rpc', {
      method: 'POST',
      headers: {
        host: 'evil.example',
        origin: 'http://evil.example',
        referer: 'http://evil.example/home',
        'sec-fetch-site': 'same-origin',
      },
    });
    expect(isAppNearRpcRequestAuthorized(request)).toBe(false);
  });

  it('still allows the local 3060 app origin in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      isAppNearRpcRequestAuthorized(
        rpcRequest(
          'http://127.0.0.1:3071/api/near/rpc',
          'http://localhost:3060'
        )
      )
    ).toBe(true);
  });

  it('rejects a foreign origin on a public host', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      isAppNearRpcRequestAuthorized(
        rpcRequest(
          'https://testnet.app.onsocial.id/api/near/rpc',
          'https://evil.example'
        )
      )
    ).toBe(false);
  });
});
