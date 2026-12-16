import {
  encodeTicketPassPresentQr,
  parseTicketPassPresentScan,
} from '@/features/scarces/ticket-pass-present';
import {
  ensureAppGatewayAuth,
  getCachedAppGatewayAuth,
} from '@/lib/app-gateway-auth';
import {
  getCachedAppSocialSession,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';
import { restoreAppSocialSession } from '@/lib/app-social-session';
import type { Session } from '@onsocial/sdk/advanced';

async function viewerAuthorizationHeaders(
  accountId: string
): Promise<Record<string, string>> {
  const id = accountId.trim();
  if (!id) return {};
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
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

export interface RegisteredTicketPassPresentation {
  passId: string;
  qrValue: string;
  expMs: number;
}

export async function registerTicketPassPresentation(input: {
  accountId: string;
  signedPayload: string;
  sessionPublicKey: string;
}): Promise<RegisteredTicketPassPresentation | null> {
  const accountId = input.accountId.trim();
  const signedPayload = input.signedPayload.trim();
  const sessionPublicKey = input.sessionPublicKey.trim();
  if (!accountId || !signedPayload || !sessionPublicKey) return null;

  const auth = await viewerAuthorizationHeaders(accountId);
  if (!auth.Authorization) return null;

  const response = await fetch('/api/onapi/ticket-pass/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...auth,
    },
    body: JSON.stringify({ signedPayload, sessionPublicKey }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    passId?: string;
    qrValue?: string;
    expMs?: number;
  };
  const passId = body.passId?.trim() ?? '';
  const qrValue =
    body.qrValue?.trim() || (passId ? encodeTicketPassPresentQr(passId) : '');
  const expMs = body.expMs;
  if (!passId || !qrValue || !Number.isFinite(expMs)) return null;
  return { passId, qrValue, expMs: Math.floor(expMs!) };
}

export async function resolveTicketPassPresentation(
  passId: string
): Promise<string | null> {
  const id = passId.trim();
  if (!id) return null;
  const response = await fetch(
    `/api/onapi/ticket-pass/resolve/${encodeURIComponent(id)}`,
    { method: 'GET', cache: 'no-store' }
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { signedPayload?: string };
  const signedPayload = body.signedPayload?.trim();
  return signedPayload || null;
}

export async function resolveTicketPassDoorScan(
  scanned: string
): Promise<string | null> {
  const trimmed = scanned.trim();
  const passId = parseTicketPassPresentScan(trimmed);
  if (!passId) return trimmed;
  return resolveTicketPassPresentation(passId);
}