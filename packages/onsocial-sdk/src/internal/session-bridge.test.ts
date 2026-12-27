// ---------------------------------------------------------------------------
// session-bridge tests — verifies prepare→sign→relay/signed pipeline
// ---------------------------------------------------------------------------

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetLatestBlockCache,
  __resetSessionRelayQueues,
  composeAndSign,
  signAndRelay,
  SessionRequiredError,
} from './session-bridge.js';
import { NeedsWalletConfirmationError, Session } from '../advanced/session.js';
import { RelayExecutionError, type HttpClient } from './http.js';
import type { SessionKey } from '../advanced/session-key.js';

beforeEach(() => {
  __resetLatestBlockCache();
  __resetSessionRelayQueues();
});

function makeHttp(responses: Record<string, unknown>): HttpClient {
  return {
    get: vi.fn(async (path: string) => {
      if (!(path in responses)) {
        throw new Error(`unexpected GET to ${path}`);
      }
      return responses[path];
    }),
    post: vi.fn(async (path: string) => {
      if (!(path in responses)) {
        throw new Error(`unexpected POST to ${path}`);
      }
      return responses[path];
    }),
  } as unknown as HttpClient;
}

function appSession(): {
  session: Session;
  proofs: { nonce: number; expires_at: string }[];
} {
  const proofs: { nonce: number; expires_at: string }[] = [];
  const key: SessionKey = {
    publicKey: 'ed25519:AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
    sign: async () => new Uint8Array(64),
  };
  const session = new Session({
    network: 'testnet',
    accountId: 'alice.testnet',
    contract: 'core',
    key,
    methodNames: ['execute_app'],
    appId: 'widget',
  });
  const sign = session.signExecuteAppArgs.bind(session);
  session.signExecuteAppArgs = async (requestJson, expiresAt) => {
    const signed = await sign(requestJson, expiresAt);
    proofs.push({
      nonce: signed.app_auth.nonce,
      expires_at: signed.app_auth.expires_at,
    });
    return signed;
  };
  return { session, proofs };
}

function walletPrepareHttp(): HttpClient {
  return makeHttp({
    '/compose/prepare/set': {
      action: { type: 'set', data: { 'apps/widget/item': '1' } },
      target_account: 'core.onsocial.testnet',
    },
  });
}

function walletExpiredFailure(): Record<string, unknown> {
  return {
    transaction_outcome: { id: 'failed-hash' },
    status: {
      Failure: {
        ActionError: {
          index: 0,
          kind: {
            FunctionCallError: {
              ExecutionError: 'Smart contract panicked: app auth expired',
            },
          },
        },
      },
    },
  };
}

function relayHttp(delegate: () => unknown): HttpClient {
  return {
    get: async (path: string) => {
      if (path === '/relay/latest-block') return { block_height: 10 };
      throw new Error(`unexpected GET ${path}`);
    },
    post: async (path: string) => {
      if (path === '/compose/prepare/set') {
        return {
          action: { type: 'set', data: { 'apps/widget/item': '1' } },
          target_account: 'core.onsocial.testnet',
        };
      }
      if (path.startsWith('/relay/delegate')) return delegate();
      throw new Error(`unexpected POST ${path}`);
    },
  } as unknown as HttpClient;
}

function makeSession(
  opts: {
    supportsAttachedDeposit?: boolean;
    methodNames?: readonly string[];
  } = {}
): Session {
  return {
    supportsAttachedDeposit: opts.supportsAttachedDeposit ?? false,
    methodNames: opts.methodNames,
    ensureNonceAboveAccessKeyFloor: vi.fn(),
    signComposeDelegate: vi.fn(async () => ({
      base64: 'BASE64_DELEGATE_BLOB',
      nonce: 1,
    })),
  } as unknown as Session;
}

