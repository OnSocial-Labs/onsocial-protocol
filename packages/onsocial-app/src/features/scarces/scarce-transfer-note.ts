import type { TokenHistoryEvent } from '@/features/scarces/scarce-token-history';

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

function memoOf(
  row: Pick<TokenHistoryEvent, 'memo' | 'extraData'>
): string | null {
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

/** Personal memo on a history event, when that event is a transfer. */
export function scarceHistoryPersonalMemo(
  row: Pick<TokenHistoryEvent, 'operation' | 'memo' | 'extraData'>
): string | null {
  if ((row.operation ?? '').trim() !== 'transfer') return null;
  return scarcePersonalMemo(memoOf(row));
}
