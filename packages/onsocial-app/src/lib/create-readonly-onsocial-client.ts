import { OnSocial } from '@onsocial/sdk';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { appDmRpcUrls } from '@/lib/app-dm-rpc-urls';
import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import { dedupePublicReadFetch } from '@/lib/public-read-fetch-dedupe';

export function createReadOnlyOnSocialClient(options?: {
  signal?: AbortSignal;
}): OnSocial {
  const signal = options?.signal;
  return new OnSocial({
    network: ACTIVE_NEAR_NETWORK,
    gatewayUrl: BROWSER_GATEWAY_PROXY,
    fetch: signal
      ? (input, init) => {
          const sdkSignal = init?.signal ?? undefined;
          const combined =
            sdkSignal && sdkSignal !== signal
              ? AbortSignal.any([signal, sdkSignal])
              : signal;
          return dedupePublicReadFetch(input, { ...init, signal: combined });
        }
      : dedupePublicReadFetch,
    dm: { rpcUrls: appDmRpcUrls() },
  });
}
