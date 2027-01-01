'use client';

import { useOsDockBack } from '@/components/providers/os-face-leave-provider';

/**
 * Dock Back for a detail opened from a catalog.
 * Delegates to the unified in-tab Back model (`useOsDockBack`):
 * pop one screen via `router.back()`, or use `fallbackHref` on a cold open.
 */
export function useCatalogDockBack(fallbackHref: string): () => void {
  return useOsDockBack(fallbackHref);
}
