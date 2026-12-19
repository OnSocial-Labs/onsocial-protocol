import { OnSocial } from '@onsocial/sdk';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { appDmRpcUrls } from '@/lib/app-dm-rpc-urls';
import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import { dedupePublicReadFetch } from '@/lib/public-read-fetch-dedupe';

export function createReadOnlyOnSocialClient(): OnSocial {
  return new OnSocial({
    network: ACTIVE_NEAR_NETWORK,
    gatewayUrl: BROWSER_GATEWAY_PROXY,
    fetch: dedupePublicReadFetch,
    dm: { rpcUrls: appDmRpcUrls() },
  });
}
