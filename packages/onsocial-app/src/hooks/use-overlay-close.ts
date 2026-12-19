'use client';

import { useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useOsInAppPop } from '@/components/providers/os-face-leave-provider';
import {
  accountIdFromPath,
  parseOverlayPanelKey,
  portfolioPath,
} from '@/lib/overlay-routes';

/**
 * Standing close leaves to that person's portfolio. A history pop lands on
 * the network map, because face taps are their own history entries.
 */
export function standingCloseLeavesToFace(pathname: string): boolean {
  return parseOverlayPanelKey(pathname)?.startsWith('standing:') ?? false;
}

/** Portfolio account Standing closes onto — the person in the address. */
export function standingCloseAccountId(
  pathname: string,
  layoutAccountId: string
): string | null {
  if (!standingCloseLeavesToFace(pathname)) return null;
  return accountIdFromPath(pathname) ?? layoutAccountId;
}

/** Standing opened on the map should close onto the portfolio without revealing it. */
export function standingCloseSkipsReveal(
  pathname: string,
  layoutSegments: readonly string[]
): boolean {
  if (!standingCloseLeavesToFace(pathname)) return false;
  return layoutSegments.some((segment) => segment === 'network');
}

function standingPathToClose(
  nextPathname: string,
  browserPathname: string
): string | null {
  if (standingCloseLeavesToFace(browserPathname)) return browserPathname;
  if (standingCloseLeavesToFace(nextPathname)) return nextPathname;
  return null;
}

/**
 * A globe click (or any in-sheet link) already left for the map.
 * The sheet's leftover close must not replace that with the profile.
 */
export function overlayDismissShouldReplace(
  browserPathname: string,
  nextPathname: string
): boolean {
  const browserKey = parseOverlayPanelKey(browserPathname);
  const nextKey = parseOverlayPanelKey(nextPathname);
  if (browserKey === 'network' || nextKey === 'network') return false;
  return true;
}

function standingClosePathname(pathname: string): string {
  return (pathname.split(/[?#]/)[0] ?? pathname).replace(/\/$/, '') || pathname;
}

/** Face already under Standing — Next treats replace/Link to this href as a no-op. */
export function standingCloseLandedOnFace(
  pathname: string,
  standingAccountId: string
): boolean {
  const path = standingClosePathname(pathname);
  return (
    accountIdFromPath(path) === standingAccountId &&
    parseOverlayPanelKey(path) == null
  );
}

/**
 * After a Standing pop: stay if the face is up. Still on the list means the
 * pop missed, and replace onto that same face does not move the URL. The map
 * is a real route change, so replace can finish the leave.
 */
export function standingCloseSettleAction(
  pathname: string,
  standingAccountId: string
): 'done' | 'back' | 'replace' {
  if (standingCloseLandedOnFace(pathname, standingAccountId)) return 'done';
  if (standingCloseLeavesToFace(pathname)) return 'back';
  return 'replace';
}

const OVERLAY_POP_SETTLE_MS = 400;

/**
 * Dismiss a portfolio overlay drawer.
 * Pop when this sheet was opened in the tab, so the face underneath is the
 * same history entry the person was opened on. Replacing the sheet URL with
 * the face leaves that face in history twice, and the next Back stays put.
 * If the pop does not leave the overlay (no entry underneath), replace onto
 * the face — a leftover `/standing/...` URL with the sheet gone blocks the
 * next signal tap. In-sheet view switches still use `replace`.
 * Standing pops too: replace from the list onto the face already underneath
 * never updates the address, and the next Standing tap stays on that URL.
 */
export function useOverlayClose(accountId: string) {
  const router = useRouter();
  const pathname = usePathname();
  const popInApp = useOsInAppPop();

  return useCallback(() => {
    const browserPathname = window.location.pathname;
    if (!overlayDismissShouldReplace(browserPathname, pathname)) return;
    const standingPath = standingPathToClose(pathname, browserPathname);
    const standingAccountId = standingPath
      ? standingCloseAccountId(standingPath, accountId)
      : null;
    const face = portfolioPath(standingAccountId ?? accountId);
    const before = window.location.pathname;

    const replaceFace = () => {
      router.replace(face, { scroll: false });
    };

    const settleStandingClose = () => {
      const action = standingCloseSettleAction(
        window.location.pathname,
        standingAccountId ?? accountId
      );
      if (action === 'done') return;
      if (action === 'back') {
        window.history.back();
        return;
      }
      replaceFace();
    };

    if (standingAccountId) {
      if (!popInApp()) {
        replaceFace();
        const timer = window.setTimeout(() => {
          if (window.location.pathname === before) {
            window.history.back();
          }
        }, OVERLAY_POP_SETTLE_MS);
        window.addEventListener(
          'popstate',
          () => {
            window.clearTimeout(timer);
          },
          { once: true }
        );
        return;
      }
      const timer = window.setTimeout(
        settleStandingClose,
        OVERLAY_POP_SETTLE_MS
      );
      window.addEventListener(
        'popstate',
        () => {
          window.clearTimeout(timer);
          settleStandingClose();
        },
        { once: true }
      );
      return;
    }

    if (!popInApp()) {
      replaceFace();
      return;
    }
    const timer = window.setTimeout(() => {
      if (window.location.pathname === before) {
        replaceFace();
      }
    }, OVERLAY_POP_SETTLE_MS);
    window.addEventListener(
      'popstate',
      () => {
        window.clearTimeout(timer);
      },
      { once: true }
    );
  }, [accountId, pathname, popInApp, router]);
}
