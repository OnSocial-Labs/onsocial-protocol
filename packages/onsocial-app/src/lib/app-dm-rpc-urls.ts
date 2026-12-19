import { defaultDmRpcUrls } from '@onsocial/sdk';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';

/** OnSocial `/api/near/rpc` first. Public NEAR, then FastNear, only if that path fails. */
export function appDmRpcUrls(): string[] {
  const origin =
    typeof window !== 'undefined' ? window.location?.origin : undefined;
  const bff = origin ? `${origin}/api/near/rpc` : '/api/near/rpc';
  return [bff, ...defaultDmRpcUrls(ACTIVE_NEAR_NETWORK)];
}
