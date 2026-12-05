import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sendStorageDepositTransaction,
  sendStorageShareBatchTransaction,
  sendStorageShareTransaction,
  sendStorageSharedPoolDepositTransaction,
  sendStorageWithdrawTransaction,
} from '@/lib/portal-storage-transactions';

const AMOUNT = '5000000000000000000000';

const signAndSendTransaction = vi.fn(
  async (_tx: {
    actions: Array<{ params: { methodName: string; deposit: string } }>;
  }) => [] as unknown[]
);

function signingWallet() {
  return async () => ({
    wallet: { signAndSendTransaction } as never,
    accountId: 'alice.testnet',
  });
}

function executeAdminDeposits(): string[] {
  return signAndSendTransaction.mock.calls.flatMap(([tx]) =>
    tx.actions
      .filter((action) => action.params.methodName === 'execute_admin')
      .map((action) => action.params.deposit)
  );
}

describe('portal storage execute_admin deposits', () => {
  beforeEach(() => {
    signAndSendTransaction.mockClear();
  });

  it('attaches 1 yocto on every execute_admin action that carried 0', async () => {
    const wallet = signingWallet();
    await sendStorageWithdrawTransaction(wallet);
    await sendStorageShareTransaction(wallet, 'bob.testnet', 100);
    await sendStorageShareBatchTransaction(wallet, [
      { targetAccountId: 'bob.testnet', maxBytes: 1 },
      { targetAccountId: 'carol.testnet', maxBytes: 2 },
      { targetAccountId: 'dave.testnet', maxBytes: 3 },
    ]);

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

    expect(executeAdminDeposits()).toEqual([AMOUNT, AMOUNT]);
  });
});
