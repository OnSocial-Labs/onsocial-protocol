'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';
import {
  CATALOG_ANCHOR_QUERY,
  captureVisibleFeedAnchor,
  feedRowAnchorTopInRoot,
  restoreFeedAnchor,
  type FeedScrollAnchor,
} from '@/features/home/home-feed-scroll-anchor';
import {
  applyCatalogPlacePersist,
  peekPlaceMemory,
} from '@/lib/catalog-place-memory';
import {
  applyListScrollRestore,
  createListScrollMemory,
  scrollLineOnLeave,
  scrollTopToPersist,
  type ListScrollMemory,
} from '@/lib/list-scroll-restore';
import { getAppLenis } from '@/lib/app-lenis-registry';

const RESTORE_FRAMES = 90;
/** Lenis eases for about 1.5s after a wheel or drag. Follow that coast. */
const SCROLL_GESTURE_MS = 1800;

type PlaceScrollMemory = ListScrollMemory & {
  /** Prefer id land; scrollTop is fallback while the row is off-window. */
  pendingAnchor: FeedScrollAnchor | null;
};

function createPlaceScrollMemory(placeKey: string): PlaceScrollMemory {
  const saved = peekPlaceMemory(placeKey);
  const base = createListScrollMemory(saved?.top ?? 0);
  const pendingAnchor =
    saved?.anchorKey != null && saved.anchorKey
      ? {
          key: saved.anchorKey,
          top: saved.anchorTop,
          scrollTop: saved.top > 0 ? saved.top : undefined,
        }
      : null;
  return { ...base, pendingAnchor };
}

function resetPlaceScrollMemory(
  memory: PlaceScrollMemory,
  placeKey: string
): void {
  const next = createPlaceScrollMemory(placeKey);
  memory.pending = next.pending;
  memory.landed = next.landed;
  memory.userAdjusted = next.userAdjusted;
  memory.pendingAnchor = next.pendingAnchor;
}

/**
 * Put a catalog scroller back on the row this tab left.
 * Prefers `data-catalog-key` (instant land, no ease). scrollTop is fallback.
 */
export function usePlaceScroll(
  placeKey: string,
  scrollRootRef: RefObject<HTMLElement | null>,
  revision: unknown
): void {
  const memoryRef = useRef<PlaceScrollMemory>(
    createPlaceScrollMemory(placeKey)
  );
  const keyRef = useRef(placeKey);

  useLayoutEffect(() => {
    if (keyRef.current === placeKey) return;
    // The scroller may already show the next catalog. Keep the line we had.
    persistPlace(keyRef.current, null, memoryRef.current);
    keyRef.current = placeKey;
    resetPlaceScrollMemory(memoryRef.current, placeKey);
  }, [placeKey]);

  useLayoutEffect(() => {
    const node = scrollRootRef.current;
    const memory = memoryRef.current;
    return () => {
      persistPlace(keyRef.current, node, memory);
    };
  }, [scrollRootRef]);

  useLayoutEffect(() => {
    const node = scrollRootRef.current;
    if (!(node instanceof HTMLElement)) return undefined;

    let frames = 0;
    let raf = 0;
    const attempt = () => {
      const memory = memoryRef.current;
      if (!memory || memory.userAdjusted) return;

      const anchor = memory.pendingAnchor;
      if (anchor) {
        if (restoreFeedAnchor(node, anchor, CATALOG_ANCHOR_QUERY)) {
          memory.pendingAnchor = null;
          memory.pending = null;
          memory.landed = node.scrollTop;
          delete node.dataset.osScrollRestore;
          return;
        }
        // Row not mounted yet — optional pixel fallback while pages load.
        if (memory.pending != null && memory.pending > 0) {
          applyListScrollRestore(node, memory.pending);
        }
        if (frames++ < RESTORE_FRAMES) {
          raf = requestAnimationFrame(attempt);
        }
        return;
      }

      const pending = memory.pending;
      if (pending == null) return;
      if (applyListScrollRestore(node, pending)) {
        memory.pending = null;
        memory.landed = node.scrollTop;
        return;
      }
      if (frames++ < RESTORE_FRAMES) {
        raf = requestAnimationFrame(attempt);
      }
    };
    attempt();

    let coastUntil = 0;
    let holdLine = false;
    const writeLine = () => {
      const memory = memoryRef.current;
      if (!memory) return;
      memory.userAdjusted = true;
      memory.pending = null;
      memory.pendingAnchor = null;
      memory.landed = node.scrollTop;
      delete node.dataset.osScrollRestore;
    };
    const beginCoast = () => {
      holdLine = false;
      coastUntil = performance.now() + SCROLL_GESTURE_MS;
      writeLine();
    };
    const hold = () => {
      holdLine = true;
      coastUntil = 0;
      writeLine();
    };
    const remember = (event: Event) => {
      if (holdLine && !event.isTrusted) return;
      const coasting = performance.now() < coastUntil;
      if (!event.isTrusted && !coasting) return;
      writeLine();
    };
    node.addEventListener('wheel', beginCoast, { passive: true });
    node.addEventListener('touchmove', beginCoast, { passive: true });
    node.addEventListener('pointerdown', hold);
    node.addEventListener('keydown', beginCoast);
    node.addEventListener('scroll', remember, { passive: true });

    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      node.removeEventListener('wheel', beginCoast);
      node.removeEventListener('touchmove', beginCoast);
      node.removeEventListener('pointerdown', hold);
      node.removeEventListener('keydown', beginCoast);
      node.removeEventListener('scroll', remember);
    };
  }, [revision, scrollRootRef, placeKey]);
}

function persistPlace(
  key: string,
  node: HTMLElement | null,
  memory: PlaceScrollMemory
): void {
  const live = node?.scrollTop ?? 0;
  const lenisTop = node ? (getAppLenis(node)?.scroll ?? 0) : 0;
  const line = memory.userAdjusted
    ? memory.landed
    : scrollLineOnLeave(Math.max(live, lenisTop), memory.landed);
  const top = scrollTopToPersist(memory, line);
  const prev = peekPlaceMemory(key);
  const noted =
    prev?.anchorKey != null && prev.anchorKey
      ? { key: prev.anchorKey, top: prev.anchorTop }
      : null;
  const notedMountedTop =
    noted && node
      ? feedRowAnchorTopInRoot(node, noted.key, CATALOG_ANCHOR_QUERY)
      : null;
  const visible =
    !noted && node
      ? captureVisibleFeedAnchor(node, CATALOG_ANCHOR_QUERY)
      : null;
  applyCatalogPlacePersist(key, {
    top,
    noted,
    notedMountedTop,
    visible: visible
      ? { key: visible.key, top: visible.top }
      : null,
  });
}
