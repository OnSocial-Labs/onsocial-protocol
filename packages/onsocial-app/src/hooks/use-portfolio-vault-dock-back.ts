'use client';

import { useOsDockBack } from '@/components/providers/os-face-leave-provider';

/**
 * Portfolio vault dock Back.
 * Delegates to the unified in-tab Back model (`useOsDockBack`):
 * pop one screen via `router.back()`, or use `fallbackHref` on a cold open.
 */
export function usePortfolioVaultDockBack(
  _accountId: string | null | undefined,
  fallbackHref: string
): () => void {
  return useOsDockBack(fallbackHref);
}
