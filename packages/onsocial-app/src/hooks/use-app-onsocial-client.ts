'use client';

/**
 * Central browser OnSocial client access.
 *
 * ## Core contract writes (stand, post, react, profile, guild, …)
 * Use `getClient()`. Always write-capable:
 * - App access active → session attached, silent relay
 * - App access removed → wallet `defaultBroadcast` (one confirm per tx)
 * Do **not** gate these call sites on `hasSocialSession` / `if (!session)`.
 *
 * ## Gateway-authenticated prefs (mute list writes)
 * Use `getAuthedClient()` — JWT via session key or wallet `signMessage`.
 *
 * ## Session-required surfaces (DMs, push, notifications)
 * Use `getSessionClient()` — returns null session as an error; send users to
 * Keys → App access. Never auto-AddKey from these paths.
 *
 * ## Passive gateway reads (Activity badge poll, push status)
 * Use `getViewerClient()` — the resolved account plus a cached or session-key
 * JWT. Never touches the wallet: each wallet call boots its sandboxed script,
 * and a background read must never open a signing prompt.
 */

import { useCallback, useEffect, useRef } from 'react';
import type { NearWalletBase } from '@hot-labs/near-connect';
import type { OnSocial } from '@onsocial/sdk';
import type { Session } from '@onsocial/sdk/advanced';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { ensureAppGatewayAuth } from '@/lib/app-gateway-auth';
import { restoreAppSocialSession } from '@/lib/app-social-session';
import {
  getCachedAppSocialSession,
  invalidateAppSocialSessionCache,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import { resolveSilentViewerToken } from '@/lib/summary-viewer-auth';
import {
  readE2eAuthSessionEnabled,
  readE2eMockSignerEnabled,
} from '@/lib/e2e-mock-signer';

export type AppOnSocialClientBundle = {
  client: OnSocial;
  accountId: string;
  /** Set when App access is allowed; null means wallet signs each core write. */
  session: Session | null;
  wallet: NearWalletBase;
};

export type AppOnSocialAuthedClientBundle = AppOnSocialClientBundle & {
  token: string;
};

export type AppOnSocialSessionClientBundle = AppOnSocialClientBundle & {
  session: Session;
};

export type AppOnSocialViewerClientBundle = {
  client: OnSocial;
  accountId: string;
  token: string;
};

export { invalidateAppSocialSessionCache } from '@/lib/app-social-session-cache';

export class AppSocialSessionRequiredError extends Error {
  readonly code = 'APP_SOCIAL_SESSION_REQUIRED' as const;
  constructor(message = APP_ACCESS_COPY.sessionRequired) {
    super(message);
    this.name = 'AppSocialSessionRequiredError';
  }
}

export function useAppOnSocialClient() {
  const { accountId, getSigningWallet } = useAppWallet();
  const accountIdRef = useRef(accountId);

  useEffect(() => {
    if (accountIdRef.current !== accountId) {
      accountIdRef.current = accountId;
      invalidateAppSocialSessionCache();
    }
  }, [accountId]);

  const getClient = useCallback(async (): Promise<AppOnSocialClientBundle> => {
    const { wallet, accountId: signingAccountId } = await getSigningWallet();

    // Paint + mock signer: never attach a leftover session so writes stay on
    // the recording wallet and never hit the gateway relay.
    if (readE2eMockSignerEnabled() && !readE2eAuthSessionEnabled()) {
      return {
        client: createAppOnSocialClient(signingAccountId, wallet),
        accountId: signingAccountId,
        session: null,
        wallet,
      };
    }

    let session = getCachedAppSocialSession(signingAccountId);
    if (!session) {
      session = await restoreAppSocialSession(signingAccountId);
      if (session) {
        setCachedAppSocialSession(signingAccountId, session);
      } else {
        invalidateAppSocialSessionCache();
      }
    }

    // Always pass wallet when there is no session so core writes still work.
    const client = createAppOnSocialClient(
      signingAccountId,
      session ? undefined : wallet
    );

    if (session) {
      client.attachSession(session);
    }

    return { client, accountId: signingAccountId, session, wallet };
  }, [getSigningWallet]);

  const getAuthedClient = useCallback(
    async (options?: {
      allowWalletFallback?: boolean;
    }): Promise<AppOnSocialAuthedClientBundle> => {
      const bundle = await getClient();
      const token = await ensureAppGatewayAuth({
        accountId: bundle.accountId,
        wallet: bundle.wallet,
        session: bundle.session,
        allowWalletFallback: options?.allowWalletFallback,
      });
      if (!token) {
        throw new Error(APP_ACCESS_COPY.gatewaySessionRequired);
      }
      bundle.client.auth.setToken(token);
      return { ...bundle, token };
    },
    [getClient]
  );

  const getSessionClient =
    useCallback(async (): Promise<AppOnSocialSessionClientBundle> => {
      const bundle = await getClient();
      if (!bundle.session) {
        throw new AppSocialSessionRequiredError();
      }
      return { ...bundle, session: bundle.session };
    }, [getClient]);

  const getViewerClient =
    useCallback(async (): Promise<AppOnSocialViewerClientBundle | null> => {
      const id = accountId?.trim();
      if (!id) return null;
      const token = await resolveSilentViewerToken(id);
      if (!token) return null;
      const client = createAppOnSocialClient(id);
      client.auth.setToken(token);
      return { client, accountId: id, token };
    }, [accountId]);

  return { getClient, getAuthedClient, getSessionClient, getViewerClient };
}
