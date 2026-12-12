/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnSocial, generateDmDevice } from '@onsocial/sdk';
import { clearAppGatewayAuth } from '@/lib/app-gateway-auth';
import { attachDmGatewayAuth } from './dm-gateway-auth';

function userJwt(accountId: string): string {
  const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({
      accountId,
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
    })
  );
  return `${header}.${payload}.sig`;
}

describe('DM gateway auth', () => {
  afterEach(() => {
    clearAppGatewayAuth();
    sessionStorage.clear();
  });

  it('sends Authorization Bearer on a mailbox read', async () => {
    const accountId = 'alice.testnet';
    const token = userJwt(accountId);
    sessionStorage.setItem(
      `onsocial.app.gateway.jwt.${accountId}`,
      token
    );
    let sent: RequestInit | undefined;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      sent = init;
      return new Response(JSON.stringify({ messages: [], nextCursor: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const client = new OnSocial({
      network: 'testnet',
      gatewayUrl: 'https://gateway.test',
      fetch: fetchMock as unknown as typeof fetch,
    });
    await attachDmGatewayAuth({
      client,
      accountId,
      allowWalletFallback: false,
    });
    await client.dm.list({
      accountId,
      device: generateDmDevice(),
    });
    const headers = new Headers(sent?.headers);
    expect(headers.get('Authorization')).toBe(`Bearer ${token}`);
  });
});
