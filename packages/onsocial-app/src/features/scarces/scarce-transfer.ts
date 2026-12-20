import {
  collectionIdFromTokenId,
  editionSeatFromTokenId,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { scarcePlaybackSessionId } from '@/features/scarces/scarce-playback-session';
import { accountIdsEqual } from '@/lib/account-match';
import { normalizeNearAccountId } from '@/lib/app-near-account';
import { displayName } from '@/lib/profile-display';

/**
 * Contract `MAX_BATCH_TRANSFER` (`contracts/scarces-onsocial/src/constants.rs`).
 * One `batch_transfer` moves at most this many tokens.
 */
export const SCARCE_BATCH_TRANSFER_MAX = 20;

/** Personal note stored in the transfer `memo`. The contract has no tighter cap. */
export const SCARCE_SEND_NOTE_MAX = 280;

/** Now-playing identity so Transfer joins the same audio as Buy and Sell. */
export interface ScarceTransferClipSession {
  collectionId: string;
  title: string;
  creatorId?: string;
  seriesId?: string;
  seriesTitle?: string;
  audioFormat?: NonNullable<OwnedScarceItem['audioFormat']>;
  facets?: string[];
}

/** Session id the clip player uses to bind the shared audio element. */
export function scarceTransferClipSession(
  item: Pick<
    OwnedScarceItem,
    | 'tokenId'
    | 'title'
    | 'collectionId'
    | 'creatorId'
    | 'seriesId'
    | 'seriesTitle'
    | 'audioFormat'
    | 'facets'
  >
): ScarceTransferClipSession | null {
  const collectionId = scarcePlaybackSessionId({
    collectionId: item.collectionId,
    tokenId: item.tokenId,
  });
  if (!collectionId) return null;
  const session: ScarceTransferClipSession = {
    collectionId,
    title: item.title?.trim() || 'Scarce',
  };
  const creatorId = item.creatorId?.trim();
  if (creatorId) session.creatorId = creatorId;
  const seriesId = item.seriesId?.trim();
  if (seriesId) session.seriesId = seriesId;
  const seriesTitle = item.seriesTitle?.trim();
  if (seriesTitle) session.seriesTitle = seriesTitle;
  if (item.audioFormat) session.audioFormat = item.audioFormat;
  if (item.facets?.length) session.facets = item.facets;
  return session;
}

/** Explicitly burnable drops only. Unknown stays hidden until the collection says yes. */
export function ownedScarceCanBurn(
  item: Pick<OwnedScarceItem, 'burnable' | 'listingKind' | 'bidCount'>
): boolean {
  if (item.burnable !== true) return false;
  if (item.listingKind === 'auction' && (item.bidCount ?? 0) > 0) return false;
  return true;
}

/** Soulbound drops stay put. Live auctions with bids stay until they settle. */
export function ownedScarceCanTransfer(
  item: Pick<OwnedScarceItem, 'transferable' | 'listingKind' | 'bidCount'>
): boolean {
  if (item.transferable === false) return false;
  if (item.listingKind === 'auction' && (item.bidCount ?? 0) > 0) return false;
  return true;
}

export interface ScarceSendRecipientInput {
  accountId: string;
  /** Note for this recipient when several recipients are on the sheet. */
  note?: string;
}

export type ScarceSendPlan =
  | {
      mode: 'single';
      tokenId: string;
      receiverId: string;
      memo?: string;
    }
  | {
      mode: 'batch';
      transfers: Array<{
        token_id: string;
        receiver_id: string;
        memo?: string;
      }>;
    };

function sendDropId(
  item: Pick<OwnedScarceItem, 'tokenId' | 'collectionId'>
): string {
  return (
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || ''
  );
}

function sameSendDrop(
  anchor: Pick<OwnedScarceItem, 'tokenId' | 'collectionId'>,
  item: Pick<OwnedScarceItem, 'tokenId' | 'collectionId'>
): boolean {
  const left = sendDropId(anchor);
  const right = sendDropId(item);
  if (left && right) return left === right;
  return anchor.tokenId.trim() === item.tokenId.trim();
}

/**
 * Transferable copies of the opened drop, anchor first, then unlisted,
 * capped at the contract batch max.
 */
export function transferableSendCopies(
  anchor: OwnedScarceItem,
  siblings?: readonly OwnedScarceItem[] | null
): OwnedScarceItem[] {
  const seen = new Set<string>();
  const rest: OwnedScarceItem[] = [];
  let first: OwnedScarceItem | null = null;
  for (const item of [anchor, ...(siblings ?? [])]) {
    const id = item.tokenId?.trim();
    if (!id || seen.has(id)) continue;
    if (!sameSendDrop(anchor, item)) continue;
    if (!ownedScarceCanTransfer(item)) continue;
    seen.add(id);
    if (id === anchor.tokenId.trim()) first = item;
    else rest.push(item);
  }
  rest.sort((a, b) => {
    const listedA = a.listingKind != null ? 1 : 0;
    const listedB = b.listingKind != null ? 1 : 0;
    if (listedA !== listedB) return listedA - listedB;
    const seatA = editionSeatFromTokenId(a.tokenId) ?? Number.MAX_SAFE_INTEGER;
    const seatB = editionSeatFromTokenId(b.tokenId) ?? Number.MAX_SAFE_INTEGER;
    if (seatA !== seatB) return seatA - seatB;
    return a.tokenId.localeCompare(b.tokenId);
  });
  const ordered = first ? [first, ...rest] : rest;
  return ordered.slice(0, SCARCE_BATCH_TRANSFER_MAX);
}

/** Notes belong to postcards, which the recipient can read by flipping the card. */
export function scarceTransferAllowsNote(
  item: Pick<OwnedScarceItem, 'mediumKind'>,
  copies: readonly Pick<OwnedScarceItem, 'mediumKind'>[] = []
): boolean {
  const own = item.mediumKind?.trim();
  const kind =
    own ||
    copies.find((copy) => copy.mediumKind?.trim())?.mediumKind?.trim() ||
    '';
  return kind.toLowerCase() === 'postcard';
}

export function cleanScarceSendNote(value: string | undefined): string {
  return (value ?? '').trim().slice(0, SCARCE_SEND_NOTE_MAX);
}

function memoFor(value: string | undefined): string | undefined {
  const text = cleanScarceSendNote(value);
  return text || undefined;
}

/**
 * A recipient note applies while more than one recipient is on the sheet.
 * One recipient uses the single note field.
 */
export function scarceSendPlanRecipients(
  rows: readonly ScarceSendRecipientInput[]
): ScarceSendRecipientInput[] {
  if (rows.length <= 1) {
    return rows.map((row) => ({ accountId: row.accountId }));
  }
  return rows.map((row) => ({
    accountId: row.accountId,
    ...(row.note != null ? { note: row.note } : {}),
  }));
}

/**
 * One recipient uses `transfer_scarce`. Two or more use `batch_transfer`,
 * one owned token id per recipient.
 */
export function buildScarceSendPlan(input: {
  copies: readonly { tokenId: string }[];
  recipients: readonly ScarceSendRecipientInput[];
  sharedNote?: string;
  ownerId?: string | null;
}): { ok: true; plan: ScarceSendPlan } | { ok: false; reason: string } {
  const tokenIds: string[] = [];
  const seenTokens = new Set<string>();
  for (const copy of input.copies) {
    const id = copy.tokenId.trim();
    if (!id || seenTokens.has(id)) continue;
    seenTokens.add(id);
    tokenIds.push(id);
    if (tokenIds.length >= SCARCE_BATCH_TRANSFER_MAX) break;
  }

  const rows = input.recipients;
  if (rows.length === 0) return { ok: false, reason: 'Add a recipient.' };
  if (rows.length > SCARCE_BATCH_TRANSFER_MAX) {
    return {
      ok: false,
      reason: `Send up to ${SCARCE_BATCH_TRANSFER_MAX} at a time.`,
    };
  }
  if (rows.length > tokenIds.length) {
    return { ok: false, reason: 'Not enough copies.' };
  }

  const seenAccounts = new Set<string>();
  const entries: Array<{
    tokenId: string;
    receiverId: string;
    memo?: string;
  }> = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const accountId = normalizeNearAccountId(row.accountId);
    if (!accountId) return { ok: false, reason: 'Add a recipient.' };
    if (input.ownerId && accountIdsEqual(accountId, input.ownerId)) {
      return { ok: false, reason: 'Choose another account.' };
    }
    const key = accountId.toLowerCase();
    if (seenAccounts.has(key)) {
      return { ok: false, reason: 'Each recipient once.' };
    }
    seenAccounts.add(key);
    const memo = memoFor(
      rows.length > 1 ? row.note : input.sharedNote || row.note
    );
    entries.push({
      tokenId: tokenIds[index]!,
      receiverId: accountId,
      ...(memo ? { memo } : {}),
    });
  }

  if (entries.length === 1) {
    const only = entries[0]!;
    return {
      ok: true,
      plan: {
        mode: 'single',
        tokenId: only.tokenId,
        receiverId: only.receiverId,
        ...(only.memo ? { memo: only.memo } : {}),
      },
    };
  }

  return {
    ok: true,
    plan: {
      mode: 'batch',
      transfers: entries.map((row) => ({
        token_id: row.tokenId,
        receiver_id: row.receiverId,
        ...(row.memo ? { memo: row.memo } : {}),
      })),
    },
  };
}

export function scarceSendSuccessMessage(
  plan: ScarceSendPlan,
  singleLine: string
): string {
  if (plan.mode === 'single') return singleLine;
  const names = plan.transfers.map((row) => displayName(row.receiver_id));
  if (names.length === 2) return `Sent to ${names[0]} and ${names[1]}.`;
  return `Sent to ${names.length} people.`;
}

/** Hint for a plan that is not ready. Empty rows stay quiet. */
export function scarceSendPlanHint(
  reason: string | null | undefined
): string | null {
  if (!reason || reason === 'Add a recipient.') return null;
  return reason;
}
