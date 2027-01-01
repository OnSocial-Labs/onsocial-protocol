'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { ProfilePlaceFace } from '@/components/portfolio/profile-place-face';
import { useRequestDockReveal } from '@/contexts/dock-chrome-context';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import { getBrowserPath, subscribeBrowserPath } from '@/lib/browser-path';
import { SHEET_Z } from '@/lib/sheet-z';
import { markPortfolioOwner } from '@/lib/portfolio-owner-mark';
import { preloadOwnerPayoutMarks } from '@/lib/owner-payout-marks-cache';
import { abortProfilePlacePrefetch } from '@/lib/profile-place-prefetch';
import { fetchRallyRegistry } from '@/lib/rally-season';
import {
  cancelProfilePlaceOpen,
  closeProfilePlace,
  consumeCancelledProfilePlaceCommit,
  profileFaceAccountId,
  profilePlaceClickShouldOpen,
  profilePlaceLeftOpen,
  profilePlaceServerFaceReady,
  readCancelledProfilePlaceAccountId,
  readProfilePlace,
  requestProfilePlaceOpen,
  subscribeProfilePlace,
} from '@/lib/profile-place-open';

function isUnmodifiedPrimaryDomClick(event: MouseEvent): boolean {
  return (
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.button === 0
  );
}

function serverPlaceSnapshot(): null {
  return null;
}

