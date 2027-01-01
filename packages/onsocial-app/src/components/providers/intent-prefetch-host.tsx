'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createAppCache } from '@/lib/app-cache';
import {
  createIntentPrefetchSession,
  noteDocumentLeftEntry,
  readDocumentEntryPathname,
  type IntentPrefetchKind,
} from '@/lib/intent-prefetch';
import { prefetchPortfolioHref } from '@/components/portfolio/account-place-link';
import { portfolioSwipeOpensPage } from '@/lib/portfolio-feed-reveal';
import { isPlaceLayerHref } from '@/lib/post-routes';
import { onPressIntent } from '@/lib/press-intent';
import {
  prefetchProfilePlaceHref,
  prefetchProfilePlacePinsHref,
} from '@/lib/profile-place-prefetch';
import {
  isProfilePlaceOpenHref,
  profileFaceAccountId,
} from '@/lib/profile-place-open';
import { peekPublicProfileFace } from '@/lib/public-profile-face-seed';

const PROFILE_HOVER_INTENT_MS = 100;
const IDLE_FACE_WARM_BUDGET = 2;

const warmedProfilePins = createAppCache<true>({
  name: 'intent-warmed-profile-pins',
  max: 128,
});

function connectionSavesData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } })
    .connection;
  return Boolean(conn?.saveData);
}

function linkFromTarget(target: EventTarget | null): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target === '_blank' || anchor.hasAttribute('download'))
    return null;
  return anchor;
}

/** True when the pointer moved into the link, not between its children. */
function pointerEnteredLink(event: PointerEvent): HTMLAnchorElement | null {
  const anchor = linkFromTarget(event.target);
  if (!anchor) return null;
  const from = event.relatedTarget;
  if (from instanceof Node && anchor.contains(from)) return null;
  return anchor;
}

function keyboardFocus(event: FocusEvent, anchor: HTMLAnchorElement): boolean {
  if (anchor.matches(':focus-visible')) return true;
  return (
    event.target instanceof Element && event.target.matches(':focus-visible')
  );
}

/**
 * Prefetch on pointer enter, touch, and keyboard focus for every app link.
 * Viewport idle prefetch stays as it is; this does not prefetch on render
 * or while a scroll is moving links under the pointer.
 */
export function IntentPrefetchHost() {
  const router = useRouter();
  const pathname = usePathname();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    const entry = readDocumentEntryPathname();
    if (entry && pathname && pathname !== entry) noteDocumentLeftEntry();
  }, [pathname]);

  useEffect(() => {
    const session = createIntentPrefetchSession((href) => {
      // Posts, quotes, and Drops open over this screen from their own chunks.
      if (isPlaceLayerHref(href)) return;
      if (portfolioSwipeOpensPage(href)) {
        prefetchPortfolioHref(
          routerRef.current.prefetch as (
            href: string,
            options?: { kind: 'full' }
          ) => void,
          href
        );
        if (isProfilePlaceOpenHref(href)) prefetchProfilePlaceHref(href);
        return;
      }
      routerRef.current.prefetch(href);
    });

    const request = (
      anchor: HTMLAnchorElement,
      kind: IntentPrefetchKind,
      keyboard: boolean
    ) => {
      const href = anchor.getAttribute('href');
      if (!href) return;
      session.request({
        href,
        base: window.location.href,
        current: `${window.location.pathname}${window.location.search}`,
        kind,
        now: performance.now(),
        keyboard,
      });
    };

    const onScroll = () => {
      session.noteScroll(performance.now());
    };
    let hoverTimer = 0;
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const anchor = pointerEnteredLink(event);
      if (!anchor) return;
      window.clearTimeout(hoverTimer);
      if (!portfolioSwipeOpensPage(anchor.getAttribute('href'))) {
        request(anchor, 'pointerenter', false);
        return;
      }
      // A full profile payload waits for a resting hover.
      hoverTimer = window.setTimeout(() => {
        if (anchor.isConnected && anchor.matches(':hover')) {
          request(anchor, 'pointerenter', false);
        }
      }, PROFILE_HOVER_INTENT_MS);
    };
    let cancelPress = () => {};
    const onTouchStart = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      const anchor = linkFromTarget(event.target);
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (event.pointerType !== 'touch') {
        if (href && isProfilePlaceOpenHref(href)) {
          prefetchProfilePlaceHref(href);
          request(anchor, 'touchstart', false);
        }
        return;
      }
      cancelPress();
      cancelPress = onPressIntent(event, () => {
        if (href && isProfilePlaceOpenHref(href)) {
          prefetchProfilePlaceHref(href);
        }
        request(anchor, 'touchstart', false);
      });
    };
    const onFocusIn = (event: FocusEvent) => {
      const anchor = linkFromTarget(event.target);
      if (!anchor) return;
      request(anchor, 'focus', keyboardFocus(event, anchor));
    };

    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerdown', onTouchStart, true);
    document.addEventListener('focusin', onFocusIn, true);

    const idleFaceTimers: Array<() => void> = [];
    let idleFaceWarmed = 0;
    const scheduleIdleFaceWarm = (href: string, accountId: string) => {
      if (idleFaceWarmed >= IDLE_FACE_WARM_BUDGET || connectionSavesData()) {
        return;
      }
      if (peekPublicProfileFace(accountId)?.aboutKnown) return;
      idleFaceWarmed += 1;
      const run = () => {
        if (peekPublicProfileFace(accountId)?.aboutKnown) return;
        prefetchProfilePlaceHref(href);
      };
      if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(run, { timeout: 1_500 });
        idleFaceTimers.push(() => window.cancelIdleCallback(id));
      } else {
        const id = window.setTimeout(run, 300);
        idleFaceTimers.push(() => window.clearTimeout(id));
      }
    };
    const pinObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const anchor = entry.target;
          if (!(anchor instanceof HTMLAnchorElement)) continue;
          const href = anchor.getAttribute('href');
          if (!href || !isProfilePlaceOpenHref(href)) continue;
          const accountId = profileFaceAccountId(href);
          if (!accountId || warmedProfilePins.has(accountId)) continue;
          warmedProfilePins.set(accountId, true);
          if (!peekPublicProfileFace(accountId)?.pinsKnown) {
            prefetchProfilePlacePinsHref(href);
          }
          scheduleIdleFaceWarm(href, accountId);
        }
      },
      { rootMargin: '80px 0px', threshold: 0.01 }
    );
    const watchProfileLinks = (root: ParentNode) => {
      root.querySelectorAll('a[href^="/@"]').forEach((node) => {
        pinObserver.observe(node);
      });
    };
    watchProfileLinks(document);
    const linkWatcher = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node instanceof HTMLAnchorElement) {
            if (node.matches('a[href^="/@"]')) pinObserver.observe(node);
            return;
          }
          watchProfileLinks(node);
        });
      }
    });
    linkWatcher.observe(document.body, { childList: true, subtree: true });

    return () => {
      cancelPress();
      window.clearTimeout(hoverTimer);
      for (const cancel of idleFaceTimers) cancel();
      pinObserver.disconnect();
      linkWatcher.disconnect();
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerdown', onTouchStart, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);

  return null;
}
