import { createAppCache, type AppCache } from '@/lib/app-cache';

/**
 * Flow-based feed windowing core — pure math, no React. Rows keep document
 * flow; far rows collapse into top/bottom spacers sized from a measured
 * height cache. The hook in `use-feed-window.ts` wires this to the DOM.
 */

/** Text-only row fallback when nothing is measured yet. */
export const FEED_WINDOW_ESTIMATE_PX = 280;
/**
 * Compact feed media card (identity + fixed 4:3 / max-height 14rem seat +
 * one caption line + engagement). Measured ~320–380px — not an open-face
 * budget. Midpoint keeps estimate→measure corrections small.
 */
export const FEED_WINDOW_MEDIA_ESTIMATE_PX = Math.round((320 + 380) / 2);
/** Quote inset under a text/media card. */
export const FEED_WINDOW_QUOTE_ESTIMATE_PX = 420;
/**
 * Scarce / article 300² jacket + identity + one caption line + engagement.
 * Measured ~400–440px.
 */
export const FEED_WINDOW_JACKET_ESTIMATE_PX = Math.round((400 + 440) / 2);
/** Quote inset under a media/jacket card (composed, not a solo quote row). */
export const FEED_WINDOW_QUOTE_INSET_PX = 140;
/** Thread fold link between collapsed head and tail. */
export const FEED_WINDOW_FOLD_ESTIMATE_PX = 44;
/**
 * Poll feed blocks measure 214–245px. Midpoint of the measured range —
 * shared by every windowed feed.
 */
export const FEED_WINDOW_POLL_ESTIMATE_PX = Math.round((214 + 245) / 2);

export type FeedWindowRowKind =
  | 'text'
  | 'media'
  | 'quote'
  | 'poll'
  | 'jacket';

/** Typed unmeasured-row height — keeps spacers closer to real desktop rows. */
export function feedWindowRowEstimatePx(
  kind: FeedWindowRowKind | boolean
): number {
  // Legacy boolean: true = poll (personalFeedBlockIsPollRow callers).
  if (kind === true) return FEED_WINDOW_POLL_ESTIMATE_PX;
  if (kind === false) return FEED_WINDOW_ESTIMATE_PX;
  switch (kind) {
    case 'poll':
      return FEED_WINDOW_POLL_ESTIMATE_PX;
    case 'media':
      return FEED_WINDOW_MEDIA_ESTIMATE_PX;
    case 'quote':
      return FEED_WINDOW_QUOTE_ESTIMATE_PX;
    case 'jacket':
      return FEED_WINDOW_JACKET_ESTIMATE_PX;
    default:
      return FEED_WINDOW_ESTIMATE_PX;
  }
}

/**
 * Resolve the `estimate` option. A number applies to every unmeasured row.
 * A list is index-aligned with the window keys so a poll row can opt into
 * {@link feedWindowRowEstimatePx} without a second code path.
 */
export function feedWindowEstimateAt(
  estimate: number | readonly number[],
  index: number
): number {
  if (typeof estimate === 'number') return estimate;
  const value = estimate[index];
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return FEED_WINDOW_ESTIMATE_PX;
}
/**
 * Cold overscan — ~1.5 desktop viewports so estimate→measure remounts stay
 * off the fold while the height cache is still filling.
 */
export const FEED_WINDOW_OVERSCAN_PX = 2400;
/**
 * Warm overscan once most heights are measured on a long list — ~one phone
 * viewport. First pages (≤ one–two API pages) stay on cold overscan so the
 * whole first paint stays mounted (e2e + perceived first-page contract).
 */
export const FEED_WINDOW_OVERSCAN_WARM_PX = 900;
/** Fraction of keys that must be measured before warm overscan engages. */
export const FEED_WINDOW_OVERSCAN_WARM_RATIO = 0.65;
/** Do not warm until the list is past ~1.5 pages of 24. */
export const FEED_WINDOW_OVERSCAN_WARM_MIN_COUNT = 36;
/**
 * Window once the first page is on screen. Was 30 (above page size 24), so
 * the first page never windowed and CV placeholders jiggled on scroll-back.
 */
