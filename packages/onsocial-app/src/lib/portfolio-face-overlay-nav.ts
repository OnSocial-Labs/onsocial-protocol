import { pushBrowserUrl } from '@/lib/sync-browser-url-query';

/**
 * Face About / Writing: paint the sheet from the address bar on the tap,
 * then let Next land the overlay on that same history entry.
 * `replace` keeps the tap as one entry, so Back returns to the face.
 */
export function openPortfolioFaceOverlay(
  href: string,
  navigate: (href: string) => void
) {
  if (typeof window === 'undefined') {
    navigate(href);
    return;
  }

  pushBrowserUrl(href);
  navigate(href);
}
