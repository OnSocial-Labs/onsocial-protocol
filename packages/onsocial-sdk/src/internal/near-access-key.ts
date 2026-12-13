import type { Network } from '../types.js';

const NEAR_RPC_URLS: Record<Network, string> = {
  mainnet: 'https://free.rpc.fastnear.com',
  testnet: 'https://test.rpc.fastnear.com',
};

/** HTTP 200 `result.error` (or a JSON-RPC error) naming a missing access key. */
export class MissingAccessKeyError extends Error {
  constructor(detail: string) {
    super(`NEAR access key does not exist: ${detail}`);
    this.name = 'MissingAccessKeyError';
  }
}

function accessKeyErrorDetail(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'message' in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return 'NEAR RPC access-key query failed';
  }
}

function isMissingAccessKeyDetail(detail: string): boolean {
  return /does not exist|AccessKeyDoesNotExist|unknown access key|UNKNOWN_ACCESS_KEY/i.test(
    detail
  );
}

function throwAccessKeyQueryError(detail: string): never {
  if (isMissingAccessKeyDetail(detail)) {
    throw new MissingAccessKeyError(detail);
  }
  throw new Error(detail);
}

/** Next delegate nonce required for `publicKey` on `accountId` (NEAR view_access_key). */
export async function fetchAccessKeyNextNonce(
  accountId: string,
  publicKey: string,
  network: Network,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch.bind(globalThis)
): Promise<number> {
  const response = await fetchImpl(NEAR_RPC_URLS[network], {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'onsocial-sdk-access-key-nonce',
      method: 'query',
      params: {
        request_type: 'view_access_key',
        finality: 'final',
        account_id: accountId,
        public_key: publicKey,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(
      `NEAR RPC access-key query failed: HTTP ${response.status}`
    );
  }

  const body = (await response.json()) as {
    error?: { message?: string };
    result?: { nonce?: number | string; error?: unknown };
  };

  const topLevel = accessKeyErrorDetail(body.error);
  if (topLevel) throwAccessKeyQueryError(topLevel);
  const nested = accessKeyErrorDetail(body.result?.error);
  if (nested) throwAccessKeyQueryError(nested);

  const nonce = body.result?.nonce;
  const numeric =
    typeof nonce === 'number'
      ? nonce
      : typeof nonce === 'string'
        ? Number(nonce)
        : NaN;

  if (!Number.isSafeInteger(numeric) || numeric < 0) {
    throw new Error(`NEAR RPC returned an invalid access-key nonce: ${nonce}`);
  }

  return numeric;
}
