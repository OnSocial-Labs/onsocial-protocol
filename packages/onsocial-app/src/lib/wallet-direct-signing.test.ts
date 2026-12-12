/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/near-access-key', () => ({
  viewFunctionCallAccessKey: vi.fn(async () => null),
}));

vi.mock('@/lib/welcome-near', () => ({
  accountNeedsAppSessionSponsor: vi.fn(async () => false),
  fundAppSessionIfNeeded: vi.fn(async () => undefined),
  resolveAppSessionKeyAllowanceYocto: vi.fn(async () => '1000'),
}));

import { appWalletBroadcastSigner } from '@/lib/create-app-onsocial-client';
import { bootstrapAppSocialSession } from '@/lib/app-social-session';
import {
  accountPrefersWalletDirectSigning,
  isEd25519FunctionCallKeyRejected,
} from '@/lib/wallet-direct-signing';

describe('ed25519 function-call key rejection', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('does not treat a user dismiss as a key rejection', () => {
    expect(
      isEd25519FunctionCallKeyRejected(new Error('User rejected the request'))
    ).toBe(false);
    expect(
      isEd25519FunctionCallKeyRejected(
        new Error('addFunctionCallKey is not supported')
      )
    ).toBe(true);
  });

  it('falls back to a direct wallet-signed transaction', async () => {
    const accountId = 'alice.testnet';
    const connectWithOptions = vi.fn(async () => {
      throw new Error('Wallet rejected the access key');
    });

    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).resolves.toBe(false);
    expect(connectWithOptions).toHaveBeenCalledTimes(1);
    expect(accountPrefersWalletDirectSigning(accountId)).toBe(true);

    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).resolves.toBe(false);
    expect(connectWithOptions).toHaveBeenCalledTimes(1);

    const signAndSendTransaction = vi.fn(async () => ({
      transaction: { hash: 'wallet-direct-tx' },
    }));
    const signer = appWalletBroadcastSigner(accountId, {
      signAndSendTransaction,
    } as never);
    await expect(
      signer({
        receiverId: 'core.onsocial.testnet',
        actions: [
          {
            type: 'FunctionCall',
            methodName: 'set',
            args: {},
            gas: '100',
            deposit: '0',
          },
        ],
      })
    ).resolves.toMatchObject({ txHash: 'wallet-direct-tx' });
    expect(signAndSendTransaction).toHaveBeenCalledTimes(1);
  });
});
