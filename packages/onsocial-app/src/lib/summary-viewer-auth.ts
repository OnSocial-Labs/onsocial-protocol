import type { Session } from '@onsocial/sdk/advanced';
import {
  ensureAppGatewayAuth,
  getCachedAppGatewayAuth,
} from '@/lib/app-gateway-auth';
import {
  getCachedAppSocialSession,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';
import { restoreAppSocialSession } from '@/lib/app-social-session';

/**
 * Silent viewer JWT for passive gateway reads (Catch me up, Tighten, the
 * Activity badge, push status). Uses a cached token or the social session
 * key. Never opens a wallet. No account, no session, or a failed silent
 * login returns null so the caller stays anonymous or skips the read.
 */
export async function resolveSilentViewerToken(
  accountId?: string | null
): Promise<string | null> {
  const id = accountId?.trim();
  if (!id) return null;
  let session: Session | null = null;
  if (!getCachedAppGatewayAuth(id)) {
    session = getCachedAppSocialSession(id);
    if (!session) {
      try {
        session = await restoreAppSocialSession(id);
        if (session) setCachedAppSocialSession(id, session);
      } catch {
        session = null;
      }
    }
  }
  try {
    const token = await ensureAppGatewayAuth({
      accountId: id,
      session,
      allowWalletFallback: false,
    });
    return typeof token === 'string' && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

export async function summaryAuthorizationHeaders(
  accountId?: string | null
): Promise<Record<string, string>> {
  const token = await resolveSilentViewerToken(accountId);
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}
