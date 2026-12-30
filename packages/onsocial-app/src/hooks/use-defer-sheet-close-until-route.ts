'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { noteGlassSheetHistoryLeave } from '@onsocial/ui';
import { osAppNavPathname } from '@/lib/os-apps';

/** Keep a sheet up until Next paints the destination route under it. */
export const SHEET_NAV_CLOSE_TIMEOUT_MS = 4_000;

export function pathnameMatchesNavTarget(
  pathname: string | null,
  targetPath: string
): boolean {
  const current = osAppNavPathname(pathname ?? '');
  return current === targetPath || current.startsWith(`${targetPath}/`);
}

/**
 * Defer `onClose` until `pathname` matches a pending app-route target.
 * Use when the sheet covers the viewport and navigation is `router.push`.
 */
export function useDeferSheetCloseUntilRoute({
  sheetOpen,
  pathname,
  onClose,
}: {
  sheetOpen: boolean;
  pathname: string | null;
  onClose: () => void;
}) {
  const pendingRef = useRef<string | null>(null);

  const cancelPending = useCallback(() => {
    pendingRef.current = null;
  }, []);

  const closeSheet = useCallback(() => {
    pendingRef.current = null;
    onClose();
  }, [onClose]);

  const deferCloseUntilRoute = useCallback(
    (targetPath: string): boolean => {
      if (pathnameMatchesNavTarget(pathname, targetPath)) {
        closeSheet();
        return false;
      }
      pendingRef.current = targetPath;
      return true;
    },
    [pathname, closeSheet]
  );

  const navigateThenDeferClose = useCallback(
    (href: string, push: (href: string) => void) => {
      noteGlassSheetHistoryLeave();
      push(href);
      deferCloseUntilRoute(osAppNavPathname(href));
    },
    [deferCloseUntilRoute]
  );

  useLayoutEffect(() => {
    const target = pendingRef.current;
    if (!target || !sheetOpen) {
      return;
    }
    if (pathnameMatchesNavTarget(pathname, target)) {
      closeSheet();
    }
  }, [pathname, sheetOpen, closeSheet]);

  useEffect(() => {
    if (!sheetOpen || !pendingRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!pendingRef.current) {
        return;
      }
      closeSheet();
    }, SHEET_NAV_CLOSE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [sheetOpen, pathname, closeSheet]);

  return {
    cancelPending,
    closeSheet,
    deferCloseUntilRoute,
    navigateThenDeferClose,
  };
}
