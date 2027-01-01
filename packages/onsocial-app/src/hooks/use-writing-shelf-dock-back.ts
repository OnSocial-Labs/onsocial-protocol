'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  useOsInAppHrefs,
  useOsInAppPop,
  useOsPreviousInAppHref,
} from '@/components/providers/os-face-leave-provider';
import { resolveWritingShelfLeaveHref } from '@/lib/overlay-routes';
import { navigateAppHref } from '@/lib/profile-place-open';

/**
 * Solid Writing dock Back.
 * Pops the previous screen via `router.back()` when it is the resolved shelf
 * parent (Collectibles / Drops / feed / face), and never returns to an article
 * under the shelf. Falls back to `resolveWritingShelfLeaveHref` otherwise.
 */
export function useWritingShelfDockBack(accountId: string): () => void {
  const router = useRouter();
  const trail = useOsInAppHrefs();
  const previousHref = useOsPreviousInAppHref();
  const popInApp = useOsInAppPop();
  const accountRef = useRef(accountId);

  useLayoutEffect(() => {
    accountRef.current = accountId;
  }, [accountId]);

  return useCallback(() => {
    const search = typeof window === 'undefined' ? '' : window.location.search;
    const target = resolveWritingShelfLeaveHref(
      accountRef.current,
      search,
      trail()
    );
    if (previousHref() === target && popInApp()) return;
    navigateAppHref(router, target);
  }, [popInApp, previousHref, router, trail]);
}
