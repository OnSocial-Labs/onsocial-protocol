'use client';

import { useLayoutEffect, useRef } from 'react';

const SHEET_SELECTOR =
  '.glass-sheet-root:not([data-sheet-leaving]):not(.post-thread-sheet-parked)';
const ACTIONS_SELECTOR =
  '.glass-sheet-footer, .os-sheet-footer, .os-sheet-actions';
const WRITE_DOCK_SELECTOR = '.os-write-dock';
const SURFACE_SELECTOR =
  '.glass-sheet-root, .os-write-dock, .portfolio-face-preview-bar, .os-app-screen-footer, .os-launcher-sheet, .portfolio-summon-dock';
const LIFT_SELECTOR =
  '.portfolio-face-preview-bar, .os-app-screen-footer, .os-launcher-sheet';
const CLEARANCE_VAR = '--app-tx-toast-sheet-clearance';
const GAP = 12;

type Rect = { top: number; bottom: number; height: number };

/**
 * Bottom offset that keeps the toast above sheet actions it would cover,
 * and above a short sheet whose header and close it would cover.
 */
export function toastSheetClearance(input: {
  viewportHeight: number;
  laneBottom: number;
  toastHeight: number;
  actions: Rect[];
  /** The keyboard can raise this one above mid-screen. */
  dock?: Rect | null;
  panel?: Rect | null;
  header?: Rect | null;
  /** Preview bars, screen footers, and the launcher sheet. */
  lifts?: Rect[];
}): number {
  const { viewportHeight, laneBottom, toastHeight, panel } = input;
  const toastBottom = viewportHeight - laneBottom;
  const toastTop = toastBottom - toastHeight;
  let clearance = 0;
  for (const rect of input.actions) {
    if (rect.height <= 0 || rect.top < viewportHeight / 2) continue;
    if (rect.top >= toastBottom + GAP || rect.bottom <= toastTop) continue;
    clearance = Math.max(clearance, viewportHeight - rect.top);
  }
  const { dock } = input;
  if (dock && dock.height > 0 && dock.top < toastBottom + GAP) {
    if (dock.bottom > toastTop) {
      clearance = Math.max(clearance, viewportHeight - dock.top);
    }
  }
  for (const rect of input.lifts ?? []) {
    if (rect.height <= 0) continue;
    if (rect.top >= toastBottom + GAP || rect.bottom <= toastTop) continue;
    clearance = Math.max(clearance, viewportHeight - rect.top);
  }
  if (panel && panel.height > 0) {
    const liftedTop =
      clearance > 0 ? viewportHeight - clearance - GAP - toastHeight : toastTop;
    const roomAbove = panel.top - GAP - toastHeight;
    const overlaps = liftedTop < panel.bottom && toastBottom > panel.top;
    if (overlaps && roomAbove >= 0) {
      clearance = Math.max(clearance, viewportHeight - panel.top);
    }
  }
  return Math.ceil(clearance);
}

function topSheet(): HTMLElement | null {
  let top: HTMLElement | null = null;
  let topZ = Number.NEGATIVE_INFINITY;
  for (const el of document.querySelectorAll<HTMLElement>(SHEET_SELECTOR)) {
    const z = Number.parseFloat(el.style.zIndex || getComputedStyle(el).zIndex);
    const value = Number.isFinite(z) ? z : 0;
    if (value >= topZ) {
      topZ = value;
      top = el;
    }
  }
  return top;
}

/** The reply box on the top surface, unless a sheet covers it. */
function frontWriteDock(): HTMLElement | null {
  for (const dock of document.querySelectorAll<HTMLElement>(
    WRITE_DOCK_SELECTOR
  )) {
    const box = dock.getBoundingClientRect();
    if (box.height <= 0 || box.top >= window.innerHeight) continue;
    const hit = document
      .elementsFromPoint(
        box.left + box.width / 2,
        Math.min(box.top + box.height / 2, window.innerHeight - 1)
      )
      .find((el) => !el.closest('.app-tx-toast-anchor'));
    if (hit && dock.contains(hit)) return dock;
  }
  return null;
}

function touchesSheet(record: MutationRecord): boolean {
  const target = record.target;
  if (target instanceof Element && target.closest(SURFACE_SELECTOR)) {
    return true;
  }
  for (const node of [...record.addedNodes, ...record.removedNodes]) {
    if (
      node instanceof Element &&
      (node.matches(SURFACE_SELECTOR) || node.querySelector(SURFACE_SELECTOR))
    ) {
      return true;
    }
  }
  return false;
}

/** Lifts a visible toast clear of the top sheet's actions and the reply box. */
export function useToastSheetClearance(active: boolean) {
  const anchorRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (
      !active ||
      !anchor?.style ||
      typeof MutationObserver === 'undefined' ||
      typeof document.querySelectorAll !== 'function' ||
      !document.body
    ) {
      return;
    }
    let frame = 0;
    let watched: HTMLElement | null = null;
    let watchedDock: HTMLElement | null = null;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const sizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(schedule);

    const measure = () => {
      frame = 0;
      anchor.style.removeProperty(CLEARANCE_VAR);
      const sheet = topSheet();
      const panel =
        sheet?.querySelector<HTMLElement>('.glass-sheet-panel') ?? null;
      const dock = frontWriteDock();
      if (panel !== watched || dock !== watchedDock) {
        sizes?.disconnect();
        watched = panel;
        watchedDock = dock;
        if (panel) sizes?.observe(panel);
        if (dock) sizes?.observe(dock);
      }
      const lifts = Array.from(
        document.querySelectorAll<HTMLElement>(LIFT_SELECTOR),
        (el) => el.getBoundingClientRect()
      ).filter((rect) => rect.height > 0 && rect.bottom > 0);
      if (!sheet && !dock && lifts.length === 0) return;
      const actions = sheet
        ? Array.from(
            sheet.querySelectorAll<HTMLElement>(ACTIONS_SELECTOR),
            (el) => el.getBoundingClientRect()
          )
        : [];

      const dockHidden = Boolean(
        document.querySelector('.portfolio-summon-dock.is-scroll-hidden')
      );
      anchor.classList.toggle('is-dock-hidden', dockHidden && !dock);
      const clearance = toastSheetClearance({
        viewportHeight: window.innerHeight,
        laneBottom: Number.parseFloat(getComputedStyle(anchor).bottom) || 0,
        toastHeight: anchor.offsetHeight,
        actions,
        dock: dock?.getBoundingClientRect(),
        panel: panel?.getBoundingClientRect(),
        lifts,
      });
      if (clearance > 0) {
        anchor.style.setProperty(CLEARANCE_VAR, `${clearance}px`);
      }
    };

    measure();
    const observer = new MutationObserver((records) => {
      if (records.some(touchesSheet)) schedule();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-sheet-leaving', 'data-sheet-top'],
    });
    document.addEventListener('animationend', schedule, true);
    document.addEventListener('transitionend', schedule, true);
    // Hug drawers keep their actions in the scrolling body.
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);

    return () => {
      observer.disconnect();
      sizes?.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('animationend', schedule, true);
      document.removeEventListener('transitionend', schedule, true);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      anchor.style.removeProperty(CLEARANCE_VAR);
      anchor.classList.remove('is-dock-hidden');
    };
  }, [active]);

  return anchorRef;
}
