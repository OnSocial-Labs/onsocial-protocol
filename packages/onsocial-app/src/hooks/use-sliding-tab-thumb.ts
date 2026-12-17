'use client';

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import { positionSlidingTabThumb } from '@/lib/sliding-tab-thumb';

type UseSlidingTabThumbOptions = {
  enabled?: boolean;
};

export type SlidingTabThumbRefs = {
  trackRef: RefObject<HTMLDivElement | null>;
  thumbRef: RefObject<HTMLSpanElement | null>;
  placeThumb: () => void;
};

/**
 * Chrome tab track — transparent rail, fill only on the thumb (reach,
 * notifications, wallet lists). Caller supplies `app-storage-mode` tabs.
 */
export function useSlidingTabThumb({
  enabled = true,
}: UseSlidingTabThumbOptions = {}): SlidingTabThumbRefs {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);

  const placeThumb = useCallback(() => {
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!track || !thumb) return;
    const active = track.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]'
    );
    if (!active) return;
    positionSlidingTabThumb(thumb, active);
  }, []);

  useLayoutEffect(() => {
    if (!enabled) return;
    placeThumb();
  });

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => placeThumb());
    observer.observe(track);
    return () => observer.disconnect();
  }, [enabled, placeThumb]);

  return { trackRef, thumbRef, placeThumb };
}