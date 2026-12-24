import { indexerTimestampMs } from '@onsocial/sdk';
import {
  tokenHistoryLogIndex,
  type TokenHistoryEvent,
} from '@/features/scarces/scarce-token-history';

/** Marketplace settlement writes these memos. They are not a personal note. */
export const SCARCE_MARKETPLACE_MEMOS = [
  'Purchased on OnSocial Marketplace',
  'Offer accepted on OnSocial Marketplace',
  'Collection offer accepted on OnSocial Marketplace',
  'Auction settled on OnSocial Marketplace',
] as const;

const MARKETPLACE_MEMO_SET = new Set<string>(SCARCE_MARKETPLACE_MEMOS);

/** Gift transfers store this marker. It is not a personal note. */
export const SCARCE_GIFT_MEMO = 'gift';

export interface ScarceNoteHistoryRow {
  operation?: string | null;
  author?: string | null;
  blockHeight?: number | null;
  blockTimestamp?: number | string | null;
  memo?: string | null;
  id?: string | null;
  extraData?: string | null;
  oldOwner?: string | null;
  senderId?: string | null;
}

export interface ScarcePersonalNote {
  memo: string;
  senderId: string | null;
  sentAtMs: number | null;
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

function namedAccount(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function transferRank(row: ScarceNoteHistoryRow): [number, number, number] {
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

function senderOf(row: ScarceNoteHistoryRow): string | null {
  return (
    namedAccount(row.oldOwner) ||
    namedAccount(row.senderId) ||
    extraString(row.extraData, 'old_owner_id') ||
    extraString(row.extraData, 'old_owner') ||
    extraString(row.extraData, 'sender_id') ||
    namedAccount(row.author)
  );
}

function memoOf(row: ScarceNoteHistoryRow): string | null {
  const direct = row.memo?.trim();
  if (direct) return direct;
  return extraString(row.extraData, 'memo');
}

/** True when the memo is a marketplace stamp or the gift marker. */
export function scarceMemoIsSystem(memo: string | null | undefined): boolean {
  const text = memo?.trim() ?? '';
  if (!text) return false;
  if (text.toLowerCase() === SCARCE_GIFT_MEMO) return true;
  return MARKETPLACE_MEMO_SET.has(text);
}

/** Personal note text, or null when the memo is empty or a system stamp. */
export function scarcePersonalMemo(
  memo: string | null | undefined
): string | null {
  const text = memo?.trim() ?? '';
  if (!text || scarceMemoIsSystem(text)) return null;
  return text;
}

/**
 * Latest `transfer` on a held copy. Marketplace and gift memos stay off
 * the personal-note surfaces.
 */
export function scarcePersonalNoteFromHistory(
  rows: readonly ScarceNoteHistoryRow[]
): ScarcePersonalNote | null {
  let best: ScarceNoteHistoryRow | null = null;
  let bestRank: [number, number, number] | null = null;
  for (const row of rows) {
    if ((row.operation ?? '').trim() !== 'transfer') continue;
    const rank = transferRank(row);
    if (!bestRank || rankAfter(rank, bestRank)) {
      best = row;
      bestRank = rank;
    }
  }
  if (!best) return null;
  const memo = scarcePersonalMemo(memoOf(best));
  if (!memo) return null;
  const sentAt = indexerTimestampMs(best.blockTimestamp);
  return {
    memo,
    senderId: senderOf(best),
    sentAtMs: sentAt > 0 ? sentAt : null,
  };
}

/** Personal memo on a history event, when that event is a transfer. */
export function scarceHistoryPersonalMemo(
  row: Pick<TokenHistoryEvent, 'operation' | 'memo' | 'extraData'>
): string | null {
  if ((row.operation ?? '').trim() !== 'transfer') return null;
  return scarcePersonalMemo(memoOf(row));
}
