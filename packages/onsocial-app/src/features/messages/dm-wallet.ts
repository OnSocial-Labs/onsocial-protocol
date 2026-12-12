import type { NearWalletBase } from '@hot-labs/near-connect';
import {
  DmRegistrationError,
  type DmAcctSignature,
  type DmAcctSignerInput,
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