export const FEED_WINDOW_MIN_COUNT = 12;
/** Defensive cap on persisted height entries (session storage quota). */
export const FEED_WINDOW_SIZE_PERSIST_LIMIT = 400;

export type FeedWindowRange = { start: number; end: number };

/**
 * Measured row heights keyed by block key. Outlives range state so a row
 * scrolled away and back keeps its real height in the spacer math.
 */
export class FeedWindowSizeCache {
  private sizes: AppCache<number>;

  constructor() {
    this.sizes = createAppCache<number>({
      name: 'feed-window-heights',
      max: FEED_WINDOW_SIZE_PERSIST_LIMIT,
      idleMs: null,
    });
  }

  get(key: string): number | undefined {
    return this.sizes.peek(key);
  }

  /** True when the stored height meaningfully changed (1px threshold). */
  set(key: string, px: number): boolean {
    if (!Number.isFinite(px) || px <= 0) return false;
    const prev = this.sizes.peek(key);
    if (prev !== undefined && Math.abs(prev - px) < 1) return false;
    this.sizes.set(key, px);
    return true;
  }

  /** Drop heights for blocks that left the working set. */
  retain(keys: Iterable<string>): void {
    const keep = keys instanceof Set ? keys : new Set(keys);
    for (const key of this.sizes.keys()) {
      if (!keep.has(key)) this.sizes.delete(key);
    }
  }

  /** Fill missing keys from a persisted snapshot — live measurements win. */
  prime(record: Record<string, number> | undefined): void {
    if (!record) return;
    for (const [key, value] of Object.entries(record)) {
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0 &&
        !this.sizes.has(key)
      ) {
        this.sizes.set(key, value);
      }
    }
  }

  toJSON(
    limit: number = FEED_WINDOW_SIZE_PERSIST_LIMIT
  ): Record<string, number> {
    const keys = this.sizes.keys();
    const kept = keys.length > limit ? keys.slice(keys.length - limit) : keys;
    return Object.fromEntries(
      kept.map((key) => [key, Math.round(this.sizes.peek(key) ?? 0)])
    );
  }
}

/**
 * Prefix sums: `offsets[i]` is the px top of row i, `offsets[count]` the
 * total. `sizeOf` must return a positive px height for any index.
 */
export function buildFeedWindowOffsets(
  count: number,
  sizeOf: (index: number) => number
): { offsets: number[]; total: number } {
  const offsets = new Array<number>(count + 1);
  offsets[0] = 0;
  for (let i = 0; i < count; i += 1) {
    const size = sizeOf(i);
    offsets[i + 1] =
      offsets[i]! + (Number.isFinite(size) && size > 0 ? size : 0);
  }
  return { offsets, total: offsets[count] ?? 0 };
}

/** First index with `offsets[i] >= edge` (prefix-sum length `count + 1`). */
function feedWindowLowerBoundGe(
  offsets: readonly number[],
  count: number,
  edge: number
): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid]! < edge) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index with `offsets[i] > edge`. */
function feedWindowLowerBoundGt(
  offsets: readonly number[],
  count: number,
  edge: number
): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid]! <= edge) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Rows intersecting `[scrollTop - overscan, scrollTop + viewport + overscan]`.
 * Always returns at least one row when the list is non-empty.
 */
export function feedWindowRangeForScroll({
  offsets,
  scrollTop,
  viewportHeight,
  overscan,
}: {
  offsets: readonly number[];
  scrollTop: number;
  viewportHeight: number;
  overscan: number;
}): FeedWindowRange {
  const count = offsets.length - 1;
  if (count <= 0) return { start: 0, end: 0 };
  const top = Math.max(0, scrollTop - overscan);
  const bottom = scrollTop + viewportHeight + overscan;
  // Binary search on prefix sums — O(log n) vs a linear walk per scroll sync.
  let start = feedWindowLowerBoundGt(offsets, count, top) - 1;
  if (start < 0) start = 0;
  if (start > count - 1) start = count - 1;
  let end = feedWindowLowerBoundGe(offsets, count, bottom);
  if (end <= start) end = start + 1;
  if (end > count) end = count;
  return { start, end };
}

