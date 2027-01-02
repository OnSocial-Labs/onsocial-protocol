import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  StorageAccountModule,
  type TransactionSigner,
} from './storage-account.js';
import { NEAR } from '../near-amount.js';
import { SignerRequiredError } from '../errors.js';
import { __resetLatestBlockCache } from '../internal/session-bridge.js';
import { NeedsWalletConfirmationError } from '../advanced/session.js';

beforeEach(() => {
  __resetLatestBlockCache();
});

function makeMod(overrides: {
  post?: ReturnType<typeof vi.fn>;
  get?: ReturnType<typeof vi.fn>;
  actorId?: string | null;
  signer?: TransactionSigner;
  /** When provided, the spy receives every signComposeDelegate(...) call. */
  signed?: Array<{
    action: Record<string, unknown>;
    targetContract: string;
  }>;
  /** Pass null to simulate no attached session (forces SessionRequiredError). */
  noSession?: boolean;
  walletSigner?: ReturnType<typeof vi.fn>;
}) {
  const get =
    overrides.get ??
    vi.fn(async (path: string) => {
      if (path === '/relay/latest-block') return { block_height: 100 };
      return null;
    });
  const post =
    overrides.post ??
    vi.fn(async (path: string) => {
      if (path === '/relay/delegate?wait=true') return { txHash: 'tx_signed' };
      return { txHash: 'tx' };
    });
  const http = {
    post,
    get,
    network: 'mainnet',
    actorId: overrides.actorId ?? null,
  };

  const session = overrides.noSession
    ? null
    : ({
        signComposeDelegate: vi.fn(
          async (args: {
            action: Record<string, unknown>;
            targetContract: string;
          }) => {
            overrides.signed?.push({
              action: args.action,
              targetContract: args.targetContract,
            });
            return { base64: 'BASE64_DELEGATE_BLOB', nonce: 1 };
          }
        ),
      } as never);

  return new StorageAccountModule(
    http as never,
    () => session,
    overrides.signer,
    overrides.walletSigner
      ? () => ({ kind: 'wallet', signer: overrides.walletSigner }) as never
      : undefined
  );
}

describe('StorageAccountModule reads', () => {
  it('balance(accountId) hits /data/storage-balance with the right query', async () => {
    const get = vi.fn().mockResolvedValue({ balance: '0' });
    const mod = makeMod({ get });
    await mod.balance('alice.near');
    expect(get).toHaveBeenCalledWith(
      '/data/storage-balance?accountId=alice.near'
    );
  });

  it('balance() falls back to actorId from http client', async () => {
    const get = vi.fn().mockResolvedValue({ balance: '0' });
    const mod = makeMod({ get, actorId: 'me.near' });
    await mod.balance();
    expect(get).toHaveBeenCalledWith('/data/storage-balance?accountId=me.near');
  });

  it('balance() throws when no actor configured and no accountId given', async () => {
    const mod = makeMod({});
    await expect(mod.balance()).rejects.toThrow(/no actor configured/);
  });

  it('groupPool, sharedPool, platformPool, platformAllowance call expected paths', async () => {
    const get = vi.fn().mockResolvedValue({});
    const mod = makeMod({ get });
    await mod.groupPool('cool-cats');
    await mod.sharedPool('alice.near');
    await mod.platformPool();
    await mod.platformAllowance('alice.near');
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/data/group-pool?groupId=cool-cats',
      '/data/shared-pool?poolId=alice.near',
      '/data/platform-pool',
      '/data/platform-allowance?accountId=alice.near',
    ]);
  });

  it('groupSponsorQuota and groupSponsorDefault call expected paths', async () => {
    const get = vi.fn().mockResolvedValue(null);
    const mod = makeMod({ get });
    await mod.groupSponsorQuota('cool-cats', 'bob.near');
    await mod.groupSponsorDefault('cool-cats');
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/data/group-sponsor-quota?groupId=cool-cats&targetId=bob.near',
      '/data/group-sponsor-default?groupId=cool-cats',
    ]);
  });

  it('sponsorshipReceived returns shared_storage from balance', async () => {
    const get = vi.fn().mockResolvedValue({
      balance: '0',
      shared_storage: { max_bytes: 4096, used_bytes: 100, pool_id: 'sp.near' },
    });
    const mod = makeMod({ get });
    const got = await mod.sponsorshipReceived('alice.near');
    expect(got).toEqual({
      max_bytes: 4096,
      used_bytes: 100,
      pool_id: 'sp.near',
    });
  });
});

