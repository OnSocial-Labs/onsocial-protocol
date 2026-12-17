import {
  TICKET_PASS_CHECKING_DOOR,
  TICKET_PASS_PREPARING_CODE,
  TICKET_PASS_SAVING_DOOR,
} from '@/features/scarces/ticket-door-voice';

/**
 * Compact Show-pass QR payload.
 * Door scan uses live `os2|…` / `os3|…` (signed), presentation `os4|…`
 * (gateway resolve), legacy `os1:`, or bare token ids for collection/token identity.
 *
 * Legacy: `os1:{collectionId}:{tokenId}`
 * Live:   `os2|…` (ed25519) or `os3|…` (ml-dsa-65) — same seven pipe fields.
 */
export const TICKET_PASS_PAYLOAD_PREFIX = 'os1';

export interface TicketPassPayload {
  collectionId: string;
  tokenId: string;
}

/** True for ticket / membership / coupon drops that use redeem check-ins. */
export function isPassMediumKind(
  mediumKind: string | null | undefined
): boolean {
  const key = (mediumKind ?? '').trim().toLowerCase();
  return key === 'ticket' || key === 'membership' || key === 'coupon';
}

/**
 * Staff redeem voice — tickets/memberships use Door Admit;
 * coupons use a Redeem counter page.
 */
export type PassStaffVoice = 'admit' | 'redeem';

export function passStaffVoice(
  mediumKind: string | null | undefined
): PassStaffVoice {
  const key = (mediumKind ?? '').trim().toLowerCase();
  return key === 'coupon' ? 'redeem' : 'admit';
}

export function isCouponMediumKind(
  mediumKind: string | null | undefined
): boolean {
  return (mediumKind ?? '').trim().toLowerCase() === 'coupon';
}

export function encodeTicketPassPayload(
  collectionId: string,
  tokenId: string
): string | null {
  const collection = collectionId.trim();
  const token = tokenId.trim();
  if (!collection || !token) return null;
  if (collection.includes(':') || token.includes('\n')) return null;
  return `${TICKET_PASS_PAYLOAD_PREFIX}:${collection}:${token}`;
}

/**
 * Parse a scanned QR / pasted string into collection + token.
 * Accepts live `os2|…` / `os3|…`, legacy `os1:…`, or a bare token id.
 */
export function parseTicketPassPayload(
  raw: string,
  expectedCollectionId?: string | null
): TicketPassPayload | null {
  const value = raw.trim();
  if (!value) return null;

  if (value.startsWith('os2|') || value.startsWith('os3|')) {
    const parts = value.split('|');
    if (parts.length < 3) return null;
    const collectionId = (parts[1] ?? '').trim();
    const tokenId = (parts[2] ?? '').trim();
    if (!collectionId || !tokenId) return null;
    if (
      expectedCollectionId?.trim() &&
      collectionId !== expectedCollectionId.trim()
    ) {
      return null;
    }
    if (!tokenId.startsWith(`${collectionId}:`)) return null;
    return { collectionId, tokenId };
  }

  if (value.startsWith(`${TICKET_PASS_PAYLOAD_PREFIX}:`)) {
    const rest = value.slice(TICKET_PASS_PAYLOAD_PREFIX.length + 1);
    const sep = rest.indexOf(':');
    if (sep <= 0 || sep >= rest.length - 1) return null;
    const collectionId = rest.slice(0, sep).trim();
    const tokenId = rest.slice(sep + 1).trim();
    if (!collectionId || !tokenId) return null;
    if (
      expectedCollectionId?.trim() &&
      collectionId !== expectedCollectionId.trim()
    ) {
      return null;
    }
    if (!tokenId.startsWith(`${collectionId}:`)) return null;
    return { collectionId, tokenId };
  }

  // Bare token id — infer collection from `{collection}:{edition}`.
  const sep = value.indexOf(':');
  if (sep <= 0 || sep >= value.length - 1) return null;
  if (value.startsWith('s:')) return null;
  const collectionId = value.slice(0, sep).trim();
  const tokenId = value.trim();
  if (!collectionId || !tokenId) return null;
  if (
    expectedCollectionId?.trim() &&
    collectionId !== expectedCollectionId.trim()
  ) {
    return null;
  }
  return { collectionId, tokenId };
}

/** Guest-facing seat line — hide the collection:id eng form. */
export function ticketPassSeatLabel(
  tokenId: string,
  voice?: PassStaffVoice
): string {
  const noun = voice === 'redeem' ? 'Coupon' : 'Pass';
  const id = tokenId.trim();
  if (!id) return noun;
  const seat = id.includes(':') ? id.slice(id.lastIndexOf(':') + 1).trim() : '';
  if (/^\d+$/.test(seat)) return `${noun} #${seat}`;
  return id;
}

