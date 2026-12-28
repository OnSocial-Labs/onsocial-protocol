import type { HomeFeedLens } from '@/features/home/home-feed-lens';

/**
 * Cold open — request the feed this browser expects before the wallet
 * finishes restoring. Skipped when the server already painted that feed
 * or a saved list is on screen.
 */
export function shouldRequestSpeculativeFeedPage(input: {
  restoredSession: unknown;
  hasFocus: boolean;
  seededKey: string | null;
  expectedKey: string;
}): boolean {
  return (
    input.restoredSession == null &&
    !input.hasFocus &&
    input.seededKey !== input.expectedKey
  );
}

/** Reuse the early page only for the exact feed the settled wallet opens. */
export function shouldAdoptSpeculativeFeedPage(input: {
  earlyKey: string | null;
  sessionKey: string;
  hasFocus: boolean;
}): boolean {
  return (
    input.earlyKey != null &&
    !input.hasFocus &&
    input.earlyKey === input.sessionKey
  );
}

/**
 * A full page load seeds the public page. An in-app flight seeds only
 * when no saved list is marked, so a return skips the fetch and a first
 * open still paints. A focused URL skips the seed either way, and so does
 * a signed-in browser that opens Pulse or Saved.
 */
export function shouldSeedHomeFeedPage(input: {
  rscHeader: string | null;
  hasFocus: boolean;
  hasSavedList: boolean;
  lens?: HomeFeedLens;
}): boolean {
  if (input.hasFocus) return false;
  if (input.lens != null && input.lens !== 'global') return false;
  if (input.rscHeader === '1' && input.hasSavedList) return false;
  return true;
}
