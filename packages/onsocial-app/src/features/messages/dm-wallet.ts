import type { NearWalletBase } from '@hot-labs/near-connect';
import {
  DmRegistrationError,
  type DmAcctSignature,
  type DmAcctSignerInput,
  type WalletDelegateSigner,
} from '@onsocial/sdk';
import { noteSignedAccountPublicKey } from '@/lib/account-key-posture';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { appWalletBroadcastSigner } from '@/lib/create-app-onsocial-client';

/** NEP-413 account signature for device registration. */
export function dmAcctSigner(wallet: NearWalletBase, accountId: string) {
  return async (input: DmAcctSignerInput): Promise<DmAcctSignature> => {
    if (typeof wallet.signMessage !== 'function') {
      throw new DmRegistrationError('Wallet does not support message signing.');
    }
    const signed = await wallet.signMessage({
      network: ACTIVE_NEAR_NETWORK,
      signerId: accountId,
      message: input.message,
      recipient: input.recipient,
      nonce: input.nonce,
    });
    noteSignedAccountPublicKey(accountId, signed.publicKey);
    return {
      signature: signed.signature,
      publicKey: signed.publicKey,
    };
  };
}

export function dmWalletSigner(wallet: NearWalletBase, accountId: string) {
  return appWalletBroadcastSigner(accountId, wallet);
}

/** True when this wallet can sign a FullAccess NEP-366 delegate. */
export function walletCanSignDelegate(wallet: NearWalletBase): boolean {
  if (typeof wallet.signDelegateActions !== 'function') return false;
  return wallet.manifest?.features?.signDelegateActions !== false;
}

/**
 * FullAccess NEP-366 signer for a sponsored Messages write.
 * Undefined when the wallet cannot sign a delegate.
 */
export function dmWalletDelegateSigner(
  wallet: NearWalletBase,
  accountId: string
): WalletDelegateSigner | undefined {
  if (!walletCanSignDelegate(wallet)) return undefined;
  return async ({ receiverId, actions }) => {
    const signed = await wallet.signDelegateActions({
      network: ACTIVE_NEAR_NETWORK,
      signerId: accountId,
      delegateActions: [
        {
          receiverId,
          actions: actions.map((action) => ({
            type: 'FunctionCall',
            params: {
              methodName: action.methodName,
              args: action.args,
              gas: String(action.gas ?? '100000000000000'),
              deposit: String(action.deposit ?? '0'),
            },
          })),
        },
      ],
    });
    const signedDelegate = signed.signedDelegateActions[0];
    if (typeof signedDelegate !== 'string' || !signedDelegate.trim()) {
      throw new DmRegistrationError(
        'Wallet did not return a signed Messages delegate.'
      );
    }
    return { signedDelegate };
  };
}
