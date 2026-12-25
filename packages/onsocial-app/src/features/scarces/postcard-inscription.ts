import { indexerTimestampMs } from '@onsocial/sdk';
import { scarcePersonalMemo } from '@/features/scarces/scarce-transfer-note';
import { tokenHistoryLogIndex } from '@/features/scarces/scarce-token-history';

/** Shown when the holder minted or bought the postcard, with no transfer. */
export const POSTCARD_DIRECT_NOTE = 'Collected with no note.';

/** Shown when the latest transfer carried no memo. */
export const POSTCARD_BLANK_NOTE = 'Sent without a note.';

/** Shown when the transfer history could not be loaded. */
export const POSTCARD_UNAVAILABLE_NOTE = 'Couldn’t load the note.';

/** Shown while the transfer note is still unknown. */
export const POSTCARD_LOADING_NOTE = 'Loading the note.';

/** One indexer row. Transfer sender and memo also live in `extraData`. */
export interface PostcardHistoryRow {
  operation?: string | null;
  author?: string | null;
  blockHeight?: number | null;
  blockTimestamp?: number | string | null;
  memo?: string | null;
  id?: string | null;
  extraData?: string | null;
  /** Typed `old_owner` column. Prefer this over parsing `extraData`. */
  oldOwner?: string | null;
  /** Typed `sender_id` column. The previous holder wins when both are set. */
  senderId?: string | null;
}

export type PostcardBack =
  | {
      kind: 'note';
      memo: string;
      senderId: string | null;
      sentAtMs: number | null;
    }
  | {
      kind: 'blank-transfer';
      senderId: string | null;
      sentAtMs: number | null;
    }
  | { kind: 'direct' }
  | { kind: 'unavailable' };

export function postcardFlipNote(
  back: PostcardBack | { kind: 'unavailable' } | null
): string {
  if (back == null) return POSTCARD_LOADING_NOTE;
  if (back.kind === 'note') return back.memo;
  if (back.kind === 'blank-transfer') return POSTCARD_BLANK_NOTE;
  if (back.kind === 'unavailable') return POSTCARD_UNAVAILABLE_NOTE;
  return POSTCARD_DIRECT_NOTE;
}

function extraRecord(
  extraData: string | null | undefined
): Record<string, unknown> | null {
  if (!extraData?.trim()) return null;
  try {
    const parsed = JSON.parse(extraData) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extraString(
  extraData: string | null | undefined,
  key: string
): string | null {
  const value = extraRecord(extraData)?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function transferRank(row: PostcardHistoryRow): [number, number, number] {
  return [
    row.blockHeight ?? 0,
    tokenHistoryLogIndex(row.id),
    indexerTimestampMs(row.blockTimestamp),
  ];
}

function rankAfter(
  next: [number, number, number],
  prev: [number, number, number]
): boolean {
  for (let i = 0; i < next.length; i += 1) {
    if (next[i] !== prev[i]) return next[i]! > prev[i]!;
  }
  return false;
}

function namedAccount(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function senderOf(row: PostcardHistoryRow): string | null {
  return (
    namedAccount(row.oldOwner) ||
    namedAccount(row.senderId) ||
    extraString(row.extraData, 'old_owner_id') ||
    extraString(row.extraData, 'old_owner') ||
    extraString(row.extraData, 'sender_id') ||
    namedAccount(row.author)
  );
}

function memoOf(row: PostcardHistoryRow): string | null {
  const direct = row.memo?.trim();
  if (direct) return direct;
  return extraString(row.extraData, 'memo');
}

/**
 * Latest `transfer` on a token the viewer holds.
 * No transfer means the postcard was minted or bought directly.
 */
export function postcardBackFromHistory(
  rows: readonly PostcardHistoryRow[]
): PostcardBack {
  let best: PostcardHistoryRow | null = null;
  let bestRank: [number, number, number] | null = null;
  for (const row of rows) {
    if ((row.operation ?? '').trim() !== 'transfer') continue;
    const rank = transferRank(row);
    if (!bestRank || rankAfter(rank, bestRank)) {
      best = row;
      bestRank = rank;
    }
  }
  if (!best) return { kind: 'direct' };
  const sentAt = indexerTimestampMs(best.blockTimestamp);
  const sender = senderOf(best);
  const memo = scarcePersonalMemo(memoOf(best));
  if (!memo) {
    return {
      kind: 'blank-transfer',
      senderId: sender,
      sentAtMs: sentAt > 0 ? sentAt : null,
    };
  }
  return {
    kind: 'note',
    memo,
    senderId: sender,
    sentAtMs: sentAt > 0 ? sentAt : null,
  };
}
