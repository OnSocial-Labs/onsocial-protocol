'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  FEED_WINDOW_ESTIMATE_PX,
  FEED_WINDOW_MIN_COUNT,
  FEED_WINDOW_OVERSCAN_PX,
  FeedWindowSizeCache,
  buildFeedWindowOffsets,
  feedWindowEstimateAt,
  feedWindowEstimatesEqual,
  feedWindowKeysEqual,
  feedWindowOverscanPx,
  feedWindowRangeForScroll,
  feedWindowRangeWithPinned,
  feedWindowScrollTopForRow,
  translateFeedWindowRange,
  type FeedWindowRange,
} from '@/features/home/feed-window';
import {
  adoptAppLenisScroll,
  beginAppScrollCorrection,
  holdAppScrollCorrection,
  readAppScrollTop,
} from '@/lib/app-lenis-registry';
import {
  captureVisibleFeedAnchor,
  restoreFeedAnchor,
  type FeedAnchorQuery,
  type FeedScrollAnchor,
} from '@/features/home/home-feed-scroll-anchor';

/**
 * Nearest scrollable ancestor. The list never owns its scroller (home screen
 * body, profile drawer, …), so windowing detects it — and stays off when no
 * scroller exists rather than guessing at the document.
 *
 * A sheet lock writes `overflow: hidden` on that same scroller. The column
 * is still the scroll root: dropping it unmounts the window and mounts every
 * loaded row on the tap that opens the sheet.
 */
export function findFeedWindowScrollRoot(
  host: HTMLElement | null
): HTMLElement | null {
  let node = host?.parentElement ?? null;
  while (node && node !== document.body) {
    if (isFeedWindowScrollRoot(node)) return node;
    node = node.parentElement;
  }
  return null;
}

function isFeedWindowScrollRoot(node: HTMLElement): boolean {
  const { overflowY } = getComputedStyle(node);
  if (overflowY === 'auto' || overflowY === 'scroll') return true;
  return (
    (overflowY === 'hidden' || overflowY === 'clip') &&
    node.scrollHeight > node.clientHeight
  );
}

export type FeedWindowRangeChange = {
  start: number;
  end: number;
  /** Block keys in the list, not the mounted slice. */
  blockCount: number;
};

export type UseFeedWindowOptions = {
  /** Block keys in render order — the window translates across mutations. */
  keys: readonly string[];
  /** List root element, used to detect the scroll container. */
  hostRef: RefObject<HTMLElement | null>;
  /** Shared cache (session persistence); an internal one is used otherwise. */
  sizeCache?: FeedWindowSizeCache;
  /** Force this key's row to render even outside the window. */
  pinnedKey?: string | null;
  /** Row lookup for height-change anchoring — defaults to feed blocks. */
  anchorQuery?: FeedAnchorQuery;
  /** Fired when the mounted slice or the block count changes. */
  onRangeChange?: (range: FeedWindowRangeChange) => void;
  enabled?: boolean;
  /**
   * Unmeasured-row height. A number is every row; a list is index-aligned
   * with `keys` (poll rows pass the tighter estimate).
   */
  estimate?: number | readonly number[];
  overscan?: number;
  minCount?: number;
};

export type UseFeedWindowResult = {
  /** False before mount, under `minCount`, or without a scroll root. */
  windowed: boolean;
  start: number;
  end: number;
  topSpacer: number;
  bottomSpacer: number;
  /** Stable per-key callback ref registering a row for measurement. */
  registerRow: (key: string) => (el: HTMLElement | null) => void;
  /**
   * Scroll the window so `key` is centered, then resync the range. The row
   * mounts on the following render when it was outside the window. Returns
   * false when the key or scroll root is missing.
   */
  revealRow: (key: string) => boolean;
};

/**
 * Windows a keyed feed list: renders only the rows near the viewport plus
 * spacers standing in for the rest. SSR paints the first page; after mount
 * the window engages once the scroll root exists (minCount ≈ first page).
 *
 * Scroll stability: a height change above the viewport is captured as a
 * feed anchor before the re-render and restored before paint, so media
 * finishing loading never shifts what the reader is looking at.
 */
