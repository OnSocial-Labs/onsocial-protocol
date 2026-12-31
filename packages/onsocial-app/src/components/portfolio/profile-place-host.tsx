'use client';

import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { ProfilePlaceFace } from '@/components/portfolio/profile-place-face';
import { SHEET_Z } from '@/lib/sheet-z';
import { markPortfolioOwner } from '@/lib/portfolio-owner-mark';
import { portfolioSwipeOpensPage } from '@/lib/portfolio-feed-reveal';
import { preloadOwnerPayoutMarks } from '@/lib/owner-payout-marks-cache';
import {
  closeProfilePlace,
  isProfilePlaceOpenHref,
  profileFaceAccountId,
  readProfilePlace,
  requestProfilePlaceOpen,
  subscribeProfilePlace,
} from '@/lib/profile-place-open';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';

function serverFaceReady(accountId: string): boolean {
  const frames = document.querySelectorAll<HTMLElement>(
    `.portfolio-frame[data-page-account="${CSS.escape(accountId)}"]`
  );
  for (const frame of frames) {
    if (frame.closest('[data-profile-place="true"]')) continue;
    if (frame.querySelector('.portfolio-identity')) return true;
  }
  return Boolean(
    document.querySelector(
      '[data-account-not-found], .account-not-found-screen'
    )
  );
}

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

/**
 * One in-app profile open: paint the seeded face on the tap, keep the
 * underlay mounted, then drop the cover when the server face is in the tree.
 * Hard loads never mount this cover.
 */
export function ProfilePlaceHost() {
  const pathname = usePathname();
  const knownAccount = useKnownWalletAccount();
  const place = useSyncExternalStore(
    subscribeProfilePlace,
    readProfilePlace,
    serverPlaceSnapshot
  );

  useEffect(() => {
    if (knownAccount) preloadOwnerPayoutMarks(knownAccount);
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
      if (!href || !isProfilePlaceOpenHref(href)) return;
      const accountId = profileFaceAccountId(href);
      if (!accountId) return;
      if (
        portfolioSwipeOpensPage(pathname) &&
        profileFaceAccountId(pathname) === accountId
      ) {
        return;
      }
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
      if (serverFaceReady(place.accountId)) closeProfilePlace();
    };
    maybeClose();
    const observer = new MutationObserver(maybeClose);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [place]);

  useEffect(() => {
    if (!place) return;
    const onPop = () => closeProfilePlace();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [place]);

  useEffect(() => {
    if (!place) return;
    const faceId = profileFaceAccountId(pathname);
    if (faceId === place.accountId) return;
    if (pathname.startsWith('/@')) return;
    closeProfilePlace();
    markPortfolioOwner(pathname);
  }, [pathname, place]);

  if (!place) return null;

  return (
    <div
      className="profile-place-layer"
      data-profile-place="true"
      style={{ zIndex: SHEET_Z.overlayHost }}
    >
      <ProfilePlaceFace seed={place.seed} />
    </div>
  );
}