describe('composeAndSign', () => {
  it('throws SessionRequiredError when no session is attached', async () => {
    const http = makeHttp({});
    await expect(
      composeAndSign(http, null, 'set', { foo: 'bar' }, 'social.setProfile')
    ).rejects.toBeInstanceOf(SessionRequiredError);
  });

  it('runs the prepare → sign → relay/delegate pipeline', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 12345 },
      '/relay/delegate': { txHash: 'tx_abc' },
    });
    const session = makeSession({ supportsAttachedDeposit: true });

    const result = await composeAndSign(
      http,
      session,
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set'
    );

    expect(result).toEqual({ txHash: 'tx_abc' });
    expect(http.post).toHaveBeenNthCalledWith(1, '/compose/prepare/set', {
      path: 'profile/name',
      value: 'Alice',
    });
    expect(http.post).toHaveBeenLastCalledWith('/relay/delegate', {
      signed_delegate: 'BASE64_DELEGATE_BLOB',
    });
    expect(session.signComposeDelegate).toHaveBeenCalledWith({
      action: { type: 'set', data: { 'profile/name': 'Alice' } },
      targetContract: 'core.onsocial.testnet',
      maxBlockHeight: 12345n + 1000n,
    });
    expect(session.ensureNonceAboveAccessKeyFloor).toHaveBeenCalledWith(12345n);
  });

  it('threads targetAccount into request namespace while keeping prepared receiver', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Dao' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 50 },
      '/relay/delegate': { txHash: 'tx_ns' },
    });
    const session = makeSession();

    await composeAndSign(
      http,
      session,
      'set',
      {
        path: 'profile/name',
        value: 'Dao',
        targetAccount: 'core.onsocial.testnet',
      },
      'social.set',
      { targetAccount: 'dao.testnet' }
    );

    expect(session.signComposeDelegate).toHaveBeenCalledWith(
      expect.objectContaining({
        targetContract: 'core.onsocial.testnet',
        targetAccount: 'dao.testnet',
      })
    );
    const signed = (
      session.signComposeDelegate as unknown as {
        mock: {
          calls: Array<[{ targetContract: string; targetAccount?: string }]>;
        };
      }
    ).mock.calls[0]?.[0];
    expect(signed?.targetContract).toBe('core.onsocial.testnet');
    expect(signed?.targetAccount).toBe('dao.testnet');
    expect(signed?.targetAccount).not.toBe(signed?.targetContract);
  });

  it('omits request namespace owner when composeAndSign targetAccount is unset', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 50 },
      '/relay/delegate': { txHash: 'tx_default' },
    });
    const session = makeSession();

    await composeAndSign(
      http,
      session,
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set'
    );

    const signed = (
      session.signComposeDelegate as unknown as {
        mock: {
          calls: Array<[{ targetContract: string; targetAccount?: string }]>;
        };
      }
    ).mock.calls[0]?.[0];
    expect(signed?.targetContract).toBe('core.onsocial.testnet');
    expect(signed?.targetAccount).toBeUndefined();
  });

  it('calls execute_session only when that session key permits it', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 10 },
      '/relay/delegate': { txHash: 'tx_migrated' },
    });
    const migrated = makeSession({ methodNames: ['execute_session'] });
    await composeAndSign(http, migrated, 'set', {}, 'social.set');
    expect(migrated.signComposeDelegate).toHaveBeenCalledWith(
      expect.objectContaining({ methodName: 'execute_session' })
    );

    const legacy = makeSession();
    const legacyHttp = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 10 },
      '/relay/delegate': { txHash: 'tx_legacy' },
    });
    await composeAndSign(legacyHttp, legacy, 'set', {}, 'social.set');
    const legacyCall = (
      legacy.signComposeDelegate as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls[0]?.[0] as { methodName?: string };
    expect(legacyCall.methodName).toBeUndefined();
  });

  it('rejects a relayed 1 yocto deposit from a function-call key', async () => {
    const http = makeHttp({
      '/relay/latest-block': { block_height: 1 },
      '/relay/delegate': { txHash: 'nope' },
    });
    const session = makeSession();
    await expect(
      signAndRelay(
        http,
        session,
        { type: 'set', data: { 'profile/name': 'Ada' } },
        'core.onsocial.testnet',
        'social.set',
        { depositYocto: '1' }
      )
    ).rejects.toBeInstanceOf(NeedsWalletConfirmationError);
  });

  it('passes an execute_app expiresAt string through to the signer', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'apps/widget/item': '1' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 10 },
      '/relay/delegate': { txHash: 'tx_app' },
    });
    const session = makeSession({
      methodNames: ['execute_app'],
      supportsAttachedDeposit: true,
    });
    await composeAndSign(http, session, 'set', {}, 'social.set', {
      expiresAt: '1700000300000000000',
    });
    expect(session.signComposeDelegate).toHaveBeenCalledWith(
      expect.objectContaining({
        methodName: 'execute_app',
        expiresAt: '1700000300000000000',
      })
    );
  });

  it('retries execute_app once when the refusal is app auth expired', async () => {
    const { session, proofs } = appSession();
    let calls = 0;
    const http = relayHttp(() => {
      calls += 1;
      if (calls === 1) {
        return {
          success: false,
          status: 'failure',
          error: 'app auth expired',
          tx_hash: 'tx_old',
        };
      }
      return { txHash: 'tx_fresh' };
    });
    const result = await composeAndSign(
      http,
      session,
      'set',
      {},
      'social.set',
      { expiresAt: '1' }
    );
    expect(result.txHash).toBe('tx_fresh');
    expect(proofs).toHaveLength(2);
    expect(proofs[0]?.nonce).not.toBe(proofs[1]?.nonce);
    expect(proofs[0]?.expires_at).toBe('1');
    expect(proofs[1]?.expires_at).not.toBe(proofs[0]?.expires_at);
  });

  it('surfaces a second app auth expired refusal', async () => {
    const { session, proofs } = appSession();
    const http = relayHttp(() => ({
      success: false,
      status: 'failure',
      error: 'app auth expired',
    }));
    await expect(
      composeAndSign(http, session, 'set', {}, 'social.set', {
        expiresAt: '1',
      })
    ).rejects.toBeInstanceOf(RelayExecutionError);
    expect(proofs).toHaveLength(2);
  });

  it('does not retry execute_app on another refusal or a bare unreachable trap', async () => {
    const other = appSession();
    const otherHttp = relayHttp(() => ({
      success: false,
      error: 'invalid app signature',
    }));
    const otherResult = await composeAndSign(
      otherHttp,
      other.session,
      'set',
      {},
      'social.set'
    );
    expect(otherResult).toMatchObject({ error: 'invalid app signature' });
    expect(other.proofs).toHaveLength(1);

    const trapped = appSession();
    const trappedHttp = relayHttp(() => ({
      success: false,
      error: 'WebAssembly trap: An unreachable opcode was executed.',
    }));
    const trappedResult = await composeAndSign(
      trappedHttp,
      trapped.session,
      'set',
      {},
      'social.set'
    );
    expect(trappedResult).toMatchObject({
      error: 'WebAssembly trap: An unreachable opcode was executed.',
    });
    expect(trapped.proofs).toHaveLength(1);
  });

  it('does not retry a successful relay whose payload mentions app auth expired', async () => {
    const { session, proofs } = appSession();
    const http = relayHttp(() => ({
      success: true,
      status: 'success',
      txHash: 'tx_ok',
      result: { value: 'app auth expired' },
      log: 'app auth expired',
    }));
    const result = await composeAndSign(http, session, 'set', {}, 'social.set');
    expect(result.txHash).toBe('tx_ok');
    expect(proofs).toHaveLength(1);
  });

  it('does not retry a successful wallet result whose payload mentions app auth expired', async () => {
    const { session, proofs } = appSession();
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'apps/widget/item': '1' } },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({
      txHash: 'tx_wallet',
      log: 'app auth expired',
      result: 'app auth expired',
    }));
    const result = await composeAndSign(
      http,
      session,
      'set',
      {},
      'social.set',
      {
        broadcast: { kind: 'wallet', signer },
      }
    );
    expect(result.txHash).toBe('tx_wallet');
    expect(signer).toHaveBeenCalledTimes(1);
    expect(proofs).toHaveLength(1);
  });

  it('retries a wallet Failure carrying app auth expired exactly once', async () => {
    const { session, proofs } = appSession();
    let calls = 0;
    const signer = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return walletExpiredFailure();
      return { txHash: 'tx_fresh' };
    });
    const result = await composeAndSign(
      walletPrepareHttp(),
      session,
      'set',
      {},
      'social.set',
      { broadcast: { kind: 'wallet', signer }, expiresAt: '1' }
    );
    expect(result.txHash).toBe('tx_fresh');
    expect(signer).toHaveBeenCalledTimes(2);
    expect(proofs).toHaveLength(2);
    expect(proofs[0]?.nonce).not.toBe(proofs[1]?.nonce);
    expect(proofs[0]?.expires_at).toBe('1');
    expect(proofs[1]?.expires_at).not.toBe(proofs[0]?.expires_at);
  });

  it('retries once when the signer throws the app signer failure text', async () => {
    const { session, proofs } = appSession();
    let calls = 0;
    const signer = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error(
          'Transaction reverted on-chain: Smart contract panicked: app auth expired'
        );
      }
      return { txHash: 'tx_fresh' };
    });
    const result = await composeAndSign(
      walletPrepareHttp(),
      session,
      'set',
      {},
      'social.set',
      { broadcast: { kind: 'wallet', signer }, expiresAt: '1' }
    );
    expect(result.txHash).toBe('tx_fresh');
    expect(signer).toHaveBeenCalledTimes(2);
    expect(proofs).toHaveLength(2);
    expect(proofs[0]?.expires_at).not.toBe(proofs[1]?.expires_at);
  });

  it('does not retry a wallet Failure that lacks app auth expired', async () => {
    const { session, proofs } = appSession();
    const signer = vi.fn(async () => ({
      transaction_outcome: { id: 'failed-hash' },
      status: { Failure: { ActionError: {} } },
    }));
    await expect(
      composeAndSign(walletPrepareHttp(), session, 'set', {}, 'social.set', {
        broadcast: { kind: 'wallet', signer },
      })
    ).rejects.toThrow('Transaction reverted on-chain');
    expect(signer).toHaveBeenCalledTimes(1);
    expect(proofs).toHaveLength(1);
  });

  it('does not retry a second wallet Failure that is still expired', async () => {
    const { session, proofs } = appSession();
    const signer = vi.fn(async () => walletExpiredFailure());
    await expect(
      composeAndSign(walletPrepareHttp(), session, 'set', {}, 'social.set', {
        broadcast: { kind: 'wallet', signer },
      })
    ).rejects.toThrow('app auth expired');
    expect(signer).toHaveBeenCalledTimes(2);
    expect(proofs).toHaveLength(2);
  });

  it('calls execute_app when that is the only method on the key', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'apps/widget/item': '1' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 10 },
      '/relay/delegate': { txHash: 'tx_app' },
    });
    const session = makeSession({ methodNames: ['execute_app'] });
    await composeAndSign(http, session, 'set', {}, 'social.set');
    expect(session.signComposeDelegate).toHaveBeenCalledWith(
      expect.objectContaining({ methodName: 'execute_app' })
    );
  });

  it('bumps the delegate nonce floor from latest block height before signing', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 251173172 },
      '/relay/delegate': { txHash: 'tx_abc' },
    });
    const session = makeSession({ supportsAttachedDeposit: true });

    await composeAndSign(
      http,
      session,
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set'
    );

    expect(session.ensureNonceAboveAccessKeyFloor).toHaveBeenCalledWith(
      251173172n
    );
    expect(session.signComposeDelegate).toHaveBeenCalledOnce();
  });

  it('throws when prepare response has no action', async () => {
    const http = makeHttp({
      '/compose/prepare/set': { target_account: 'x.testnet' },
    });
    const session = makeSession({ supportsAttachedDeposit: true });
    await expect(composeAndSign(http, session, 'set', {}, 'x')).rejects.toThrow(
      /did not return a valid action/
    );
  });

  it('passes empty body as {} when body is undefined', async () => {
    const http = makeHttp({
      '/compose/prepare/noop': {
        action: { type: 'noop' },
        target_account: 't.testnet',
      },
      '/relay/latest-block': { block_height: 1 },
      '/relay/delegate': { txHash: 'tx' },
    });
    const session = makeSession();
    await composeAndSign(http, session, 'noop', undefined);
    expect(http.post).toHaveBeenNthCalledWith(1, '/compose/prepare/noop', {});
  });

  it('passes prepared deposit hints into the delegated FunctionCall', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
        deposit_yocto: '1',
      },
      '/relay/latest-block': { block_height: 1 },
      '/relay/delegate': { txHash: 'tx' },
    });
    const session = makeSession({ supportsAttachedDeposit: true });

    await composeAndSign(http, session, 'set-confirmed', {});

    expect(session.signComposeDelegate).toHaveBeenCalledWith({
      action: { type: 'set_confirmed' },
      targetContract: 'core.onsocial.testnet',
      maxBlockHeight: 1001n,
      depositYocto: '1',
    });
  });

  it('rejects confirmation deposits for FunctionCall-key delegate sessions', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
        deposit_yocto: '1',
      },
    });
    const session = makeSession();

    await expect(
      composeAndSign(http, session, 'set-confirmed', {}, 'core.setConfirmed')
    ).rejects.toMatchObject({
      code: 'NEEDS_WALLET_CONFIRMATION',
      reason: 'attached_deposit_required',
    });
    await expect(
      composeAndSign(http, session, 'set-confirmed', {}, 'core.setConfirmed')
    ).rejects.toBeInstanceOf(NeedsWalletConfirmationError);
    expect(http.get).not.toHaveBeenCalled();
    expect(session.signComposeDelegate).not.toHaveBeenCalled();
  });

  it('rejects value deposits through the gateway delegate relayer', async () => {
    const http = makeHttp({
      '/compose/prepare/storage-deposit': {
        action: { type: 'storage_deposit' },
        target_account: 'scarces.onsocial.testnet',
        deposit_yocto: '100000000000000000000000',
      },
    });
    const session = makeSession({ supportsAttachedDeposit: true });

    await expect(
      composeAndSign(
        http,
        session,
        'storage-deposit',
        {},
        'scarces.storage.deposit'
      )
    ).rejects.toMatchObject({
      code: 'NEEDS_WALLET_CONFIRMATION',
      reason: 'value_deposit_required',
    });
    expect(http.get).not.toHaveBeenCalled();
    expect(session.signComposeDelegate).not.toHaveBeenCalled();
  });
});

