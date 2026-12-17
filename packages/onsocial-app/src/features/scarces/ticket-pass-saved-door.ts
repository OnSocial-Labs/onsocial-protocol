import { resolveTicketPassPresentation } from '@/features/scarces/ticket-pass-gateway';
import {
  isTicketPassLiveFresh,
  parseTicketPassLivePayload,
  verifyTicketPassLiveCrypto,
  verifyTicketPassLiveOwnerKey,
} from '@/features/scarces/ticket-pass-live';
import { isTicketPassPresentQr } from '@/features/scarces/ticket-pass-present';
import type { SavedTicketPass } from '@/features/scarces/ticket-pass-saved';
import { accountIdsEqual } from '@/lib/account-match';

export type SavedTicketPassDoorFailure =
  | 'missing'
  | 'expired'
  | 'parse'
  | 'crypto'
  | 'owner_key'
  | 'presentation';

export type SavedTicketPassDoorEligible =
  | { ok: true; qrValue: string }
  | { ok: false; reason: SavedTicketPassDoorFailure };

/**
 * Same bar as Door admit: fresh signed proof, owner still holds the signing key,
 * and optional live os4 registration on the gateway.
 */
export async function savedTicketPassDoorEligible(
  saved: SavedTicketPass | null | undefined,
  opts: {
    ownerId: string;
    collectionId: string;
    /** When false, skip gateway resolve (register / re-sign path). */
    checkPresentation?: boolean;
    nowMs?: number;
  }
): Promise<SavedTicketPassDoorEligible> {
  const ownerId = opts.ownerId.trim();
  const collectionId = opts.collectionId.trim();
  if (!saved || !ownerId) return { ok: false, reason: 'missing' };
  if (!accountIdsEqual(saved.ownerId, ownerId)) {
    return { ok: false, reason: 'missing' };
  }
  const nowMs = opts.nowMs ?? Date.now();
  if (!isTicketPassLiveFresh(saved.expMs, nowMs)) {
    return { ok: false, reason: 'expired' };
  }
  const parsed = parseTicketPassLivePayload(saved.payload, collectionId);
  if (!parsed) return { ok: false, reason: 'parse' };

  const crypto = await verifyTicketPassLiveCrypto(
    saved.payload,
    collectionId,
    nowMs
  );
  if (!crypto.ok) return { ok: false, reason: 'crypto' };

  const keyOk = await verifyTicketPassLiveOwnerKey(ownerId, crypto.payload);
  if (!keyOk) return { ok: false, reason: 'owner_key' };

  const qrValue = saved.qrValue?.trim() ?? '';
  const checkPresentation = opts.checkPresentation !== false;
  if (checkPresentation && qrValue && isTicketPassPresentQr(qrValue)) {
    const passId = saved.presentationId?.trim();
    const resolved = await resolveTicketPassPresentation(
      passId || qrValue.replace(/^os4\|/i, '')
    );
    if (!resolved?.trim()) {
      return { ok: false, reason: 'presentation' };
    }
  }

  if (!qrValue) return { ok: false, reason: 'missing' };
  return { ok: true, qrValue };
}

export function savedTicketPassNeedsAppAccessRecovery(
  reason: SavedTicketPassDoorFailure
): boolean {
  return reason === 'owner_key' || reason === 'presentation';
}