import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { withInflightQueryDedupe } from '@/lib/near-query-dedupe';
import {
  createBffNearRpcClient,
  resolveNearRpcBffEndpoint,
  type NearRpc,
} from '@onsocial/rpc';

let browserRpc: NearRpc | null = null;

/** Instrumentation and route handlers can load separate copies of this module. */
const SERVER_NEAR_RPC_KEY = Symbol.for('onsocial.app.serverNearRpc');

type ServerNearRpcStore = {
  [SERVER_NEAR_RPC_KEY]?: () => NearRpc;
};

/** Server boot binds the OnSocial gateway client. Browser never calls this. */
export function bindAppServerNearRpc(getRpc: () => NearRpc): void {
  (globalThis as ServerNearRpcStore)[SERVER_NEAR_RPC_KEY] = getRpc;
}

function boundServerNearRpc(): (() => NearRpc) | undefined {
  return (globalThis as ServerNearRpcStore)[SERVER_NEAR_RPC_KEY];
}

/**
 * One NEAR JSON-RPC client for the app.
 * Browser: `/api/near/rpc`. Server: the bound OnSocial gateway client.
 */
export async function getAppNearRpc(): Promise<NearRpc> {
  if (typeof window !== 'undefined') {
    if (!browserRpc) {
      browserRpc = withInflightQueryDedupe(
        createBffNearRpcClient({
          endpoint: resolveNearRpcBffEndpoint({ path: '/api/near/rpc' }),
          network: ACTIVE_NEAR_NETWORK,
        })
      );
    }
    return browserRpc;
  }
  const getRpc = boundServerNearRpc();
  if (!getRpc) {
    throw new Error('App server NEAR RPC is not bound');
  }
  return getRpc();
}
