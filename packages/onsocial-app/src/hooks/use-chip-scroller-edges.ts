'use client';

import { useCallback, useEffect, useState } from 'react';

export type ChipScrollerEdges = {
  start: boolean;
  end: boolean;
};

/** Horizontal chip rails hide the scrollbar, so overflow needs an edge fade. */
export function chipScrollerEdges(el: {
  scrollWidth: number;
  clientWidth: number;
  scrollLeft: number;
}): ChipScrollerEdges {
  const overflow = el.scrollWidth - el.clientWidth > 1;
  if (!overflow) return { start: false, end: false };
  return {
    start: el.scrollLeft > 1,
    end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
  };
}

/**
 * `scrollLeft` that centres a chip the scroller cuts off, or null when the
 * chip is already in full view. Rects are viewport boxes.
 */
export function chipRevealScrollLeft(
  scroller: { left: number; right: number; scrollLeft: number },
  chip: { left: number; right: number }
): number | null {
  if (chip.left >= scroller.left - 1 && chip.right <= scroller.right + 1) {
    return null;
  }
  const view = scroller.right - scroller.left;
  const chipCenter = chip.left - scroller.left + (chip.right - chip.left) / 2;
  return Math.max(0, Math.round(scroller.scrollLeft + chipCenter - view / 2));
}

/**
 * Tracks whether a chip scroller has hidden chips on the start or end edge.
 * `active` stays false for wrapping browse chips.
 */
export function useChipScrollerEdges(active: boolean) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState<ChipScrollerEdges>({
    start: false,
    end: false,
  });

  const setScrollerNode = useCallback((next: HTMLDivElement | null) => {
    setNode((prev) => (prev === next ? prev : next));
  }, []);

  useEffect(() => {
    if (!active || !node) return;

    const sync = () => {
      const next = chipScrollerEdges(node);
      setEdges((prev) =>
        prev.start === next.start && prev.end === next.end ? prev : next
      );
    };

    sync();
    node.addEventListener('scroll', sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    const mutations = new MutationObserver(() => {
      sync();
      for (const child of node.children) observer.observe(child);
    });
    mutations.observe(node, { childList: true });

    return () => {
      node.removeEventListener('scroll', sync);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [active, node]);

  return { setScrollerNode, edges };
}
