/**
 * Shared empty / status voice across App.
 *
 * Catalog status uses `CatalogStatusLine` (one short sentence, no icon).
 * Chrome pages use `OsAppChromePageStatus`. True empties keep the existing
 * trees + optional `OsEmptyAction`. No third empty layout, no decorative
 * empty glyph.
 */
export const emptyCopy = {
  noMatches: 'No matches.',
  noMatchesForFilters: 'No matches for these filters.',
  lookingForMatches: 'Looking for matches…',
  nothingHereYet: 'Nothing here yet.',
  nothingMovingYet: 'Nothing moving yet.',
  /** Quiet seat under a Moving section head when that strip has no rows. */
  stripQuiet: 'Quiet for now.',
  youreOffline: "You're offline.",
  couldntSearch: "Couldn't search.",
  someResultsDidntLoad: "Some results didn't load.",
  /** Cold / missing post thread or quotes root. */
  postNotFound: 'Post not found yet.',
  /** Profile drawer — first page of a tab failed. */
  couldntLoadPosts: "Couldn't load posts.",
  couldntLoadReplies: "Couldn't load replies.",
  couldntLoadMoreReplies: "Couldn't load more replies.",
  couldntLoadReposts: "Couldn't load reposts.",
  couldntLoadMedia: "Couldn't load media.",
  /** Cold thread load failure (personal or guild). */
  couldntLoadPost: "Couldn't load this post.",
  /** Quotes / reposts reach page failure. */
  couldntLoadQuotes: "Couldn't load quotes.",
  /** Post reach — Quotes tab has no rows yet. */
  noQuotesYet: 'No quotes yet.',
  /** Post reach — Reposts tab has no rows yet. */
  noRepostsYet: 'No reposts yet.',
  /**
   * Focus-reply under-header land can pad below the reply so it can sit on
   * the shared seat — label that pad so it does not read as a blank bug.
   */
  /** In-flow Market hint when the live board is empty but sales remain. */
  noActiveListingsSalesBelow: 'No active listings — recent sales below.',
  nothingListedYet:
    'Nothing listed yet. List a scarce from a post, or sell one you own under Yours.',
} as const;

/** Prefer the shared offline line when the browser reports no network. */
export function emptyCopyWhenOffline(fallback: string): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return emptyCopy.youreOffline;
  }
  return fallback;
}
