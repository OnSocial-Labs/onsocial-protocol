import { describe, expect, it, vi } from 'vitest';
import type { NearWalletBase } from '@hot-labs/near-connect';
import { dmWalletDelegateSigner, walletCanSignDelegate } from './dm-wallet';

function wallet(partial: Partial<NearWalletBase>): NearWalletBase {
  return partial as NearWalletBase;
}

describe('walletCanSignDelegate', () => {
  it('is false when the wallet has no signDelegateActions method', () => {
    expect(walletCanSignDelegate(wallet({}))).toBe(false);
  });

  it('is false when the wallet manifest says it cannot sign a delegate', () => {
    expect(
      walletCanSignDelegate(
        wallet({
          signDelegateActions: vi.fn(),
          manifest: {
            features: { signDelegateActions: false },
          } as NearWalletBase['manifest'],
        })
      )
    ).toBe(false);
  });

  it('is true when the wallet can sign a delegate', () => {
    expect(
      walletCanSignDelegate(
        wallet({
          signDelegateActions: vi.fn(),
          manifest: {
            features: { signDelegateActions: true },
          } as NearWalletBase['manifest'],
        })
      )
    ).toBe(true);
  });
});

describe('dmWalletDelegateSigner', () => {
  it('returns undefined when the wallet cannot sign a delegate', () => {
    expect(dmWalletDelegateSigner(wallet({}), 'alice.testnet')).toBeUndefined();
  });

  it('asks the wallet to sign a FullAccess execute delegate', async () => {
    const signDelegateActions = vi.fn(async (_params: unknown) => ({
      signedDelegateActions: ['c2lnbmVk'],
    }));
    const signer = dmWalletDelegateSigner(
      wallet({
        signDelegateActions,
        manifest: {
          features: { signDelegateActions: true },
        } as NearWalletBase['manifest'],
      }),
      'alice.testnet'
    );
    expect(signer).toBeDefined();
    await expect(
      signer!({
        receiverId: 'core.onsocial.testnet',
        actions: [
          {
            type: 'FunctionCall',
            methodName: 'execute',
            args: { request: { action: { type: 'set', data: {} } } },
            gas: '100000000000000',
            deposit: '1',
          },
        ],
      })
    ).resolves.toEqual({ signedDelegate: 'c2lnbmVk' });
    expect(signDelegateActions).toHaveBeenCalledOnce();
    const call = signDelegateActions.mock.calls[0]?.[0] as {
      signerId: string;
      delegateActions: Array<{
        receiverId: string;
        actions: Array<{ params: { methodName: string; deposit: string } }>;
      }>;
    };
    expect(call.signerId).toBe('alice.testnet');
    expect(call.delegateActions[0]?.receiverId).toBe('core.onsocial.testnet');
    expect(call.delegateActions[0]?.actions[0]?.params.methodName).toBe(
      'execute'
    );
    expect(call.delegateActions[0]?.actions[0]?.params.deposit).toBe('1');
  });
});
