import {
  dropFacetSuggestionsForMedium,
  inferAudioFormatFromPlayableCount,
  parseAudioFormat,
  parseDropFacets,
  type DropFacetMedium,
} from '@/features/scarces/drop-facets';
import { parseWritingFormat } from '@/features/scarces/drop-writing';
import { isDiscoverTopicDraft } from '@/features/discover/discover-omni-search';
import { scarceRowFormatLabel } from '@/lib/scarce-row-kind';

export const DISCOVER_CATALOG_PREVIEW = 3;

export type DiscoverCatalogSectionId =
  | 'people'
  | 'articles'
  | 'books'
  | 'music'
  | 'events';

/**
 * Plain words on Moving open catalog (people / articles / books / music /
 * events). Moving peeks stay mounted `hidden` under that result. `#` / `$`
 * drafts stay on Topics / Tickers — not catalog.
 */
export function isDiscoverCatalogQuery(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed || isDiscoverTopicDraft(trimmed)) return false;
  return true;
}

/** Subject or genre id when the word matches that medium’s closed list. */
export function catalogFacetIdForQuery(
  query: string,
  medium: DropFacetMedium
): string | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const suggestions = dropFacetSuggestionsForMedium(medium);
  const exact = suggestions.find(
    (entry) => entry.id === needle || entry.label.toLowerCase() === needle
  );
  if (exact) return exact.id;
  if (needle.length < 3) return null;
  const partial = suggestions.find((entry) => {
    const label = entry.label.toLowerCase();
    return entry.id.startsWith(needle) || label.startsWith(needle);
  });
  return partial?.id ?? null;
}

const NETWORK_ACCOUNT_LABELS = new Set(['near', 'testnet']);

/**
 * Creator hit on a name label. `.near` and `.testnet` are not a match,
 * so “near” and “test” do not return the whole catalog.
 */
export function catalogCreatorMatches(
  accountId: string,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  const id = accountId.trim().toLowerCase();
  if (!needle || !id) return false;
  if (id === needle || id.startsWith(needle)) return true;
  const labels = id.split('.').filter(Boolean);
  return labels.some((label, index) => {
    const isNetwork =
      index === labels.length - 1 && NETWORK_ACCOUNT_LABELS.has(label);
    if (isNetwork) return false;
    return label.includes(needle);
  });
}

/** Prefix and middle-label patterns. Neither treats `.testnet` / `.near` as the word. */
export function catalogCreatorIlike(query: string): {
  prefix: string;
  label: string;
} | null {
  const cleaned = query
    .trim()
    .toLowerCase()
    .replace(/[%_\\]/g, '');
  if (!cleaned) return null;
  return { prefix: `${cleaned}%`, label: `%.${cleaned}.%` };
}

