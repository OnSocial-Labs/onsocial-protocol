import type { NearWalletBase } from '@hot-labs/near-connect';
import type { Session } from '@onsocial/sdk/advanced';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearAppGatewayAuth,
  ensureAppGatewayAuth,
} from '@/lib/app-gateway-auth';

const ACCOUNT = 'alice.near';

function jwtFor(accountId: string): string {
  const payload = btoa(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 60 * 60,
      accountId,
    })
  );
  return `e30.${payload}.sig`;
}

const SILENT_JWT = jwtFor(ACCOUNT);
const WALLET_JWT = jwtFor(ACCOUNT);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function silentSession(): Session {
  return {
    key: {
      publicKey: 'ed25519:silent',
      sign: async () => new Uint8Array(64),
    },
  } as unknown as Session;
}

function challengeResponse(): Response {
  return Response.json({
    challenge: {
      message: 'sign in',
      recipient: 'onsocial.testnet',
      nonce: btoa('nonce'),
    },
  });
}

function walletStub(
  signMessage: NearWalletBase['signMessage']
): NearWalletBase {
  return { signMessage } as NearWalletBase;
}

describe('ensureAppGatewayAuth', () => {
  afterEach(() => {
    clearAppGatewayAuth();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('does not wait on an in-flight wallet sign-in', async () => {
    const pendingSign = deferred<{
      accountId: string;
      signature: string;
      publicKey: string;
    }>();
    const signMessage = vi.fn(() => pendingSign.promise);
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/challenge')) return challengeResponse();
        const body = JSON.parse(String(init?.body)) as { publicKey?: string };
        const token =
          body.publicKey === 'ed25519:silent' ? SILENT_JWT : WALLET_JWT;
        return Response.json({ token });
      }
    );

    const walletPromise = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      wallet: walletStub(signMessage),
      allowWalletFallback: true,
    });
    await vi.waitFor(() => {
      expect(signMessage).toHaveBeenCalledOnce();
    });

    await expect(
      ensureAppGatewayAuth({
        accountId: ACCOUNT,
        allowWalletFallback: false,
      })
    ).resolves.toBeNull();

    const silentPromise = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      session: silentSession(),
      allowWalletFallback: false,
    });
    await expect(silentPromise).resolves.toBe(SILENT_JWT);
    expect(signMessage).toHaveBeenCalledOnce();

    let walletSettled = false;
    void walletPromise.then(
      () => {
        walletSettled = true;
      },
      () => {
        walletSettled = true;
      }
    );
    await Promise.resolve();
    expect(walletSettled).toBe(false);

    pendingSign.resolve({
      accountId: ACCOUNT,
      signature: 'sig',
      publicKey: 'ed25519:wallet',
    });
    await expect(walletPromise).resolves.toBe(WALLET_JWT);
  });

  it('dedupes concurrent silent session-key attempts', async () => {
    const pendingLogin = deferred<Response>();
    let logins = 0;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/challenge')) return challengeResponse();
      logins += 1;
      return pendingLogin.promise;
    });

    const session = silentSession();
    const first = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      session,
      allowWalletFallback: false,
    });
    const second = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      session,
      allowWalletFallback: false,
    });
    expect(second).toBe(first);

    await vi.waitFor(() => {
      expect(logins).toBe(1);
    });
    let settled = false;
    void first.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    pendingLogin.resolve(Response.json({ token: SILENT_JWT }));
    await expect(first).resolves.toBe(SILENT_JWT);
    await expect(second).resolves.toBe(SILENT_JWT);
    expect(logins).toBe(1);
  });

  it('lets a wallet caller reuse an in-flight silent login', async () => {
    const pendingLogin = deferred<Response>();
    const signMessage = vi.fn();
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/challenge')) return challengeResponse();
      return pendingLogin.promise;
    });

    const silent = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      session: silentSession(),
      allowWalletFallback: false,
    });
    const wallet = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      wallet: walletStub(signMessage),
      allowWalletFallback: true,
    });
    pendingLogin.resolve(Response.json({ token: SILENT_JWT }));
    await expect(silent).resolves.toBe(SILENT_JWT);
    await expect(wallet).resolves.toBe(SILENT_JWT);
    expect(signMessage).not.toHaveBeenCalled();
  });

  it('still dedupes wallet callers onto one sign prompt', async () => {
    const pendingSign = deferred<{
      accountId: string;
      signature: string;
      publicKey: string;
    }>();
    const signMessage = vi.fn(() => pendingSign.promise);
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/challenge')) return challengeResponse();
      return Response.json({ token: WALLET_JWT });
    });

    const wallet = walletStub(signMessage);
    const first = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      wallet,
      allowWalletFallback: true,
    });
    const second = ensureAppGatewayAuth({
      accountId: ACCOUNT,
      wallet,
    });
    expect(second).toBe(first);

    await vi.waitFor(() => {
      expect(signMessage).toHaveBeenCalledOnce();
    });
    pendingSign.resolve({
      accountId: ACCOUNT,
      signature: 'sig',
      publicKey: 'ed25519:wallet',
    });
    await expect(first).resolves.toBe(WALLET_JWT);
    await expect(second).resolves.toBe(WALLET_JWT);
    expect(signMessage).toHaveBeenCalledOnce();
  });

  it('does not open a wallet when silent login fails', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('no', { status: 500, statusText: 'no' })
    );
    const signMessage = vi.fn();
    await expect(
      ensureAppGatewayAuth({
        accountId: ACCOUNT,
        session: silentSession(),
        wallet: walletStub(signMessage),
        allowWalletFallback: false,
      })
    ).rejects.toThrow(/auth challenge/i);
    expect(signMessage).not.toHaveBeenCalled();
  });
});
