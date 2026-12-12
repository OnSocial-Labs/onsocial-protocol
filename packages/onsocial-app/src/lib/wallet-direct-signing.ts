import { isWalletUserCancellation } from '@/lib/wallet-errors';

const STORAGE_PREFIX = 'onsocial.app.wallet-direct.';

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' ? message : '';
  }
  return '';
}

/**
 * The wallet refused an ed25519 `addFunctionCallKey`.
 * A user dismiss is not this case — that stays a cancellation.
 */
export function isEd25519FunctionCallKeyRejected(error: unknown): boolean {
  if (isWalletUserCancellation(error)) return false;
  const message = errorText(error);
  if (!message) return false;
  return /addFunctionCallKey|signInWithFunctionCallKey|function[- ]call (access )?key|unsupported key type|cannot add (an )?access key|rejected the access key/i.test(
    message
  );
}

function storageKey(accountId: string): string {
  return `${STORAGE_PREFIX}${accountId.trim().toLowerCase()}`;
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Remember that this account signs transactions directly. */
export function rememberWalletDirectSigning(accountId: string): void {
  try {
    storage()?.setItem(storageKey(accountId), '1');
  } catch {
    // ignore quota / private mode
  }
}

export function accountPrefersWalletDirectSigning(accountId: string): boolean {
  try {
    return storage()?.getItem(storageKey(accountId)) === '1';
  } catch {
    return false;
  }
}

/** Explicit Allow access retries the function-call key. */
export function clearWalletDirectSigning(accountId: string): void {
  try {
    storage()?.removeItem(storageKey(accountId));
  } catch {
    // ignore
  }
}