/** Hasura `_ilike` needle for a facet id stored inside collection `extraJson`. */
export function catalogFacetContainsPattern(facetId: string): string {
  const id = facetId
    .trim()
    .toLowerCase()
    .replace(/[%_\\"]/g, '');
  return `%"${id}"%`;
}

export type CatalogDropMatchRow = {
  title: string | null;
  creatorId: string;
  mediumKind: string | null;
  kind: string | null;
  extraJson: string | null;
  /** Sale window when the search row fetched schedule fields. */
  startTime?: number | string | null;
  endTime?: number | string | null;
  paused?: boolean | null;
  cancelled?: boolean | null;
  remaining?: number | null;
  totalSupply?: number | null;
};

function readDropExtra(
  extraJson: string | null
): Record<string, unknown> | null {
  const raw = extraJson?.trim();
  if (!raw) return null;
  try {
    let parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function catalogDropFacetIds(row: CatalogDropMatchRow): string[] {
  return parseDropFacets(
    readDropExtra(row.extraJson),
    row.mediumKind || row.kind
  );
}

/** Title, excerpt, or the author’s name — not a network suffix inside the post. */
export function catalogArticleMatches(
  article: { title: string; excerpt?: string },
  accountId: string,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  if (article.title.toLowerCase().includes(needle)) return true;
  if (article.excerpt?.toLowerCase().includes(needle)) return true;
  return catalogCreatorMatches(accountId, needle);
}

/** Title, creator, or a closed-list subject/genre on the drop. */
export function catalogDropMatches(
  row: CatalogDropMatchRow,
  query: string,
  facetId: string | null
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  const title = row.title?.toLowerCase() ?? '';
  if (title.includes(needle) || catalogCreatorMatches(row.creatorId, needle)) {
    return true;
  }
  if (!facetId) return false;
  return catalogDropFacetIds(row).includes(facetId);
}

function playableCount(extra: Record<string, unknown> | null): number {
  const items = extra?.playable;
  return Array.isArray(items) ? items.length : 0;
}

/** Book, Album, Ticket… plus the creator, for a search row. */
export function catalogDropMeta(row: CatalogDropMatchRow): string {
  const extra = readDropExtra(row.extraJson);
  const format = scarceRowFormatLabel({
    mediumKind: row.mediumKind || row.kind,
    audioFormat:
      parseAudioFormat(extra?.audioFormat) ??
      inferAudioFormatFromPlayableCount(playableCount(extra)),
    writingFormat: parseWritingFormat(extra?.writingFormat),
  });
  return [format, row.creatorId].filter(Boolean).join(' · ');
}

/** Indexer ns (or ms) → ms; mirrors collections-data for search seeds. */
function catalogDropTimeMs(
  raw: number | string | null | undefined
): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e14 ? Math.floor(n / 1e6) : Math.floor(n);
}

/**
 * Sale stamp for Discover search → drop open. Without this, a title/cover
 * peek derives “Sale open” until soft-fill lands the real window.
 */
export function catalogDropSaleSeed(row: CatalogDropMatchRow): {
  startTimeMs: number | null;
  endTimeMs: number | null;
  status: 'upcoming' | 'live' | 'sold_out' | 'ended' | 'paused' | 'cancelled';
  soldOut: boolean;
  paused: boolean;
  cancelled: boolean;
} {
  const startTimeMs = catalogDropTimeMs(row.startTime);
  const endTimeMs = catalogDropTimeMs(row.endTime);
  const paused = Boolean(row.paused);
  const cancelled = Boolean(row.cancelled);
  const totalSupply =
    row.totalSupply != null && row.totalSupply > 0 ? row.totalSupply : 0;
  const remaining =
    row.remaining != null && row.remaining >= 0 ? row.remaining : null;
  const soldOut = totalSupply > 0 && remaining === 0;
  const now = Date.now();
  let status: 'upcoming' | 'live' | 'sold_out' | 'ended' | 'paused' | 'cancelled' =
    'live';
  if (cancelled) status = 'cancelled';
  else if (soldOut) status = 'sold_out';
  else if (paused) status = 'paused';
  else if (startTimeMs != null && startTimeMs > now) status = 'upcoming';
  else if (endTimeMs != null && endTimeMs <= now) status = 'ended';
  else status = 'live';
  return {
    startTimeMs,
    endTimeMs,
    status,
    soldOut,
    paused,
    cancelled,
  };
}

/** The essay index is not tracked yet — keep the post-body scan until it is. */
export function isArticlesSearchUnavailable(message: string): boolean {
  return /articles[_ ]?search/i.test(message);
}

export type ArticleSearchCursor = {
  blockHeight: number;
  postId: string;
};

/** Newest first. A cursor keeps the next page from repeating the row you have. */
export function articleRowsPage<
  T extends { blockHeight: number; postId: string },
>(
  rows: readonly T[],
  limit: number,
  before: ArticleSearchCursor | null
): { items: T[]; hasMore: boolean } {
  const cap = Math.max(0, limit);
  const ordered = [...rows].sort((a, b) => {
    if (a.blockHeight !== b.blockHeight) return b.blockHeight - a.blockHeight;
    if (a.postId === b.postId) return 0;
    return a.postId < b.postId ? 1 : -1;
  });
  const rest = before
    ? ordered.filter(
        (row) =>
          row.blockHeight < before.blockHeight ||
          (row.blockHeight === before.blockHeight && row.postId < before.postId)
      )
    : ordered;
  return { items: rest.slice(0, cap), hasMore: rest.length > cap };
}

export function visibleCatalogSectionIds(
  counts: Record<DiscoverCatalogSectionId, number>
): DiscoverCatalogSectionId[] {
  const order: DiscoverCatalogSectionId[] = [
    'people',
    'articles',
    'books',
    'music',
    'events',
  ];
  return order.filter((id) => counts[id] > 0);
}