describe('composeAndSign — delegate mode', () => {
  it('routes through /relay/delegate', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_hash: 'B', block_height: 12345 },
      '/relay/delegate': { txHash: 'tx_delegate' },
    });
    const session = {
      signComposeDelegate: vi.fn(async () => ({
        base64: 'BASE64_DELEGATE_BLOB',
        nonce: 7,
      })),
    } as unknown as Session;

    const result = await composeAndSign(
      http,
      session,
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set'
    );

    expect(result).toEqual({ txHash: 'tx_delegate' });
    expect(session.signComposeDelegate).toHaveBeenCalledWith({
      action: { type: 'set', data: { 'profile/name': 'Alice' } },
      targetContract: 'core.onsocial.testnet',
      maxBlockHeight: 12345n + 1000n,
    });
    expect(http.post).toHaveBeenLastCalledWith('/relay/delegate', {
      signed_delegate: 'BASE64_DELEGATE_BLOB',
    });
  });

  it('end-to-end: real Session produces a decodable SignedDelegateAction', async () => {
    const { generateEd25519Key } = await import('../advanced/bootstrap.js');
    const { Session: RealSession } = await import('../advanced/session.js');

    const hasEd25519 = await (async () => {
      const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } })
        .crypto?.subtle;
      if (!subtle) return false;
      try {
        await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
        return true;
      } catch {
        return false;
      }
    })();
    if (!hasEd25519) return;

    const key = await generateEd25519Key();
    const session = new RealSession({
      network: 'testnet',
      accountId: 'alice.testnet',
      contract: 'core',
      contractId: 'core.onsocial.testnet',
      key: { publicKey: key.publicKey, sign: key.sign },
      canAttachDeposit: true,
    });

    let postedBlob = '';
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_hash: 'B', block_height: 555 },
      '/relay/delegate': { txHash: 'tx_e2e' },
    });
    // Capture the body of the /relay/delegate POST.
    const realPost = http.post as unknown as ReturnType<typeof vi.fn>;
    realPost.mockImplementation(async (path: string, body: unknown) => {
      if (path === '/relay/delegate') {
        postedBlob = (body as { signed_delegate: string }).signed_delegate;
        return { txHash: 'tx_e2e' };
      }
      if (path === '/compose/prepare/set') {
        return {
          action: { type: 'set', data: { 'profile/name': 'Alice' } },
          target_account: 'core.onsocial.testnet',
        };
      }
      throw new Error(`unexpected POST to ${path}`);
    });

    await composeAndSign(
      http,
      session,
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set',
      { depositYocto: '1' }
    );

    expect(postedBlob).not.toBe('');

    // Decode and assert: outer is a single FunctionCall to core.execute with the
    // expected request body.
    const bytes = Uint8Array.from(atob(postedBlob), (c) => c.charCodeAt(0));
    // Reuse the cursor decoder pattern inline (small + isolates this test).
    let off = 0;
    const u32 = () => {
      const v = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(
        0,
        true
      );
      off += 4;
      return v;
    };
    const u64 = () => {
      const v = new DataView(
        bytes.buffer,
        bytes.byteOffset + off,
        8
      ).getBigUint64(0, true);
      off += 8;
      return v;
    };
    const u128 = () => {
      const lo = u64();
      const hi = u64();
      return lo + (hi << 64n);
    };
    const str = () => {
      const n = u32();
      const s = new TextDecoder().decode(bytes.subarray(off, off + n));
      off += n;
      return s;
    };
    const sender = str();
    const receiver = str();
    expect(sender).toBe('alice.testnet');
    expect(receiver).toBe('core.onsocial.testnet');
    const actionCount = u32();
    expect(actionCount).toBe(1);
    const disc = bytes[off++];
    expect(disc).toBe(2); // FunctionCall
    const methodName = str();
    expect(methodName).toBe('execute');
    const argsLen = u32();
    const argsJson = new TextDecoder().decode(
      bytes.subarray(off, off + argsLen)
    );
    off += argsLen;
    expect(JSON.parse(argsJson)).toEqual({
      request: {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
      },
    });
    const gas = u64();
    expect(gas).toBe(100n * 1_000_000_000_000n);
    expect(u128()).toBe(1n);
  });
});

