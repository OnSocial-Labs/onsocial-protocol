'use client';

import { useLayoutEffect, type RefObject } from 'react';
import { useDockLayer } from '@/lib/dock-layer';

const OCCUPIED_VAR = '--os-summon-dock-occupied';

/**
 * Publish the live summon dock height onto the host `.os-app-screen` so feed
 * body padding can keep a constant air gap above the dock as it folds/expands.
 * Does not move the dock — scroller clearance only.
 */
export function useSummonDockOccupiedHeight(
  dockRef: RefObject<HTMLElement | null>,
  enabled: boolean
): void {
  useDockLayer(dockRef, enabled);
  useLayoutEffect(() => {
    if (!enabled) return;
    const dock = dockRef.current;
    if (!dock) return;
    const screen = dock.closest<HTMLElement>('.os-app-screen');
    /* Portfolio card host may be `.app-surface` without `.os-app-screen`. */
    const host = dock.parentElement;

    let published: string | null = null;
    const sync = () => {
      const dockRect = dock.getBoundingClientRect();
      /* The page chevron is positioned above the dock box. Count it so the
         reserved band reaches the top of that control. */
      let top = dockRect.top;
      for (const node of dock.querySelectorAll<HTMLElement>('*')) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        if (rect.top < top) top = rect.top;
      }
      const height = Math.ceil(dockRect.bottom - top);
      const value = `${Math.max(0, height)}px`;
      /* ResizeObserver also fires when the box did not change. Rewriting the
         variable restyles the scroller, which jiggles a list mid-scroll. */
      if (value === published) return;
      published = value;
      dock.style.setProperty(OCCUPIED_VAR, value);
      screen?.style.setProperty(OCCUPIED_VAR, value);
      if (host && host !== screen) {
        host.style.setProperty(OCCUPIED_VAR, value);
      }
      /* Keep the last height on the document so the next screen, including
         the network loading shell, reserves the same dock before it measures. */
      document.documentElement.style.setProperty(OCCUPIED_VAR, value);
    };

    sync();
    const resizeObserver = new ResizeObserver(sync);
    resizeObserver.observe(dock);
    return () => {
      resizeObserver.disconnect();
      dock.style.removeProperty(OCCUPIED_VAR);
      screen?.style.removeProperty(OCCUPIED_VAR);
      if (host && host !== screen) {
        host.style.removeProperty(OCCUPIED_VAR);
      }
    };
  }, [dockRef, enabled]);
}
