import type { NearRpc, NearRpcResponse } from '@onsocial/rpc';

const inflight = new Map<string, Promise<NearRpcResponse>>();

function stableKey(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableKey(record[key])}`)
    .join(',')}}`;
}

/**
 * Share one in-flight `query` / view call.
 * Other methods, including transaction status, always hit the BFF.
 */
export function withInflightQueryDedupe(rpc: NearRpc): NearRpc {
  return {
    call<T = unknown>(method: string, params: unknown) {
      if (method !== 'query') return rpc.call<T>(method, params);
      const key = stableKey(params);
      const existing = inflight.get(key) as
        | Promise<NearRpcResponse<T>>
        | undefined;
      if (existing) return existing;
      const pending = rpc.call<T>(method, params).finally(() => {
        inflight.delete(key);
      });
      inflight.set(key, pending as Promise<NearRpcResponse>);
      return pending;
    },
    getActiveUrl() {
      return rpc.getActiveUrl();
    },
    resetCircuit() {
      rpc.resetCircuit();
    },
  };
}

export function resetNearQueryDedupeForTests(): void {
  inflight.clear();
}
