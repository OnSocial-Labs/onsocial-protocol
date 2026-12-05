import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sendGroupPoolDepositTransaction,
  sendGroupSponsorDefaultTransaction,
  sendGroupSponsorQuotaBatchTransaction,
  sendGroupSponsorQuotaDisableTransaction,
  sendStorageDepositTransaction,
  sendStorageShareBatchTransaction,
  sendStorageSharedPoolDepositTransaction,
  sendStorageWithdrawTransaction,
} from '@/lib/app-storage-transactions';

const AMOUNT = '5000000000000000000000';

const signAndSendTransaction = vi.fn(async () => []);

function signingWallet() {
  return async () => ({
    wallet: { signAndSendTransaction } as never,
    accountId: 'alice.testnet',
  });
}

function executeAdminDeposits(): string[] {
  return signAndSendTransaction.mock.calls.flatMap(([tx]) => {
    const actions = (
      tx as {
        actions: Array<{ params: { methodName: string; deposit: string } }>;
      }
    ).actions;
    return actions
      .filter((action) => action.params.methodName === 'execute_admin')
      .map((action) => action.params.deposit);
  });
}

describe('app storage execute_admin deposits', () => {
  beforeEach(() => {
    signAndSendTransaction.mockClear();
  });

  it('attaches 1 yocto on every execute_admin action that carried 0', async () => {
    const wallet = signingWallet();
    await sendStorageWithdrawTransaction(wallet);
    await sendStorageShareBatchTransaction(wallet, [
      { targetAccountId: 'bob.testnet', maxBytes: 1 },
      { targetAccountId: 'carol.testnet', maxBytes: 2 },
      { targetAccountId: 'dave.testnet', maxBytes: 3 },
    ]);
    await sendGroupSponsorQuotaBatchTransaction(wallet, 'guild', [
      { targetAccountId: 'bob.testnet', maxBytes: 1 },
    ]);
    await sendGroupSponsorQuotaDisableTransaction(
      wallet,
      'guild',
      'bob.testnet'
    );
    await sendGroupSponsorDefaultTransaction(wallet, 'guild', {
      enabled: true,
      allowanceMaxBytes: 10,
    });

    const deposits = executeAdminDeposits();
    expect(deposits.length).toBeGreaterThan(0);
    expect(deposits.every((deposit) => deposit === '1')).toBe(true);
  });

  it('keeps a non-zero storage amount on the value actions', async () => {
    const wallet = signingWallet();
    await sendStorageDepositTransaction(wallet, AMOUNT);
    await sendStorageSharedPoolDepositTransaction(
      wallet,
      'pool.testnet',
      AMOUNT
    );
    await sendGroupPoolDepositTransaction(wallet, 'guild', AMOUNT);

    expect(executeAdminDeposits()).toEqual([AMOUNT, AMOUNT, AMOUNT]);
  });
});
