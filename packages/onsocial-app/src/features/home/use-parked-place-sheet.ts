'use client';

import { useLayoutEffect } from 'react';

/**
 * Parked place sheet (profile / series hop): drop input and let the page
 * under it own wheel + touch scroll. Posts already did this; drops must too
 * or a fixed full-bleed sheet keeps stealing the gesture after pe-none.
 */
export function useParkedPlaceSheet(
  parked: boolean,
  hostRef: { readonly current: HTMLElement | null }
): void {
  useLayoutEffect(() => {
    if (!parked) return;
    let hushed = false;
    let sheetRoot: HTMLElement | null = null;
    const hush = (node: HTMLMediaElement) => {
      if (node.paused || node.ended) return;
      node.pause();
    };
    const quiet = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLMediaElement)) return;
      hush(target);
      window.setTimeout(() => hush(target), 0);
    };
    const allowScroll = (event: Event) => {
      const target = event.target;
      if (!(sheetRoot instanceof HTMLElement) || !(target instanceof Node)) {
        return;
      }
      if (!sheetRoot.contains(target)) return;
      event.stopPropagation();
    };
    const apply = () => {
      const host = hostRef.current;
      const root = host?.closest('.glass-sheet-root');
      if (!(root instanceof HTMLElement)) return;
      sheetRoot = root;
      root.setAttribute('aria-hidden', 'true');
      root.inert = true;
      if (hushed) return;
      hushed = true;
      root.querySelectorAll('video, audio').forEach((node) => {
        if (!(node instanceof HTMLMediaElement)) return;
        hush(node);
        window.setTimeout(() => hush(node), 0);
      });
      root.addEventListener('play', quiet, true);
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true });
    window.addEventListener('wheel', allowScroll, true);
    window.addEventListener('touchmove', allowScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('wheel', allowScroll, true);
      window.removeEventListener('touchmove', allowScroll, true);
      const root = sheetRoot;
      if (root instanceof HTMLElement) {
        root.removeEventListener('play', quiet, true);
        root.removeAttribute('aria-hidden');
        root.inert = false;
      }
    };
  }, [hostRef, parked]);
}
