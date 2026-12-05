'use client';

import { POST_EMBED_PREFETCH_ROOT_MARGIN } from '@/features/scarces/scarce-embed-ledger';

/**
 * The feed scrolls inside `.os-app-screen-body`. A viewport IntersectionObserver
 * clips at that box, so rootMargin never sees a card that is still below the
 * fold. Root the prefetch on the scroller the card actually moves in.
 */
export function postEmbedScrollRoot(node: HTMLElement): Element | null {
  let parent = node.parentElement;
  while (parent) {
    const overflowY = getComputedStyle(parent).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
    parent = parent.parentElement;
  }
  return null;
}

export function observePostEmbedPrefetch(
  node: HTMLElement,
  onEnter: () => void,
  rootMargin: string = POST_EMBED_PREFETCH_ROOT_MARGIN
): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    const timer = window.setTimeout(onEnter, 0);
    return () => window.clearTimeout(timer);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onEnter();
        observer.disconnect();
      }
    },
    {
      root: postEmbedScrollRoot(node),
      rootMargin,
      threshold: 0.01,
    }
  );
  observer.observe(node);
  return () => observer.disconnect();
}
