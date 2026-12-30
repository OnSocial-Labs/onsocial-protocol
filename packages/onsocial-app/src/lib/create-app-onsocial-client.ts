import {
  OnSocial,
  executionFailureMessage,
  type WalletBroadcastSigner,
} from '@onsocial/sdk';
import type { NearWalletBase } from '@hot-labs/near-connect';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { appDmRpcUrls } from '@/lib/app-dm-rpc-urls';
import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import {
  dmMailboxFetchSignal,
  isDmMailboxFetchUrl,
} from '@/lib/dm-mailbox-fetch';
import { dedupePublicReadFetch } from '@/lib/public-read-fetch-dedupe';

function appBrowserFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (!isDmMailboxFetchUrl(url)) {
    return dedupePublicReadFetch(input, init);
  }
  const mailbox = dmMailboxFetchSignal();
  const signal = init?.signal
    ? AbortSignal.any([init.signal, mailbox])
    : mailbox;
  return fetch(input, { ...init, signal });
}

function extractTxHash(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== 'object' || depth > 4) return undefined;
  const obj = value as Record<string, unknown>;
  if (typeof obj.txHash === 'string' && obj.txHash.trim()) return obj.txHash;
  if (typeof obj.hash === 'string' && obj.hash.trim()) return obj.hash;

  const transaction = obj.transaction;
  if (transaction && typeof transaction === 'object') {
    const hash = (transaction as Record<string, unknown>).hash;
    if (typeof hash === 'string' && hash.trim()) return hash;
  }

  const outcome = obj.transaction_outcome;
  if (outcome && typeof outcome === 'object') {
    const id = (outcome as Record<string, unknown>).id;
    if (typeof id === 'string' && id.trim()) return id;
  }

  if (Array.isArray(obj.transactions) && obj.transactions[0]) {
    const nested = extractTxHash(obj.transactions[0], depth + 1);
    if (nested) return nested;
  }

  const raw = obj.raw;
  if (raw && raw !== value) return extractTxHash(raw, depth + 1);

  return undefined;
}

/** User-pays signer for core writes, including the DM wallet fallback. */
export function appWalletBroadcastSigner(
  accountId: string,
  wallet: NearWalletBase
): WalletBroadcastSigner {
  return async ({ receiverId, actions }) => {
    const result = await wallet.signAndSendTransaction({
      network: ACTIVE_NEAR_NETWORK,
      signerId: accountId,
      receiverId,
      actions: actions.map((action) => ({
        type: 'FunctionCall',
        params: {
          methodName: action.methodName,
          args: action.args,
          gas: String(action.gas ?? '300000000000000'),
          deposit: String(action.deposit ?? '0'),
        },
      })),
    });

    const failure = executionFailureMessage(result);
    if (failure) throw new Error(failure);
    const txHash = extractTxHash(result);
    if (!txHash) throw new Error('Transaction did not send.');
    return { txHash, raw: result };
  };
}

/**
 * Browser OnSocial client for page writes.
 *
 * Prefer attaching a social session (delegate relay). When `wallet` is passed
 * (no session), `defaultBroadcast` is wallet mode so core writes still work
 * after the user removed App access — one wallet confirm per action.
 * Call sites should use `useAppOnSocialClient().getClient()` and not re-gate
 * on session for core contract actions.
 */
export function createAppOnSocialClient(
  accountId: string,
  wallet?: NearWalletBase
): OnSocial {
  return new OnSocial({
    network: ACTIVE_NEAR_NETWORK,
    gatewayUrl: BROWSER_GATEWAY_PROXY,
    fetch: appBrowserFetch,
    actorId: accountId,
    dm: { rpcUrls: appDmRpcUrls() },
    ...(wallet
      ? {
          defaultBroadcast: {
            kind: 'wallet' as const,
            signer: appWalletBroadcastSigner(accountId, wallet),
          },
        }
      : {}),
  });
}