/**
 * Quiet preview of a live Show-pass code for the copy control.
 * Full string still copies; this is recognition-only.
 */
export function ticketPassLiveCodePreview(
  code: string,
  head = 10,
  tail = 6
): string {
  const trimmed = code.trim();
  if (!trimmed) return '';
  if (trimmed.length <= head + tail + 1) return trimmed;
  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`;
}

/**
 * Quiet door cue when the current owner is not the original minter
 * (gift / transfer / secondary).
 */
export function ticketPassOriginLabel(opts: {
  ownerId: string;
  minterId: string;
}): string | null {
  const owner = opts.ownerId.trim();
  const minter = opts.minterId.trim();
  if (!owner || !minter) return null;
  if (owner.toLowerCase() === minter.toLowerCase()) return null;
  return 'Received';
}

/** Remaining check-ins before the pass is fully redeemed. */
export function ticketPassRemaining(opts: {
  redeemCount: number;
  maxRedeems: number | null | undefined;
}): number | null {
  if (opts.maxRedeems == null || opts.maxRedeems <= 0) return null;
  return Math.max(
    0,
    Math.floor(opts.maxRedeems) - Math.floor(opts.redeemCount)
  );
}

/**
 * White QR plate only for a live code or while the owner’s code is preparing.
 * Guests never see an empty plate or “Preparing…” flash.
 */
export function showPassQrPlate(opts: {
  livePayload: string | null | undefined;
  liveReady: boolean;
  liveError: string | null | undefined;
  viewerIsOwner: boolean;
  presentationPending?: boolean;
  doorChecking?: boolean;
  /** Logged-out connect copy — note only, no white plate (`TICKET_PASS_CONNECT_LIVE`). */
  connectLiveHint?: string | null;
}): boolean {
  if (opts.doorChecking) return true;
  if (opts.presentationPending) return true;
  if (opts.livePayload?.trim()) return true;
  if (!opts.viewerIsOwner) return false;
  const err = opts.liveError?.trim() || '';
  if (opts.connectLiveHint && err === opts.connectLiveHint) return false;
  return !opts.livePayload?.trim();
}

/**
 * Owner prepare / connect / error. Guests get no QR note — status + holder
 * are enough. Logged-out connect copy still shows as a quiet line (no plate).
 */
export function showPassQrHint(opts: {
  livePayload: string | null | undefined;
  liveReady: boolean;
  liveError: string | null | undefined;
  viewerIsOwner: boolean;
  presentationPending?: boolean;
  /** Quiet connect line when signed out (`TICKET_PASS_CONNECT_LIVE`). */
  connectLiveHint?: string | null;
  /** Checking saved proof / gateway registration before painting a QR. */
  doorChecking?: boolean;
}): string | null {
  if (opts.livePayload?.trim()) return null;
  if (opts.doorChecking) return TICKET_PASS_CHECKING_DOOR;
  if (opts.presentationPending) return TICKET_PASS_SAVING_DOOR;
  const err = opts.liveError?.trim() || '';
  if (opts.connectLiveHint && err === opts.connectLiveHint) return err;
  if (!opts.viewerIsOwner) return null;
  if (!opts.liveReady) return TICKET_PASS_PREPARING_CODE;
  return err || 'Pass code unavailable.';
}

/** One-line status for Show pass / Door / Redeem preview. */
export function ticketPassStatusLabel(opts: {
  isValid: boolean;
  isFullyRedeemed: boolean;
  isRevoked: boolean;
  isExpired: boolean;
  isRefunded?: boolean;
  redeemCount: number;
  maxRedeems: number | null | undefined;
  /** Coupon staff surface uses redeem wording. */
  voice?: PassStaffVoice;
}): string {
  const redeemVoice = opts.voice === 'redeem';
  const fullyDone = redeemVoice ? 'Fully redeemed' : 'Fully checked in';
  const unitOne = redeemVoice ? '1 redeem left' : '1 check-in left';
  const unitMany = (n: number) =>
    redeemVoice ? `${n} redeems left` : `${n} check-ins left`;

  if (opts.isRefunded) return 'Refunded';
  if (opts.isRevoked) return 'Revoked';
  if (opts.isExpired) return 'Expired';
  if (opts.isFullyRedeemed) return fullyDone;
  const remaining = ticketPassRemaining(opts);
  if (remaining == null) {
    return opts.isValid ? 'Valid' : 'Unavailable';
  }
  if (remaining === 0) return fullyDone;
  if (opts.redeemCount <= 0) {
    return remaining === 1 ? unitOne : unitMany(remaining);
  }
  return remaining === 1
    ? `${unitOne} · used ${opts.redeemCount}`
    : `${unitMany(remaining)} · used ${opts.redeemCount}`;
}