function focusProfilePlaceHeading(): void {
  const heading = document.querySelector<HTMLElement>(
    '[data-profile-place="true"] .portfolio-name'
  );
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

/**
 * One in-app profile open: paint the seeded face on the tap, keep the
 * underlay mounted, then drop the cover when the server face is in the tree.
 * Hard loads never mount this cover.
 */
export function ProfilePlaceHost() {
  const pathname = usePathname();
  const router = useRouter();
  const knownAccount = useKnownWalletAccount();
  const requestDockReveal = useRequestDockReveal();
  const coverWasOpenRef = useRef(false);
  const originPathRef = useRef<string | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const place = useSyncExternalStore(
    subscribeProfilePlace,
    readProfilePlace,
    serverPlaceSnapshot
  );
  const isOpen = place != null;

  useLayoutEffect(() => {
    // Back can close the cover before Next commits the profile. The underlay
    // never stopped being the route, so its scroll root does not change and
    // the tucked dock would stay off screen.
    if (coverWasOpenRef.current && !isOpen) requestDockReveal();
    coverWasOpenRef.current = isOpen;
  }, [isOpen, requestDockReveal]);

  useEffect(() => {
    if (knownAccount) {
      preloadOwnerPayoutMarks(knownAccount);
      void fetchRallyRegistry();
    }
  }, [knownAccount]);

  useEffect(() => {
    if (place) markPortfolioOwner(`/@${place.accountId}`);
  }, [place]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!isUnmodifiedPrimaryDomClick(event)) return;
      const node = event.target;
      if (!(node instanceof Element)) return;
      const anchor = node.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href');
      if (!href || !profilePlaceClickShouldOpen(pathname, href)) return;
      if (anchor.closest('.protocol-face-pair-switch')) return;
      flushSync(() => {
        requestProfilePlaceOpen(href);
      });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [pathname]);

  useLayoutEffect(() => {
    if (!place) return;
    const maybeClose = () => {
      if (profilePlaceServerFaceReady(place.accountId)) closeProfilePlace();
    };
    maybeClose();
    const observer = new MutationObserver(maybeClose);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'data-account-not-found',
        'data-hero-layout',
        'data-avatar-mode',
        'data-has-banner',
        'data-mood',
        'data-face-media',
        'class',
      ],
    });
    document.addEventListener('load', maybeClose, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('load', maybeClose, true);
    };
  }, [place]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!isOpen || !layer || !host) return;
    const marked: {
      node: HTMLElement;
      inert: boolean;
      hidden: string | null;
    }[] = [];
    const hideNode = (node: HTMLElement) => {
      const already = marked.find((entry) => entry.node === node);
      if (!already) {
        marked.push({
          node,
          inert: node.inert,
          hidden: node.getAttribute('aria-hidden'),
        });
      }
      // Playwright's role queries ignore aria-hidden, not inert alone.
      node.inert = true;
      node.setAttribute('aria-hidden', 'true');
      // display:contents does not hide descendants from role queries.
      if (getComputedStyle(node).display === 'contents') {
        for (const child of Array.from(node.children)) {
          if (child instanceof HTMLElement) hideNode(child);
        }
      }
    };
    const hideCovered = () => {
      const faceZ = Number(getComputedStyle(layer).zIndex);
      for (const child of Array.from(host.children)) {
        if (!(child instanceof HTMLElement) || child === layer) continue;
        if (
          child.tagName === 'SCRIPT' ||
          child.tagName === 'STYLE' ||
          child.tagName === 'TEMPLATE' ||
          child.tagName === 'LINK' ||
          child.tagName === 'META' ||
          child.tagName === 'NEXTJS-PORTAL'
        ) {
          continue;
        }
        const overlayChild = child.matches(
          '[data-os-slide-over="true"], .glass-sheet-root, .os-launcher-root'
        );
        if (overlayChild) {
          const childZ = Number(getComputedStyle(child).zIndex);
          if (
            Number.isFinite(childZ) &&
            Number.isFinite(faceZ) &&
            childZ > faceZ
          ) {
            continue;
          }
        }
        hideNode(child);
      }
    };
    hideCovered();
    const observer = new MutationObserver(hideCovered);
    observer.observe(host, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const entry of marked) {
        entry.node.inert = entry.inert;
        if (entry.hidden == null) entry.node.removeAttribute('aria-hidden');
        else entry.node.setAttribute('aria-hidden', entry.hidden);
      }
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!place) return;
    focusProfilePlaceHeading();
  }, [place]);

  useEffect(() => {
    if (!place) return;
    const onPop = () => {
      const nextId = profileFaceAccountId(window.location.pathname);
      if (nextId === place.accountId) return;
      const mountedId = profileFaceAccountId(pathname);
      if (nextId && nextId !== mountedId) {
        abortProfilePlacePrefetch(place.accountId);
        requestProfilePlaceOpen(`/@${nextId}`, undefined, {
          pushCoverSeat: false,
        });
        return;
      }
      cancelProfilePlaceOpen();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [pathname, place]);

  useLayoutEffect(() => {
    const rewindCancelledCommit = (landedPath: string) => {
      const cancelled = consumeCancelledProfilePlaceCommit(landedPath);
      if (!cancelled) return;
      // Defense-in-depth: if an already-in-flight App Router transition landed
      // on a profile the user backed out of before commit, rewind immediately.
      if (
        typeof window !== 'undefined' &&
        profileFaceAccountId(window.location.pathname) === cancelled.accountId
      ) {
        router.back();
        return;
      }
      router.replace(cancelled.originHref, { scroll: false });
    };
    rewindCancelledCommit(pathname);
    // Cover seats update the address bar before Next's pathname. A late
    // commit can paint that profile while usePathname is still the origin.
    return subscribeBrowserPath(() => {
      const cancelledId = readCancelledProfilePlaceAccountId();
      if (!cancelledId) return;
      const livePath = window.location.pathname;
      if (
        profileFaceAccountId(livePath) !== cancelledId &&
        profileFaceAccountId(getBrowserPath()) !== cancelledId
      ) {
        return;
      }
      rewindCancelledCommit(
        profileFaceAccountId(livePath) === cancelledId
          ? livePath
          : getBrowserPath()
      );
    });
  }, [pathname, router]);

  useEffect(() => {
    if (!place) {
      originPathRef.current = null;
      return;
    }
    if (originPathRef.current == null) {
      originPathRef.current = pathname;
    }
    if (
      !profilePlaceLeftOpen({
        originPath: originPathRef.current,
        pathname,
        accountId: place.accountId,
      })
    ) {
      return;
    }
    closeProfilePlace();
    markPortfolioOwner(pathname);
  }, [pathname, place]);

  if (!place) return null;

  return (
    <div
      ref={layerRef}
      className="profile-place-layer"
      data-profile-place="true"
      aria-label="Profile"
      style={{ zIndex: SHEET_Z.overlayHost }}
    >
      <ProfilePlaceFace key={place.accountId} seed={place.seed} />
    </div>
  );
}
