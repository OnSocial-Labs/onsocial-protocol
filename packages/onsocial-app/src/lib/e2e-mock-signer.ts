import type { NearWalletBase } from '@hot-labs/near-connect';
import {
  accountPublicKey,
  bytesToBase64,
  generateDmDevice,
  signNep413,
  type DmDeviceKeys,
} from '@onsocial/sdk';
import { E2E_AUTH_SESSION_KEY } from '@/lib/e2e-auth-session-key';
import { e2eWalletPaintAllowed } from '@/lib/e2e-wallet-account';

export { E2E_AUTH_SESSION_KEY };

/** Keep in sync with Playwright `seedE2eMockSigner`. */
export const E2E_MOCK_SIGNER_KEY = 'onsocial.e2e.mockSigner';
/** Record the write and resolve, so a sheet can close without a chain broadcast. */
export const E2E_MOCK_SIGNER_SUCCESS_KEY = 'onsocial.e2e.mockSignerSuccess';

/** Thrown after recording so nothing hits the chain. */
export const E2E_MOCK_SIGNER_ERROR = 'E2E mock signer — not broadcast';

export type E2eMockSignerCall = {
  receiverId: string;
  methodName: string;
  args: unknown;
  deposit?: string;
};

declare global {
  interface Window {
    __onsocialE2eSignerCalls?: E2eMockSignerCall[];
  }
}

export function readE2eMockSignerEnabled(): boolean {
  if (!e2eWalletPaintAllowed()) return false;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(E2E_MOCK_SIGNER_KEY) === '1';
  } catch {
    return false;
  }
}

export function readE2eAuthSessionEnabled(): boolean {
  if (!e2eWalletPaintAllowed()) return false;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(E2E_AUTH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function mockSignerShouldSucceed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(E2E_MOCK_SIGNER_SUCCESS_KEY) === '1';
  } catch {
    return false;
  }
}

function finishMockSend(): { transaction: { hash: string } } {
  if (mockSignerShouldSucceed()) {
    return { transaction: { hash: 'e2e-mock-tx' } };
  }
  throw new Error(E2E_MOCK_SIGNER_ERROR);
}

function recordCall(call: E2eMockSignerCall): void {
  if (typeof window === 'undefined') return;
  const next = window.__onsocialE2eSignerCalls ?? [];
  next.push(call);
  window.__onsocialE2eSignerCalls = next;
}

function actionCalls(
  actions: ReadonlyArray<{
    type?: string;
    params?: { methodName?: string; args?: unknown; deposit?: string };
    methodName?: string;
    args?: unknown;
    deposit?: string;
  }>
): E2eMockSignerCall[] {
  return actions.map((action) => {
    const deposit = action.params?.deposit ?? action.deposit;
    return {
      receiverId: '',
      methodName: String(action.params?.methodName ?? action.methodName ?? ''),
      args: action.params?.args ?? action.args ?? null,
      ...(deposit !== undefined ? { deposit: String(deposit) } : {}),
    };
  });
}

/**
 * Paint-only wallet. Records FunctionCalls, then throws so Playwright can
 * assert the intended write without spending testnet NEAR.
 */
let e2eDmKey: DmDeviceKeys | null = null;

function e2eAccountKey(): DmDeviceKeys {
  e2eDmKey ??= generateDmDevice();
  return e2eDmKey;
}

export function createE2eMockWallet(accountId: string): NearWalletBase {
  const signerId = accountId.trim();
  return {
    async getAccounts() {
      return [{ accountId: signerId }];
    },
    async signAndSendTransaction(params: {
      receiverId?: string;
      actions?: ReadonlyArray<{
        type?: string;
        params?: { methodName?: string; args?: unknown; deposit?: string };
        methodName?: string;
        args?: unknown;
        deposit?: string;
      }>;
    }) {
      const receiverId = String(params.receiverId ?? '');
      for (const call of actionCalls(params.actions ?? [])) {
        recordCall({ ...call, receiverId });
      }
      return finishMockSend();
    },
    async signAndSendTransactions(params: {
      transactions?: ReadonlyArray<{
        receiverId?: string;
        actions?: ReadonlyArray<{
          type?: string;
          params?: { methodName?: string; args?: unknown };
          methodName?: string;
          args?: unknown;
        }>;
      }>;
    }) {
      for (const tx of params.transactions ?? []) {
        const receiverId = String(tx.receiverId ?? '');
        for (const call of actionCalls(tx.actions ?? [])) {
          recordCall({ ...call, receiverId });
        }
      }
      return finishMockSend();
    },
    async signDelegateActions(params: {
      delegateActions?: ReadonlyArray<{
        receiverId?: string;
        actions?: ReadonlyArray<{
          type?: string;
          params?: { methodName?: string; args?: unknown };
          methodName?: string;
          args?: unknown;
        }>;
      }>;
    }) {
      for (const delegate of params.delegateActions ?? []) {
        const receiverId = String(delegate.receiverId ?? '');
        for (const call of actionCalls(delegate.actions ?? [])) {
          recordCall({ ...call, receiverId });
        }
      }
      if (!mockSignerShouldSucceed()) {
        throw new Error(E2E_MOCK_SIGNER_ERROR);
      }
      return { signedDelegateActions: ['ZTJlLW1vY2stZGVsZWdhdGU='] };
    },
    async signMessage(params: {
      message: string;
      recipient: string;
      nonce: Uint8Array;
      callbackUrl?: string;
    }) {
      const key = e2eAccountKey();
      return {
        accountId: signerId,
        publicKey: accountPublicKey(key.ed25519PublicKey),
        signature: bytesToBase64(
          signNep413({
            secretKey: key.ed25519SecretKey,
            message: params.message,
            nonce: params.nonce,
            recipient: params.recipient,
            callbackUrl: params.callbackUrl,
          })
        ),
      };
    },
  } as unknown as NearWalletBase;
}
