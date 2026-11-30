'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  useOsInAppBeginPop,
  useOsInAppHrefs,
} from '@/components/providers/os-face-leave-provider';
import {
  peekVaultPlaceHold,
  portfolioVaultLeaveHref,
  vaultBackPopsHeldDrop,
} from '@/features/collectibles/collectibles-vault-leave';

/**
 * Portfolio vault dock Back.
 * Leaves to the previous screen in this tab’s trail (Drops, Home, the
 * Collectibles drawer, another face). Cold open uses the drawer fallback.
 * Pushes the trail href — does not rely on history.back() after a vault
 * clearPlaceLayer that may have left the vault under itself.
 */
export function usePortfolioVaultDockBack(
  accountId: string | null | undefined,
  fallbackHref: string
): () => void {
  const router = useRouter();
  const trail = useOsInAppHrefs();
  const beginPop = useOsInAppBeginPop();
  const accountRef = useRef(accountId);
  const fallbackRef = useRef(fallbackHref);

  useLayoutEffect(() => {
    accountRef.current = accountId;
    fallbackRef.current = fallbackHref;
  }, [accountId, fallbackHref]);

  return useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      vaultBackPopsHeldDrop(peekVaultPlaceHold(), window.location.pathname)
    ) {
      beginPop();
      router.back();
      return;
    }
    const href = portfolioVaultLeaveHref(
      accountRef.current,
      trail(),
      fallbackRef.current
    );
    if (!href) return;
    beginPop();
    router.push(href);
  }, [beginPop, router, trail]);
}
