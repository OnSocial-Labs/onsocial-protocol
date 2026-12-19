'use client';

import { useSyncExternalStore } from 'react';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { WALLET_ACCOUNT_EVENT } from '@/lib/wallet-account-hint';

export type WalletStorageHint = {
  accountId: string | null;
  /** False during SSR. True once this browser has read localStorage. */
  settled: boolean;
};

const SERVER_HINT: WalletStorageHint = { accountId: null, settled: false };
let clientHint: WalletStorageHint = { accountId: null, settled: true };

/** Last account id written to this browser, after a connect attempt. */
export function readStoredWalletAccountId(): string | null {
  try {
    const id = window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY)?.trim();
    return id || null;
  } catch {
    return null;
  }
}

function subscribeWalletStorage(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(WALLET_ACCOUNT_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(WALLET_ACCOUNT_EVENT, onChange);
  };
}

function getWalletStorageSnapshot(): WalletStorageHint {
  const accountId = readStoredWalletAccountId();
  if (clientHint.accountId !== accountId) {
    clientHint = { accountId, settled: true };
  }
  return clientHint;
}

/**
 * Last account this browser signed in with.
 * Settled on the client without waiting for the wallet connector.
 */
export function useWalletStorageHint(): WalletStorageHint {
  return useSyncExternalStore(
    subscribeWalletStorage,
    getWalletStorageSnapshot,
    () => SERVER_HINT
  );
}

/**
 * Account this browser can paint before the wallet connector finishes.
 * Cookie hint covers SSR. Settled storage covers the client. After the
 * connector settles, `accountId` is the source of truth.
 */
export function useKnownWalletAccount(
  walletHintAccountId: string | null = null
): string | null {
  const { accountId, isLoading } = useAppWallet();
  const storageHint = useWalletStorageHint();
  const hintedAccount = storageHint.settled
    ? storageHint.accountId
    : walletHintAccountId;
  return !isLoading ? accountId : (accountId ?? hintedAccount);
}