/**
 * Prefer the warm overscan once the list is long and mostly measured.
 * Short lists keep the cold band so the first page never collapses into
 * spacers under a tight viewport+overscan.
 */
export function feedWindowOverscanPx(
  measuredCount: number,
  keyCount: number,
  cold: number = FEED_WINDOW_OVERSCAN_PX,
  warm: number = FEED_WINDOW_OVERSCAN_WARM_PX,
  warmRatio: number = FEED_WINDOW_OVERSCAN_WARM_RATIO,
  warmMinCount: number = FEED_WINDOW_OVERSCAN_WARM_MIN_COUNT
): number {
  if (keyCount < warmMinCount) return cold;
  if (measuredCount / keyCount >= warmRatio) return warm;
  return cold;
}

/**
 * Order-sensitive key-list equality. Some callers derive keys inline per
 * render (fresh array identity, same content); the range bail-out must not
 * treat that as a mutation or the resync setState loops every render.
 */
export function feedWindowKeysEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

/** Value equality for window estimate inputs — array identity churn is not a resize. */
export function feedWindowEstimatesEqual(
  a: number | readonly number[],
  b: number | readonly number[]
): boolean {
  if (a === b) return true;
  if (typeof a === 'number' || typeof b === 'number') return a === b;
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

/**
 * Re-anchor a range across a list mutation (prepend / re-rank / removal) so
 * the same rows stay mounted while a scroll-driven resync catches up.
 * Falls back to clamped indices when the anchored keys disappeared.
 */
export function translateFeedWindowRange(
  range: FeedWindowRange,
  prevKeys: readonly string[],
  nextKeys: readonly string[]
): FeedWindowRange {
  const count = nextKeys.length;
  if (count === 0) return { start: 0, end: 0 };
  const size = range.end - range.start;
  const startKey = prevKeys[range.start];
  const endKey = prevKeys[range.end - 1];
  const startIndex = startKey !== undefined ? nextKeys.indexOf(startKey) : -1;
  const endIndex = endKey !== undefined ? nextKeys.indexOf(endKey) : -1;
  // Both edge rows survive — span them even if a shuffle reordered them.
  if (startIndex >= 0 && endIndex >= 0) {
    return {
      start: Math.min(startIndex, endIndex),
      end: Math.max(startIndex, endIndex) + 1,
    };
  }
  if (startIndex >= 0) {
    return { start: startIndex, end: Math.min(startIndex + size, count) };
  }
  if (endIndex >= 0) {
    const end = endIndex + 1;
    return { start: Math.max(0, end - size), end };
  }
  const start = Math.min(range.start, count - 1);
  return { start, end: Math.min(Math.max(range.end, start + 1), count) };
}

/** Expand a range to include a pinned row (re-rank anchor about to move). */
export function feedWindowRangeWithPinned(
  range: FeedWindowRange,
  pinnedIndex: number
): FeedWindowRange {
  if (pinnedIndex < 0) return range;
  return {
    start: Math.min(range.start, pinnedIndex),
    end: Math.max(range.end, pinnedIndex + 1),
  };
}

/**
 * Scroll offset that centers a list row in the viewport. `hostTop` is the
 * list's offset inside the scroll root (same translation `useFeedWindow`
 * uses). Clamped so a short list and a row at either end stay in range.
 */
export function feedWindowScrollTopForRow(opts: {
  hostTop: number;
  rowOffset: number;
  rowSize: number;
  viewportHeight: number;
  maxScroll: number;
}): number {
  const rowSize =
    Number.isFinite(opts.rowSize) && opts.rowSize > 0 ? opts.rowSize : 0;
  const viewport = Number.isFinite(opts.viewportHeight)
    ? opts.viewportHeight
    : 0;
  const centered = opts.hostTop + opts.rowOffset - (viewport - rowSize) / 2;
  const max =
    Number.isFinite(opts.maxScroll) && opts.maxScroll > 0 ? opts.maxScroll : 0;
  if (!Number.isFinite(centered)) return 0;
  return Math.min(max, Math.max(0, centered));
}
