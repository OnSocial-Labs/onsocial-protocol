import { getAppLenis } from '@/lib/app-lenis-registry';

export type JumpFeedToNewestOptions = {
  onComplete?: () => void;
};

/**
 * Land on the newest edge immediately. Catch-up (new posts / new root) should
 * reveal the head — not animate through the timeline the reader already saw.
 */
export function jumpFeedToNewest(
  root: HTMLElement | null | undefined,
  options: JumpFeedToNewestOptions = {}
): void {
  if (!root) {
    options.onComplete?.();
    return;
  }
  const lenis = getAppLenis(root);
  if (lenis) {
    lenis.scrollTo(0, { immediate: true, force: true });
  } else {
    root.scrollTop = 0;
  }
  options.onComplete?.();
}
