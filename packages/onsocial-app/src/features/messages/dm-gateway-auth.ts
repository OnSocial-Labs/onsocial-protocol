'use client';

import { useCallback } from 'react';
import type { NearWalletBase } from '@hot-labs/near-connect';
import type { OnSocial } from '@onsocial/sdk';
import type { Session } from '@onsocial/sdk/advanced';
import { DmGatewayAuthRequiredError } from '@/features/messages/dm-device-gate';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import {
  ensureAppGatewayAuth,
  getCachedAppGatewayAuth,
} from '@/lib/app-gateway-auth';

/**
 * Put the user's full JWT on the SDK client. Passive loads never open a
 * wallet prompt: a cached token or a silent session login, otherwise
 * `DmGatewayAuthRequiredError`. A click may pass `allowWalletFallback`.
 */
export async function attachDmGatewayAuth(input: {
  client: OnSocial;
  accountId: string;
  wallet?: NearWalletBase | null;
  session?: Session | null;
  allowWalletFallback: boolean;
}): Promise<void> {
  const cached = getCachedAppGatewayAuth(input.accountId);
  const token =
    cached ??
    (await ensureAppGatewayAuth({
      accountId: input.accountId,
      wallet: input.allowWalletFallback ? input.wallet : undefined,
      session: input.session,
      allowWalletFallback: input.allowWalletFallback,
    }));
  if (!token) throw new DmGatewayAuthRequiredError();
  input.client.auth.setToken(token);
}

export function useDmGatewayClient() {
  const { getClient } = useAppOnSocialClient();

  return useCallback(
    async (allowWalletFallback: boolean) => {
      const bundle = await getClient();
      await attachDmGatewayAuth({
        client: bundle.client,
        accountId: bundle.accountId,
        wallet: bundle.wallet,
        session: bundle.session,
        allowWalletFallback,
      });
      return bundle;
    },
    [getClient]
  );
}
