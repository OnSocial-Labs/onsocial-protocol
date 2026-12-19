import { defaultDmRpcUrls } from '@onsocial/sdk';
import { resolveNearRpcBffEndpoint } from '@onsocial/rpc';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';

/** OnSocial `/api/near/rpc` first. Public NEAR, then FastNear, only if that path fails. */
export function appDmRpcUrls(): string[] {
  return [
    resolveNearRpcBffEndpoint({ path: '/api/near/rpc' }),
    ...defaultDmRpcUrls(ACTIVE_NEAR_NETWORK),
  ];
}