// ---------------------------------------------------------------------------
// Broadcast-target routing — verifies opts.broadcast threads correctly
// through composeAndSign / composeFormAndSign / signAndRelay.
// ---------------------------------------------------------------------------

describe('composeAndSign — broadcast routing', () => {
  it('wallet target: skips SessionRequiredError, hands FunctionCall to signer', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({ txHash: 'tx_wallet' }));

    const result = await composeAndSign(
      http,
      null, // ← no session
      'set',
      { path: 'profile/name', value: 'Alice' },
      'social.set',
      { broadcast: { kind: 'wallet', signer } }
    );

    expect(result.txHash).toBe('tx_wallet');
    expect(result.ok).toBe(true);
    expect(signer).toHaveBeenCalledWith({
      receiverId: 'core.onsocial.testnet',
      actions: [
        {
          type: 'FunctionCall',
          methodName: 'execute',
          args: {
            request: {
              action: { type: 'set', data: { 'profile/name': 'Alice' } },
            },
          },
          gas: '300000000000000',
          deposit: '1',
        },
      ],
    });
    // Wallet path must not call /relay/delegate.
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.post).toHaveBeenCalledWith(
      '/compose/prepare/set',
      expect.anything()
    );
  });

  it('wallet target: respects gas/deposit overrides and methodName', async () => {
    const http = makeHttp({
      '/compose/prepare/set_permission': {
        action: { type: 'set_permission' },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({ txHash: 'tx_admin' }));

    await composeAndSign(
      http,
      null,
      'set_permission',
      {},
      'permissions.set_permission',
      {
        broadcast: {
          kind: 'wallet',
          signer,
          gas: '100000000000000',
          deposit: '1',
        },
        methodName: 'execute_admin',
      }
    );

    const firstCall = (
      signer.mock.calls as unknown as [
        { actions: { methodName: string; gas: string; deposit: string }[] },
      ][]
    )[0]!;
    expect(firstCall[0].actions[0]).toMatchObject({
      methodName: 'execute_admin',
      gas: '100000000000000',
      deposit: '1',
    });
  });

  it('wallet target: uses per-call deposit when target does not override it', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({ txHash: 'tx_wallet' }));

    await composeAndSign(http, null, 'set-confirmed', {}, 'x', {
      broadcast: { kind: 'wallet', signer },
      depositYocto: '100000000000000000000000',
    });

    const firstCall = (
      signer.mock.calls as unknown as [{ actions: { deposit: string }[] }][]
    )[0]!;
    expect(firstCall[0].actions[0]?.deposit).toBe('100000000000000000000000');
  });

  it('wallet target: rejects a signer result with no transaction hash', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({ ok: true }));

    await expect(
      composeAndSign(http, null, 'set-confirmed', {}, 'x', {
        broadcast: { kind: 'wallet', signer },
      })
    ).rejects.toThrow('Transaction did not send.');
  });

  it('wallet target: reads the hash from a chain outcome', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({
      transaction_outcome: { id: 'outcome-hash' },
      status: { SuccessValue: '' },
    }));

    const result = await composeAndSign(http, null, 'set-confirmed', {}, 'x', {
      broadcast: { kind: 'wallet', signer },
    });

    expect(result.txHash).toBe('outcome-hash');
  });

  it('wallet target: surfaces a reverted execution', async () => {
    const http = makeHttp({
      '/compose/prepare/set-confirmed': {
        action: { type: 'set_confirmed' },
        target_account: 'core.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({
      transaction_outcome: { id: 'failed-hash' },
      status: { Failure: { ActionError: {} } },
    }));

    await expect(
      composeAndSign(http, null, 'set-confirmed', {}, 'x', {
        broadcast: { kind: 'wallet', signer },
      })
    ).rejects.toThrow('Transaction reverted on-chain');
  });

  it('wallet target: per-call depositYocto wins over target.deposit default', async () => {
    const http = makeHttp({
      '/compose/prepare/purchase-lazy-list': {
        action: { type: 'purchase_lazy_listing', listing_id: 'll:1' },
        target_account: 'scarces.onsocial.testnet',
      },
    });
    const signer = vi.fn(async () => ({ txHash: 'tx_buy' }));

    await composeAndSign(http, null, 'purchase-lazy-list', {}, 'x', {
      broadcast: { kind: 'wallet', signer, deposit: '0' },
      depositYocto: '500000000000000000000000',
    });

    const firstCall = (
      signer.mock.calls as unknown as [{ actions: { deposit: string }[] }][]
    )[0]!;
    expect(firstCall[0].actions[0]?.deposit).toBe('500000000000000000000000');
  });

  it('relayer target: posts signed_delegate to external URL with X-Api-Key', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set', data: { 'profile/name': 'Alice' } },
        target_account: 'core.onsocial.testnet',
      },
      '/relay/latest-block': { block_height: 12345 },
    });
    const session = makeSession();

    // Mock global fetch (used by the relayer transport).
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ txHash: 'tx_external' }),
    }));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const result = await composeAndSign(
        http,
        session,
        'set',
        { path: 'profile/name', value: 'Alice' },
        'social.set',
        {
          broadcast: {
            kind: 'relayer',
            url: 'https://relay.example.com/execute_delegate',
            apiKey: 'secret-key',
            headers: { 'X-Custom': 'v1' },
          },
        }
      );

      expect(result).toEqual({ txHash: 'tx_external' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]! as unknown as [
        string,
        Record<string, unknown>,
      ];
      expect(url).toBe('https://relay.example.com/execute_delegate');
      expect(init.method).toBe('POST');
      expect(init.headers).toMatchObject({
        'Content-Type': 'application/json',
        'X-Api-Key': 'secret-key',
        'X-Custom': 'v1',
      });
      expect(JSON.parse(init.body as string)).toEqual({
        signed_delegate: 'BASE64_DELEGATE_BLOB',
      });
      // Did NOT hit the gateway /relay/delegate endpoint.
      const postCalls = (http.post as ReturnType<typeof vi.fn>).mock.calls;
      expect(postCalls.some(([p]) => p === '/relay/delegate')).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('relayer target: appends ?wait=true when wait opt is set', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set' },
        target_account: 't.testnet',
      },
      '/relay/latest-block': { block_height: 1 },
    });
    const session = makeSession();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ txHash: 'tx' }),
    }));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      await composeAndSign(http, session, 'set', {}, 'x', {
        broadcast: { kind: 'relayer', url: 'https://r.example.com/foo' },
        wait: true,
      });
      expect((fetchMock.mock.calls as unknown as [string][])[0]![0]).toBe(
        'https://r.example.com/foo?wait=true'
      );

      // Existing query string preserved.
      await composeAndSign(http, session, 'set', {}, 'x', {
        broadcast: { kind: 'relayer', url: 'https://r.example.com/foo?v=2' },
        wait: true,
      });
      expect((fetchMock.mock.calls as unknown as [string][])[1]![0]).toBe(
        'https://r.example.com/foo?v=2&wait=true'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('gateway target: wait=true uses /relay/delegate?wait=true', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set' },
        target_account: 't.testnet',
      },
      '/relay/latest-block': { block_height: 1 },
      '/relay/delegate?wait=true': { txHash: 'tx_wait' },
    });
    const session = makeSession();

    const result = await composeAndSign(http, session, 'set', {}, 'x', {
      wait: true,
    });
    expect(result).toEqual({ txHash: 'tx_wait' });
  });

  it('relayer target: surfaces upstream error', async () => {
    const http = makeHttp({
      '/compose/prepare/set': {
        action: { type: 'set' },
        target_account: 't.testnet',
      },
      '/relay/latest-block': { block_height: 1 },
    });
    const session = makeSession();
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 502,
      json: async () => ({ error: 'upstream down' }),
    }));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      await expect(
        composeAndSign(http, session, 'set', {}, 'x', {
          broadcast: {
            kind: 'relayer',
            url: 'https://r.example.com/x',
          },
        })
      ).rejects.toThrow(/External relayer .* returned 502/);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('composeFormAndSign — broadcast routing', () => {
  function makeHttpWithForm(
    responses: Record<string, unknown>,
    formResponse: unknown
  ): HttpClient {
    return {
      get: vi.fn(async (path: string) => {
        if (!(path in responses)) throw new Error(`unexpected GET to ${path}`);
        return responses[path];
      }),
      post: vi.fn(async (path: string) => {
        if (!(path in responses)) throw new Error(`unexpected POST to ${path}`);
        return responses[path];
      }),
      requestForm: vi.fn(async () => formResponse),
    } as unknown as HttpClient;
  }

  it('default: relays via gateway /relay/delegate and returns media', async () => {
    const http = makeHttpWithForm(
      {
        '/relay/latest-block': { block_height: 99 },
        '/relay/delegate': { txHash: 'tx_form' },
      },
      {
        action: { type: 'mint', data: { title: 'X' } },
        target_account: 'scarces.testnet',
        media: { cid: 'cid1', url: 'u', size: 10, hash: 'h' },
      }
    );
    const session = makeSession();

    const { composeFormAndSign } = await import('./session-bridge.js');
    const result = await composeFormAndSign(
      http,
      session,
      'mint',
      new FormData(),
      'scarces.tokens.mint'
    );

    expect(result.relay).toEqual({ txHash: 'tx_form' });
    expect(result.media).toEqual({
      cid: 'cid1',
      url: 'u',
      size: 10,
      hash: 'h',
    });
  });

  it('wallet target: skips SessionRequiredError and routes to signer', async () => {
    const http = makeHttpWithForm(
      {},
      {
        action: { type: 'mint', data: { title: 'X' } },
        target_account: 'scarces.testnet',
        media: { cid: 'cid1', url: 'u', size: 1, hash: 'h' },
      }
    );
    const signer = vi.fn(async () => ({ txHash: 'tx_wallet_form' }));

    const { composeFormAndSign } = await import('./session-bridge.js');
    const result = await composeFormAndSign(
      http,
      null,
      'mint',
      new FormData(),
      'scarces.tokens.mint',
      { broadcast: { kind: 'wallet', signer } }
    );

    expect((result.relay as { txHash: string }).txHash).toBe('tx_wallet_form');
    expect(signer).toHaveBeenCalledTimes(1);
    expect(result.media?.cid).toBe('cid1');
  });

  it('throws SessionRequiredError when broadcast is gateway and no session', async () => {
    const http = makeHttpWithForm(
      {},
      {
        action: { type: 'mint' },
        target_account: 't.testnet',
      }
    );
    const { composeFormAndSign } = await import('./session-bridge.js');
    await expect(
      composeFormAndSign(http, null, 'mint', new FormData(), 'scarces.mint')
    ).rejects.toBeInstanceOf(SessionRequiredError);
  });
});