export function useFeedWindow({
  keys,
  hostRef,
  sizeCache,
  pinnedKey = null,
  anchorQuery,
  onRangeChange,
  enabled = true,
  estimate = FEED_WINDOW_ESTIMATE_PX,
  overscan,
  minCount = FEED_WINDOW_MIN_COUNT,
}: UseFeedWindowOptions): UseFeedWindowResult {
  const internalCacheRef = useRef<FeedWindowSizeCache | null>(null);
  if (internalCacheRef.current == null) {
    internalCacheRef.current = new FeedWindowSizeCache();
  }
  const cache = sizeCache ?? internalCacheRef.current;

  const [offsetsVersion, setOffsetsVersion] = useState(0);
  const measuredCount = useMemo(() => {
    let n = 0;
    for (const key of keys) {
      if (cache.get(key) !== undefined) n += 1;
    }
    return n;
    // offsetsVersion bumps whenever the cache gains a measurement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, offsetsVersion, cache]);
  const resolvedOverscan =
    overscan ??
    feedWindowOverscanPx(measuredCount, keys.length, FEED_WINDOW_OVERSCAN_PX);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [rangeState, setRangeState] = useState<
    | (FeedWindowRange & {
        keys: readonly string[];
      })
    | null
  >(null);

  const offsets = useMemo(
    () =>
      buildFeedWindowOffsets(
        keys.length,
        (index) =>
          cache.get(keys[index]!) ?? feedWindowEstimateAt(estimate, index)
      ),
    // offsetsVersion invalidates after a measurement lands in the cache
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keys, offsetsVersion, estimate, cache]
  );
  const offsetsRef = useRef(offsets);
  useLayoutEffect(() => {
    offsetsRef.current = offsets;
  });

  const keysRef = useRef(keys);
  useLayoutEffect(() => {
    keysRef.current = keys;
  });

  const rootRef = useRef<HTMLElement | null>(null);
  const hostTopRef = useRef(0);
  const hostGeomRef = useRef({ scrollHeight: -1, clientHeight: -1 });
  const rangeAnchorRef = useRef<FeedScrollAnchor | null>(null);
  const rangeCorrectionRef = useRef(false);
  const measureCorrectionRef = useRef(false);
  const estimateCorrectionRef = useRef(false);
  const rangeReleaseRef = useRef<(() => void) | null>(null);
  const measureReleaseRef = useRef<(() => void) | null>(null);
  const estimateReleaseRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    rootRef.current = root;
  });

  const holdWindowCorrection = (
    node: HTMLElement | null,
    slot: { current: (() => void) | null }
  ) => {
    if (!node || slot.current) return;
    slot.current = holdAppScrollCorrection(node);
  };

  const releaseWindowCorrection = (
    node: HTMLElement | null,
    slot: { current: (() => void) | null }
  ) => {
    const release = slot.current;
    slot.current = null;
    release?.();
    // Overflow-anchor can still deliver its scroll event after this layout.
    if (node) beginAppScrollCorrection(node);
  };

  useEffect(() => {
    return () => {
      rangeReleaseRef.current?.();
      measureReleaseRef.current?.();
      estimateReleaseRef.current?.();
      rangeReleaseRef.current = null;
      measureReleaseRef.current = null;
      estimateReleaseRef.current = null;
    };
  }, []);

  const overscanRef = useRef(resolvedOverscan);
  useLayoutEffect(() => {
    overscanRef.current = resolvedOverscan;
  });

  const anchorQueryRef = useRef(anchorQuery);
  useLayoutEffect(() => {
    anchorQueryRef.current = anchorQuery;
  });

  const onRangeChangeRef = useRef(onRangeChange);
  useLayoutEffect(() => {
    onRangeChangeRef.current = onRangeChange;
  });

  const measureHostTop = useCallback(() => {
    const node = rootRef.current;
    const host = hostRef.current;
    if (!node || !host) {
      hostTopRef.current = 0;
      hostGeomRef.current = { scrollHeight: -1, clientHeight: -1 };
      return;
    }
    const scrollTop = readAppScrollTop(node);
    // List offset inside the scroller. Stable while the person scrolls;
    // remeasure when content above the list changes the scroll height.
    hostTopRef.current =
      host.getBoundingClientRect().top -
      node.getBoundingClientRect().top +
      scrollTop;
    hostGeomRef.current = {
      scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight,
    };
  }, [hostRef]);

  const syncRange = useCallback(() => {
    const node = rootRef.current;
    if (!node) return;
    // Offsets are list-relative while scroll is root-relative. Use Lenis
    // live top when it owns the root — native scrollTop lags during coast.
    const scrollTop = readAppScrollTop(node);
    const geom = hostGeomRef.current;
    if (
      node.scrollHeight !== geom.scrollHeight ||
      node.clientHeight !== geom.clientHeight
    ) {
      measureHostTop();
    }
    const next = feedWindowRangeForScroll({
      offsets: offsetsRef.current.offsets,
      scrollTop: scrollTop - hostTopRef.current,
      viewportHeight: node.clientHeight,
      overscan: overscanRef.current,
    });
    setRangeState((prev) => {
      if (
        prev &&
        prev.start === next.start &&
        prev.end === next.end &&
        feedWindowKeysEqual(prev.keys, keysRef.current)
      ) {
        return prev;
      }
      // Spacer swap is about to replace rows. Hold the visible one.
      if (prev && !rangeCorrectionRef.current) {
        rangeCorrectionRef.current = true;
        rangeAnchorRef.current = captureVisibleFeedAnchor(
          node,
          anchorQueryRef.current
        );
        holdWindowCorrection(node, rangeReleaseRef);
      }
      return { ...next, keys: keysRef.current };
    });
  }, [measureHostTop]);

  // Scroll root detection. The host node can change without hostRef changing
  // identity, so a deps array would miss it. Once found, the scroller is kept
  // until the host moves or the viewport resizes.
  const rootHostRef = useRef<HTMLElement | null>(null);
  const rootStaleRef = useRef(false);
  useEffect(() => {
    const onResize = () => {
      rootStaleRef.current = true;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const host = hostRef.current;
    const known = rootRef.current;
    if (
      known &&
      host &&
      !rootStaleRef.current &&
      rootHostRef.current === host &&
      known.isConnected &&
      known.contains(host)
    ) {
      return;
    }
    rootStaleRef.current = false;
    rootHostRef.current = host;
    const detected = findFeedWindowScrollRoot(host);
    setRoot((prev) => {
      if (detected) return prev === detected ? prev : detected;
      // Overflow can read as hidden for a frame before the lock settles.
      // Keep the scroller that still owns this list.
      if (prev && prev.isConnected && host && prev.contains(host)) return prev;
      return prev === detected ? prev : detected;
    });
  });

  // Scroll + viewport-resize drive the range, rAF-coalesced. Overscan warm
  // also resyncs so the mounted band tightens once heights settle.
  useEffect(() => {
    if (!root) return undefined;
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        syncRange();
      });
    };
    root.addEventListener('scroll', schedule, { passive: true });
    const remeasure = () => {
      measureHostTop();
      schedule();
    };
    const observer = new ResizeObserver(remeasure);
    observer.observe(root);
    const host = hostRef.current;
    if (host) observer.observe(host);
    measureHostTop();
    syncRange();
    return () => {
      root.removeEventListener('scroll', schedule);
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [root, resolvedOverscan, syncRange, measureHostTop, hostRef]);

  const rowKeyByEl = useRef(new Map<Element, string>());
  const rowCallbacks = useRef(
    new Map<string, (el: HTMLElement | null) => void>()
  );
  const rowObserverRef = useRef<ResizeObserver | null>(null);
  const pendingMeasureAnchorRef = useRef<FeedScrollAnchor | null>(null);
  // Estimate changes (a repost resolving into a poll) resize spacers before
  // paint. Remember the visible row while the DOM still has the old spacers.
  const estimateAnchorRef = useRef<FeedScrollAnchor | null>(null);
  const estimateSnapshotRef = useRef(estimate);
  if (!feedWindowEstimatesEqual(estimateSnapshotRef.current, estimate)) {
    if (!pendingMeasureAnchorRef.current) {
      estimateAnchorRef.current = captureVisibleFeedAnchor(
        rootRef.current,
        anchorQueryRef.current
      );
      estimateCorrectionRef.current = true;
      holdWindowCorrection(rootRef.current, estimateReleaseRef);
    }
    estimateSnapshotRef.current = estimate;
  }

  // Row measurement. Observes from first render (pre-windowing) so the cache
  // is warm by the time the window engages.
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const key = rowKeyByEl.current.get(entry.target);
        if (!key) continue;
        const borderBox = Array.isArray(entry.borderBoxSize)
          ? entry.borderBoxSize[0]
          : undefined;
        const px = borderBox ? borderBox.blockSize : entry.contentRect.height;
        if (!cache.set(key, px)) continue;
        changed = true;
      }
      if (changed) {
        // One correction path: capture now, restore after spacers rebuild.
        // Do not also Lenis-shift here — that double-moves with restore.
        pendingMeasureAnchorRef.current ??= captureVisibleFeedAnchor(
          rootRef.current,
          anchorQueryRef.current
        );
        measureCorrectionRef.current = true;
        holdWindowCorrection(rootRef.current, measureReleaseRef);
        setOffsetsVersion((version) => version + 1);
      }
    });
    rowObserverRef.current = observer;
    for (const el of rowKeyByEl.current.keys()) observer.observe(el);
    return () => {
      rowObserverRef.current = null;
      observer.disconnect();
    };
  }, [cache]);

  // After a measurement-driven re-render, put the anchored row back at its
  // viewport offset, then re-derive the range from the fresh offsets.
  useLayoutEffect(() => {
    if (offsetsVersion === 0) return;
    const pending = pendingMeasureAnchorRef.current;
    pendingMeasureAnchorRef.current = null;
    if (pending)
      restoreFeedAnchor(rootRef.current, pending, anchorQueryRef.current);
    if (measureCorrectionRef.current) {
      measureCorrectionRef.current = false;
      releaseWindowCorrection(rootRef.current, measureReleaseRef);
    }
    syncRange();
  }, [offsetsVersion, syncRange]);

  useLayoutEffect(() => {
    const pending = estimateAnchorRef.current;
    const correcting = estimateCorrectionRef.current;
    estimateAnchorRef.current = null;
    estimateCorrectionRef.current = false;
    if (!correcting) return;
    if (pending)
      restoreFeedAnchor(rootRef.current, pending, anchorQueryRef.current);
    releaseWindowCorrection(rootRef.current, estimateReleaseRef);
  }, [offsets]);

  // Window edge moved. The spacer swap has landed; put the visible row back
  // before paint so loaded and preloaded batches don't hitch.
  useLayoutEffect(() => {
    const pending = rangeAnchorRef.current;
    const correcting = rangeCorrectionRef.current;
    rangeAnchorRef.current = null;
    rangeCorrectionRef.current = false;
    if (!correcting) return;
    if (pending)
      restoreFeedAnchor(rootRef.current, pending, anchorQueryRef.current);
    releaseWindowCorrection(rootRef.current, rangeReleaseRef);
  }, [rangeState]);

  // List mutations (append / prepend / re-rank / filter) shift offsets —
  // re-derive the range before paint from the untouched scroll position.
  useLayoutEffect(() => {
    measureHostTop();
    syncRange();
  }, [keys, measureHostTop, syncRange]);

  const revealRow = useCallback(
    (key: string) => {
      const index = keysRef.current.indexOf(key);
      const node = rootRef.current;
      const host = hostRef.current;
      if (index < 0 || !node || !host) return false;
      const rowOffset = offsetsRef.current.offsets[index] ?? 0;
      const rowEnd = offsetsRef.current.offsets[index + 1] ?? rowOffset;
      const liveTop = readAppScrollTop(node);
      measureHostTop();
      const hostTop = hostTopRef.current;
      const top = feedWindowScrollTopForRow({
        hostTop,
        rowOffset,
        rowSize: rowEnd - rowOffset,
        viewportHeight: node.clientHeight,
        maxScroll: Math.max(0, node.scrollHeight - node.clientHeight),
      });
      if (liveTop !== top) {
        node.scrollTop = top;
        adoptAppLenisScroll(node);
      }
      syncRange();
      return true;
    },
    [hostRef, measureHostTop, syncRange]
  );

  const registerRow = useCallback((key: string) => {
    let callback = rowCallbacks.current.get(key);
    if (!callback) {
      callback = (el: HTMLElement | null) => {
        const els = rowKeyByEl.current;
        if (el) {
          els.set(el, key);
          rowObserverRef.current?.observe(el);
        } else {
          for (const [node, nodeKey] of els) {
            if (nodeKey === key) {
              rowObserverRef.current?.unobserve(node);
              els.delete(node);
              break;
            }
          }
        }
      };
      rowCallbacks.current.set(key, callback);
    }
    return callback;
  }, []);

  // Drop callbacks for keys that left the list — session depth otherwise grows forever.
  useEffect(() => {
    const live = new Set(keys);
    for (const key of rowCallbacks.current.keys()) {
      if (!live.has(key)) rowCallbacks.current.delete(key);
    }
  }, [keys]);

  // The stored range keys lag one render behind a list mutation; translate
  // so the same rows stay mounted until the pre-paint resync lands.
  const baseRange =
    rangeState == null
      ? null
      : rangeState.keys === keys
        ? rangeState
        : translateFeedWindowRange(rangeState, rangeState.keys, keys);

  const windowed =
    enabled && root != null && baseRange != null && keys.length >= minCount;

  const pinnedIndex = pinnedKey != null ? keys.indexOf(pinnedKey) : -1;
  const slice =
    windowed && baseRange
      ? feedWindowRangeWithPinned(baseRange, pinnedIndex)
      : { start: 0, end: keys.length };

  useLayoutEffect(() => {
    onRangeChangeRef.current?.({
      start: slice.start,
      end: slice.end,
      blockCount: keys.length,
    });
  }, [slice.start, slice.end, keys.length]);

  return {
    windowed,
    start: slice.start,
    end: slice.end,
    topSpacer: windowed ? offsets.offsets[slice.start]! : 0,
    bottomSpacer: windowed ? offsets.total - offsets.offsets[slice.end]! : 0,
    registerRow,
    revealRow,
  };
}
