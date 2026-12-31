'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useOsInAppPop } from '@/components/providers/os-face-leave-provider';
import { navigateAppHref } from '@/lib/profile-place-open';
import {
  loadOsInAppTrail,
  previousOsInAppHref,
  restoreOsInAppTrail,
} from '@/lib/os-in-app-trail';

/**
 * Dock Back for a detail opened from a catalog.
 * In this tab, pop the screen that opened it. A cold open uses the parent.
 */
export function useCatalogDockBack(fallbackHref: string): () => void {
  const router = useRouter();
  const popInApp = useOsInAppPop();
  const fallbackRef = useRef(fallbackHref);

  useLayoutEffect(() => {
    fallbackRef.current = fallbackHref;
  }, [fallbackHref]);

  return useCallback(() => {
    if (popInApp()) return;
    // The trail can still name the catalog after a remount even when the
    // in-memory depth has not caught up. Pop that screen instead of the parent.
    if (typeof window !== 'undefined') {
      const live = `${window.location.pathname}${window.location.search}`;
      const trail = restoreOsInAppTrail(loadOsInAppTrail(), live);
      if (previousOsInAppHref(trail)) {
        router.back();
        return;
      }
    }
    const href = fallbackRef.current.trim();
    if (href) navigateAppHref(router, href);
  }, [popInApp, router]);
}
