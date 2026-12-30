'use client';

import { useLayoutEffect } from 'react';

let lockCount = 0;
let scrollContainer: HTMLElement | null = null;
let lockedScrollTop = 0;

export type ScrollLockContainerFinder = () => HTMLElement | null;

/**
 * Default: OnSocial app screen / portfolio / portal frame scrollers.
 * A covered feed column is the underlay to lock when the attribute lives on
 * that body. Skip only bodies nested under a covered host (parent match).
 */
export function findDefaultScrollLockContainer(): HTMLElement | null {
  const bodies = document.querySelectorAll<HTMLElement>('.os-app-screen-body');
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    // Overlay pages own their scroller — lock the screen behind them, never the
    // slide / glass.
    if (
      body.closest(
        '.os-slide-over, [data-os-slide-over="true"], .glass-sheet-root, .os-launcher-root'
      )
    ) {
      continue;
    }
    // Covered underlay on this body is the lock target. Nested under a covered
    // host (not this node) is an overlay scroller — skip it.
    if (body.parentElement?.closest('[data-feed-session="covered"]')) {
      continue;
    }
    return body;
  }

  return (
    document.querySelector<HTMLElement>('.portfolio-frame > .portfolio-page') ??
    document.querySelector<HTMLElement>('.portfolio-frame') ??
    document.querySelector<HTMLElement>('.frame')
  );
}

let findScrollContainer: ScrollLockContainerFinder =
  findDefaultScrollLockContainer;

/** Replace the element lookup used by {@link useScrollLock}. */
export function configureScrollLockContainerFinder(
  finder: ScrollLockContainerFinder
): void {
  findScrollContainer = finder;
}

function eventIsInsideOverlayScroller(event: Event) {
  for (const node of event.composedPath()) {
    if (!(node instanceof Element)) continue;
    return Boolean(
      node.closest(
        '.os-slide-over, [data-os-slide-over="true"], .glass-sheet-root, .os-launcher-root'
      )
    );
  }
  return false;
}

function blockScroll(event: Event) {
  // Overlay is often a child of the locked card (portfolio / OS host). Don't
  // cancel its own scroller — only the page behind it.
  if (eventIsInsideOverlayScroller(event)) {
    return;
  }
  event.preventDefault();
}

function applyScrollLock(container: HTMLElement): void {
  scrollContainer = container;
  lockedScrollTop = container.scrollTop;
  container.dataset.scrollLocked = 'true';
  container.addEventListener('wheel', blockScroll, { passive: false });
  container.addEventListener('touchmove', blockScroll, {
    passive: false,
  });
}

function scrollLockHeld(): boolean {
  return Boolean(
    scrollContainer?.isConnected &&
      scrollContainer.dataset.scrollLocked === 'true'
  );
}

function lockScrollContainer() {
  lockCount += 1;
  if (lockCount > 1 && scrollLockHeld()) {
    return;
  }

  const next = findScrollContainer();
  if (!next) {
    return;
  }
  if (scrollContainer && scrollContainer !== next) {
    scrollContainer.removeEventListener('wheel', blockScroll);
    scrollContainer.removeEventListener('touchmove', blockScroll);
    delete scrollContainer.dataset.scrollLocked;
  }
  applyScrollLock(next);
}

function unlockScrollContainer() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount > 0) {
    // A nested close can replace the locked scroller. Put the lock back
    // while a parent sheet still holds it.
    if (!scrollLockHeld()) {
      const next = findScrollContainer();
      if (next) applyScrollLock(next);
    }
    return;
  }

  if (!scrollContainer) {
    return;
  }

  scrollContainer.removeEventListener('wheel', blockScroll);
  scrollContainer.removeEventListener('touchmove', blockScroll);
  delete scrollContainer.dataset.scrollLocked;
  scrollContainer.scrollTop = lockedScrollTop;
  scrollContainer = null;
}

/** Block background scroll while sheets are open — no overflow toggle, no layout shift. */
export function useScrollLock(locked: boolean) {
  useLayoutEffect(() => {
    if (!locked) {
      return;
    }

    lockScrollContainer();
    return unlockScrollContainer;
  }, [locked]);
}
