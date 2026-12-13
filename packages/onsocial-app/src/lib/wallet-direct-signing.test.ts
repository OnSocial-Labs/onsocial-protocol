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
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import {
  bootstrapAppSocialSession,
  clearStoredPendingSessionKey,
  getAppSocialSessionStore,
  revokeAppSocialSession,
} from '@/lib/app-social-session';
import {
  clearExplicitMlDsaWalletSupport,
  noteExplicitMlDsaWalletSupport,
} from '@/lib/account-key-posture';
import { viewFunctionCallAccessKey } from '@/lib/near-access-key';
import {
  generateEd25519Key,
  persistSessionFromKey,
  resolveContractId,
  sessionId,
} from '@onsocial/sdk/advanced';
import {
  accountMlDsaKeyRejected,
  accountPrefersWalletDirectSigning,
  isEd25519FunctionCallKeyRejected,
  isMlDsaKeyRejected,
} from '@/lib/wallet-direct-signing';

describe('ed25519 function-call key rejection', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearExplicitMlDsaWalletSupport();
    vi.mocked(viewFunctionCallAccessKey).mockReset();
    vi.mocked(viewFunctionCallAccessKey).mockResolvedValue(null);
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

describe('ml-dsa session key rejection', () => {
  const accountId = 'alice.testnet';

  beforeEach(() => {
    window.localStorage.clear();
    clearExplicitMlDsaWalletSupport();
    noteExplicitMlDsaWalletSupport(accountId);
    vi.mocked(viewFunctionCallAccessKey).mockReset();
    vi.mocked(viewFunctionCallAccessKey).mockResolvedValue(null);
  });

  it('classifies wallet refusals and leaves a user cancel as cancel', () => {
    expect(isMlDsaKeyRejected(new Error('Unknown key type ml-dsa-65'))).toBe(
      true
    );
    expect(
      isMlDsaKeyRejected(new Error('unsupported key type: ml-dsa-65'))
    ).toBe(true);
    expect(isMlDsaKeyRejected(new Error('User rejected the request'))).toBe(
      false
    );
  });

  it('retries once with a cached ed25519 key and does not remember direct signing', async () => {
    const connectWithOptions = vi.fn(
      async (options: { addFunctionCallKey?: { publicKey?: string } }) => {
        const publicKey = options.addFunctionCallKey?.publicKey ?? '';
        if (publicKey.startsWith('ml-dsa-65:')) {
          throw new Error('Unknown key type ml-dsa-65');
        }
        expect(publicKey.startsWith('ed25519:')).toBe(true);
        throw new Error('ed25519 prompt reached');
      }
    );

    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).rejects.toThrow(/ed25519 prompt reached/);
    expect(connectWithOptions).toHaveBeenCalledTimes(2);
    expect(accountPrefersWalletDirectSigning(accountId)).toBe(false);
    expect(accountMlDsaKeyRejected(accountId)).toBe(true);

    clearStoredPendingSessionKey(accountId);
    connectWithOptions.mockClear();
    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).rejects.toThrow(/ed25519 prompt reached/);
    expect(connectWithOptions).toHaveBeenCalledTimes(1);
    const retryKey =
      connectWithOptions.mock.calls[0]?.[0]?.addFunctionCallKey?.publicKey;
    expect(retryKey?.startsWith('ed25519:')).toBe(true);
    expect(accountPrefersWalletDirectSigning(accountId)).toBe(false);
  });

  it('keeps a user cancel as a cancel', async () => {
    const connectWithOptions = vi.fn(async () => {
      throw new Error('User rejected the request');
    });
    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).rejects.toThrow(/User rejected/);
    expect(connectWithOptions).toHaveBeenCalledTimes(1);
    expect(accountMlDsaKeyRejected(accountId)).toBe(false);
    expect(accountPrefersWalletDirectSigning(accountId)).toBe(false);
  });

  it('leaves an active ed25519 session in place', async () => {
    const core = resolveContractId(ACTIVE_NEAR_NETWORK, 'core');
    const ed = await generateEd25519Key();
    await persistSessionFromKey({
      accountId,
      network: ACTIVE_NEAR_NETWORK,
      contract: 'core',
      path: `${accountId}/`,
      ttlMs: 60_000,
      now: Date.now(),
      functionCallKey: {
        methodNames: ['execute_session'],
        allowanceYocto: '1000',
      },
      storageDepositYocto: '0',
      firstParty: true,
      sessionKey: ed,
      store: getAppSocialSessionStore(),
    });
    vi.mocked(viewFunctionCallAccessKey).mockImplementation(
      async (_account, publicKey) => {
        if (publicKey !== ed.publicKey) return null;
        return {
          receiverId: core,
          methodNames: ['execute_session'],
          allowanceYocto: '1000',
        };
      }
    );
    const connectWithOptions = vi.fn(async () => undefined);
    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).resolves.toBe(true);
    expect(connectWithOptions).not.toHaveBeenCalled();
    const stored = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(stored?.publicKey).toBe(ed.publicKey);
  });

  it('keeps the full ml-dsa public key and surfaces a revoke failure', async () => {
    const core = resolveContractId(ACTIVE_NEAR_NETWORK, 'core');
    let approved: string | null = null;
    vi.mocked(viewFunctionCallAccessKey).mockImplementation(
      async (_account, publicKey) => {
        if (!approved || publicKey !== approved) return null;
        return {
          receiverId: core,
          methodNames: ['execute_session'],
          allowanceYocto: '1000',
        };
      }
    );
    const connectWithOptions = vi.fn(
      async (options: { addFunctionCallKey?: { publicKey?: string } }) => {
        approved = options.addFunctionCallKey?.publicKey ?? null;
      }
    );
    await expect(
      bootstrapAppSocialSession(accountId, connectWithOptions)
    ).resolves.toBe(true);
    const stored = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(stored?.publicKey.startsWith('ml-dsa-65:')).toBe(true);
    expect(stored?.publicKey.length).toBeGreaterThan(2500);
    expect(stored?.secretSeedB64u).toHaveLength(43);

    const wallet = {
      signAndSendTransactions: vi.fn(async (): Promise<unknown> => {
        throw new Error('DeleteKey rejected');
      }),
    };
    await expect(
      revokeAppSocialSession({
        accountId,
        wallet: wallet as never,
      })
    ).rejects.toThrow(/DeleteKey rejected/);
    const after = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(after?.publicKey).toBe(stored?.publicKey);

    wallet.signAndSendTransactions.mockResolvedValue({
      status: { Failure: { ActionError: 'bad key' } },
    });
    await expect(
      revokeAppSocialSession({
        accountId,
        wallet: wallet as never,
      })
    ).rejects.toThrow(/failed/);
  });
});
