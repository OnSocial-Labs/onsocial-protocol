'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useOsInAppBeginPop } from '@/components/providers/os-face-leave-provider';

/**
 * Portfolio vault dock Back.
 * One history step when this tab opened the vault (the drop, Market, Home).
 * A cold open uses the parent fallback (this face’s Collectibles drawer).
 */
export function usePortfolioVaultDockBack(
  _accountId: string | null | undefined,
  fallbackHref: string
): () => void {
  const router = useRouter();
  const beginPop = useOsInAppBeginPop();
  const fallbackRef = useRef(fallbackHref);

  useLayoutEffect(() => {
    fallbackRef.current = fallbackHref;
  }, [fallbackHref]);

  return useCallback(() => {
    if (beginPop()) {
      router.back();
      return;
    }
    const href = fallbackRef.current.trim();
    if (href) router.push(href);
  }, [beginPop, router]);
}