describe('StorageAccountModule wallet admin writes', () => {
  const CORE = 'core.onsocial.near';

  it('throws NeedsWalletConfirmationError without wallet broadcast', async () => {
    const mod = makeMod({});
    await expect(mod.withdraw()).rejects.toBeInstanceOf(
      NeedsWalletConfirmationError
    );
    await expect(mod.tip('bob.near', NEAR('0.001'))).rejects.toBeInstanceOf(
      NeedsWalletConfirmationError
    );
  });

  it('withdraw() routes an execute_admin wallet transaction with empty value object', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.withdraw();
    expect(walletSigner).toHaveBeenCalledWith({
      receiverId: CORE,
      actions: [
        {
          type: 'FunctionCall',
          methodName: 'execute_admin',
          args: {
            request: {
              action: { type: 'set', data: { 'storage/withdraw': {} } },
            },
          },
          gas: '300000000000000',
          deposit: '1',
        },
      ],
    });
  });

  it('withdraw(amount) attaches yocto string', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.withdraw(NEAR('0.5'));
    const call = walletSigner.mock.calls[0][0];
    expect(call.actions[0].args.request.action).toEqual({
      type: 'set',
      data: {
        'storage/withdraw': { amount: '500000000000000000000000' },
      },
    });
  });

  it('tip emits storage/tip with target_id and amount', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.tip('bob.near', NEAR('0.001'));
    expect(
      walletSigner.mock.calls[0][0].actions[0].args.request.action
    ).toEqual({
      type: 'set',
      data: {
        'storage/tip': {
          target_id: 'bob.near',
          amount: '1000000000000000000000',
        },
      },
    });
  });

  it('sponsor / unsponsor map to share_storage / return_shared_storage', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.sponsor('bob.near', { maxBytes: 4096 });
    await mod.unsponsor();
    expect(
      walletSigner.mock.calls[0][0].actions[0].args.request.action
    ).toEqual({
      type: 'set',
      data: {
        'storage/share_storage': { target_id: 'bob.near', max_bytes: 4096 },
      },
    });
    expect(
      walletSigner.mock.calls[1][0].actions[0].args.request.action
    ).toEqual({
      type: 'set',
      data: { 'storage/return_shared_storage': {} },
    });
  });

  it('setSponsorQuota and setSponsorDefault snake_case the args', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.setSponsorQuota('cool-cats', 'bob.near', {
      enabled: true,
      dailyRefillBytes: 100,
      allowanceMaxBytes: 1000,
    });
    expect(
      walletSigner.mock.calls[0][0].actions[0].args.request.action
    ).toEqual({
      type: 'set',
      data: {
        'storage/group_sponsor_quota_set': {
          group_id: 'cool-cats',
          target_id: 'bob.near',
          enabled: true,
          daily_refill_bytes: 100,
          allowance_max_bytes: 1000,
        },
      },
    });

    await mod.setSponsorDefault('cool-cats', {
      enabled: false,
      dailyRefillBytes: 0,
      allowanceMaxBytes: 0,
    });
    expect(
      walletSigner.mock.calls[1][0].actions[0].args.request.action
    ).toEqual({
      type: 'set',
      data: {
        'storage/group_sponsor_default_set': {
          group_id: 'cool-cats',
          enabled: false,
          daily_refill_bytes: 0,
          allowance_max_bytes: 0,
        },
      },
    });
  });

  it('fires onSubmitted/onConfirmed observers', async () => {
    const onSubmitted = vi.fn();
    const onConfirmed = vi.fn();
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.withdraw(undefined, { onSubmitted, onConfirmed });
    expect(onSubmitted).toHaveBeenCalledWith({
      txHash: 'tx-w',
      ok: true,
      raw: { txHash: 'tx-w' },
    });
    expect(onConfirmed).toHaveBeenCalledWith({
      txHash: 'tx-w',
      ok: true,
      raw: { txHash: 'tx-w' },
    });
  });
});

