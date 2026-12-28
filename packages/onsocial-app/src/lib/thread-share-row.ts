import { withPostQuotesTab, type PostQuotesTab } from '@/lib/post-routes';

export type ThreadShareRow = {
  label: 'View quotes' | 'View reposts' | 'View quotes and reposts';
  count: number;
  tab: PostQuotesTab;
};

function shareCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Indexer count vs already-painted local rows — take the larger so the
 * controls row and quotes tabs never under-count after a soft confirm.
 */
export function resolveThreadShareTotals(input: {
  quoteCount?: number;
  repostCount?: number;
  localQuotes?: number;
  localReposts?: number;
}): { quoteTotal: number; repostTotal: number } {
  return {
    quoteTotal: Math.max(input.quoteCount ?? 0, input.localQuotes ?? 0),
    repostTotal: Math.max(input.repostCount ?? 0, input.localReposts ?? 0),
  };
}

/**
 * One quiet row under the replies. The count matches the card share total
 * (quotes + reposts). The label names what that count includes. Any quotes
 * open the Quotes tab. Reposts alone open the Reposts tab.
 */
export function resolveThreadShareRow(
  quoteCount: number,
  repostCount: number
): ThreadShareRow | null {
  const quotes = shareCount(quoteCount);
  const reposts = shareCount(repostCount);
  if (quotes + reposts <= 0) return null;
  if (quotes > 0) {
    return {
      label: reposts > 0 ? 'View quotes and reposts' : 'View quotes',
      count: quotes + reposts,
      tab: 'quotes',
    };
  }
  return {
    label: 'View reposts',
    count: reposts,
    tab: 'reposts',
  };
}

export function threadShareRowHref(
  baseHref: string,
  row: ThreadShareRow
): string {
  return withPostQuotesTab(baseHref, row.tab);
}
