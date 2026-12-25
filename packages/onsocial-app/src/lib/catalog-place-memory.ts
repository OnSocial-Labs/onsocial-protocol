/** In-tab only. A hard refresh starts from the server again. */
export const CATALOG_PLACE_MEMORY_TTL_MS = 30 * 60 * 1000;

export type CatalogPlaceMemory = {
  /** Fallback pixel line when the row is not mounted yet. */
  top: number;
  /** Catalog row id (`data-catalog-key`) — preferred restore. */
  anchorKey: string | null;
  /**
   * Viewport offset of that row when remembered.
   * Negative means the row sits above the scroller (scrolled past).
   */
  anchorTop: number;
  at: number;
};

type ScrollEntry = CatalogPlaceMemory;

const scrollByKey = new Map<string, ScrollEntry>();

export function clearCatalogPlaceMemory(): void {
  scrollByKey.clear();
}

function expired(hit: ScrollEntry, now: number): boolean {
  return now - hit.at > CATALOG_PLACE_MEMORY_TTL_MS;
}

export function peekPlaceMemory(
  key: string,
  now: number = Date.now()
): CatalogPlaceMemory | null {
  const id = key.trim();
  if (!id) return null;
  const hit = scrollByKey.get(id);
  if (!hit) return null;
  if (expired(hit, now)) {
    scrollByKey.delete(id);
    return null;
  }
  return hit;
}

/** @deprecated Prefer peekPlaceMemory — kept for scrollTop-only callers. */
export function peekPlaceScroll(key: string, now: number = Date.now()): number {
  return peekPlaceMemory(key, now)?.top ?? 0;
}

export function writePlaceMemory(
  key: string,
  next: {
    top?: number;
    anchorKey?: string | null;
    anchorTop?: number;
  },
  now: number = Date.now()
): void {
  const id = key.trim();
  if (!id) return;
  const prev = peekPlaceMemory(id, now);
  const topRaw = next.top;
  const top =
    typeof topRaw === 'number' && Number.isFinite(topRaw)
      ? Math.max(0, Math.round(topRaw))
      : (prev?.top ?? 0);
  const anchorKeyRaw = next.anchorKey;
  const anchorKey =
    anchorKeyRaw === undefined
      ? (prev?.anchorKey ?? null)
      : anchorKeyRaw?.trim() || null;
  const anchorTopRaw = next.anchorTop;
  const anchorTop =
    typeof anchorTopRaw === 'number' && Number.isFinite(anchorTopRaw)
      ? Math.round(anchorTopRaw)
      : anchorKey && prev?.anchorKey === anchorKey
        ? prev.anchorTop
        : 0;
  scrollByKey.set(id, { top, anchorKey, anchorTop, at: now });
}

/** @deprecated Prefer writePlaceMemory. */
export function writePlaceScroll(
  key: string,
  top: number,
  now: number = Date.now()
): void {
  writePlaceMemory(key, { top }, now);
}

/**
 * Remember the catalog row this leave opened (drop / listing).
 * Pass the row’s viewport offset at tap when known (signed); 0 only when unread.
 */
export function notePlaceRow(
  placeKey: string,
  rowKey: string,
  opts?: {
    anchorTop?: number | null;
    top?: number;
    now?: number;
  }
): void {
  const place = placeKey.trim();
  const row = rowKey.trim();
  if (!place || !row) return;
  const now = opts?.now ?? Date.now();
  const prev = peekPlaceMemory(place, now);
  const raw = opts?.anchorTop;
  const anchorTop =
    typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
  writePlaceMemory(
    place,
    {
      top: opts?.top ?? prev?.top ?? 0,
      anchorKey: row,
      anchorTop,
    },
    now
  );
}

/**
 * Persist catalog place on leave / remount.
 * Never replaces a noted row with a different visible row. May refresh the
 * noted row’s own offset when it is still mounted, including a negative
 * offset after the reader scrolls past it. Otherwise keeps the stored offset.
 */
export function applyCatalogPlacePersist(
  key: string,
  args: {
    top: number;
    noted: { key: string; top: number } | null;
    /** Viewport top of the noted row if still under the scroller. */
    notedMountedTop: number | null;
    /** First visible row when nothing was noted yet. */
    visible: { key: string; top: number } | null;
  },
  now: number = Date.now()
): void {
  const top = Number.isFinite(args.top) ? Math.max(0, Math.round(args.top)) : 0;
  if (args.noted) {
    if (
      typeof args.notedMountedTop === 'number' &&
      Number.isFinite(args.notedMountedTop)
    ) {
      writePlaceMemory(
        key,
        {
          top,
          anchorKey: args.noted.key,
          anchorTop: Math.round(args.notedMountedTop),
        },
        now
      );
      return;
    }
    // Node gone or row off-DOM — keep noted key + offset; refresh pixel only.
    writePlaceMemory(key, { top }, now);
    return;
  }
  if (args.visible) {
    writePlaceMemory(
      key,
      {
        top,
        anchorKey: args.visible.key,
        anchorTop: args.visible.top,
      },
      now
    );
    return;
  }
  writePlaceMemory(key, { top }, now);
}

/**
 * Quiet refresh replaces the first page and keeps rows the reader already
 * paged in. A successful empty page clears the list. A shorter current
 * list is just the new page.
 */
export function mergeCatalogHead<T>(
  current: readonly T[],
  page: readonly T[],
  keyOf: (item: T) => string,
  omitKeys?: ReadonlySet<string>
): T[] {
  const omit = omitKeys && omitKeys.size > 0 ? omitKeys : null;
  const keep = (item: T) => !omit || !omit.has(keyOf(item));
  const nextPage = omit ? page.filter(keep) : [...page];
  const nextCurrent = omit ? current.filter(keep) : [...current];
  if (page.length === 0) return [];
  if (nextPage.length === 0) return nextCurrent;
  if (nextCurrent.length <= nextPage.length) return nextPage;
  const seen = new Set(nextPage.map(keyOf));
  const tail = nextCurrent.filter((item) => !seen.has(keyOf(item)));
  return [...nextPage, ...tail];
}