describe('StorageAccountModule deposit-funded writes', () => {
  it('deposit without signer throws SignerRequiredError with payload', async () => {
    const mod = makeMod({});
    await expect(mod.deposit(NEAR('0.1'))).rejects.toMatchObject({
      name: 'SignerRequiredError',
      code: 'SIGNER_REQUIRED',
      payload: {
        receiverId: 'core.onsocial.near',
        methodName: 'execute_admin',
        deposit: '100000000000000000000000',
        gas: '300000000000000',
        args: {
          request: {
            action: {
              type: 'set',
              data: {
                'storage/deposit': { amount: '100000000000000000000000' },
              },
            },
          },
        },
      },
    });
  });

  it('deposit with per-call signer signs and broadcasts', async () => {
    const signer: TransactionSigner = {
      signAndSendTransaction: vi.fn().mockResolvedValue({ txHash: 'tx-d' }),
    };
    const mod = makeMod({});
    const r = await mod.deposit(NEAR('0.1'), { signer });
    expect(r.txHash).toBe('tx-d');
    expect(signer.signAndSendTransaction).toHaveBeenCalledWith({
      receiverId: 'core.onsocial.near',
      methodName: 'execute_admin',
      args: {
        request: {
          action: {
            type: 'set',
            data: {
              'storage/deposit': { amount: '100000000000000000000000' },
            },
          },
        },
      },
      deposit: '100000000000000000000000',
      gas: '300000000000000',
    });
  });

  it('default signer on the module is used when opts.signer omitted', async () => {
    const signer: TransactionSigner = {
      signAndSendTransaction: vi.fn().mockResolvedValue({ txHash: 'tx-d' }),
    };
    const mod = makeMod({ signer });
    await mod.fundGroupPool('cool-cats', NEAR('1'));
    expect(signer.signAndSendTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        methodName: 'execute_admin',
        deposit: '1000000000000000000000000',
        args: {
          request: {
            action: {
              type: 'set',
              data: {
                'storage/group_pool_deposit': {
                  group_id: 'cool-cats',
                  amount: '1000000000000000000000000',
                },
              },
            },
          },
        },
      })
    );
  });

  it('decline and withdraw use execute_admin, deposit 1, and numeric-free ids', async () => {
    const walletSigner = vi.fn().mockResolvedValue({ txHash: 'tx-w' });
    const mod = makeMod({ walletSigner, noSession: true });
    await mod.declineSharedStorage('pool.near');
    await mod.withdrawOffer('bob.near');
    await mod.acceptSharedStorage('pool.near');
    const decline = walletSigner.mock.calls[0][0].actions[0];
    const withdraw = walletSigner.mock.calls[1][0].actions[0];
    const accept = walletSigner.mock.calls[2][0].actions[0];
    expect(decline.methodName).toBe('execute_admin');
    expect(decline.deposit).toBe('1');
    expect(decline.args.request.action.data).toEqual({
      'storage/decline_shared_storage': { pool_id: 'pool.near' },
    });
    expect(withdraw.args.request.action.data).toEqual({
      'storage/withdraw_shared_storage_offer': { target_id: 'bob.near' },
    });
    expect(accept.args.request.action.data).toEqual({
      'storage/accept_shared_storage': { pool_id: 'pool.near' },
    });
  });

  it('SignerRequiredError extends Error and exposes code', async () => {
    const mod = makeMod({});
    try {
      await mod.fundPlatform(NEAR('0.5'));
    } catch (e) {
      expect(e).toBeInstanceOf(SignerRequiredError);
      expect((e as SignerRequiredError).code).toBe('SIGNER_REQUIRED');
      expect((e as Error).message).toMatch(/storage\/platform_pool_deposit/);
    }
  });
});
