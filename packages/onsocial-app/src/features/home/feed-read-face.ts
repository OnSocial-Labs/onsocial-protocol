import type { PostRow } from '@onsocial/sdk';
import type { CollectionView } from '@/features/scarces/collections-data';
import { collectionPath } from '@/lib/app-routes';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';

/** Book body for a feed Read. The stack owns the screen, so the card cannot pass a React node. */
export type FeedReadBook = {
  title: string;
  cover: string | null;
  coverSvg: string | null;
  collectionId: string;
  creatorId: string | null;
  sourcePostPath: string | null;
  readables: CollectionView['readables'];
  bookPdf: CollectionView['bookPdf'];
  writingFormat: CollectionView['writingFormat'];
};

/** More by / covers list for a catalog or shelf Read. Feed card opens omit this. */
export type FeedReadList = {
  coverHint: WritingArticleCoverHint | null;
  articles: readonly PostRow[];
  coverHints: Record<string, WritingArticleCoverHint>;
};

/** Writing-shelf extras — list plus underlay close on byline Writing. */
export type FeedReadShelf = FeedReadList;

/** Snapshot the feed reader paints. `holding` is the shell before the essay resolves. */
export type FeedReadFace = {
  post: PostRow;
  /** Essay whose body is shown. The footer stays on `post`. */
  body: PostRow;
  holding: boolean;
  documentTitle: string | null;
  book: FeedReadBook | null;
  /** Present when opened from the Writing shelf (byline Writing closes onto it). */
  shelf?: FeedReadShelf | null;
  /**
   * Discover catalog (and similar): More by / writing footer without treating
   * Writing as the page underneath.
   */
  list?: FeedReadList | null;
};

/** Resume a drop-backed shell only while that card's reader is still open. */
export function feedReadResumeDue(input: {
  articleOpen: boolean;
  feedReadLive: boolean;
  awaitingMeta: boolean;
}): boolean {
  return (input.articleOpen || input.feedReadLive) && input.awaitingMeta;
}

/**
 * A fetch that resolves after Back must not open the reader again.
 * The local fallback (no stack) still applies its own ticket.
 */
export function feedReadLateResultApplies(input: {
  ticket: number;
  currentTicket: number;
  stackOwned: boolean;
  openKey: string | null;
  postKey: string;
}): boolean {
  if (input.ticket !== input.currentTicket) return false;
  if (!input.stackOwned) return true;
  return input.openKey === input.postKey;
}

/** A feed Read stays on the page that opened it. A drop Read uses the collection. */
export function readPlaceHref(input: {
  historyHref: string | null;
  collectionId: string;
}): string {
  const stay = input.historyHref?.trim();
  if (stay) return stay;
  return collectionPath(input.collectionId);
}

/**
 * History seats above a matched Read that must pop so that Read is top again
 * (Open post → Read more, or any place covering the same essay Read).
 */
export function feedReadPromoteHistorySteps(
  stackLength: number,
  matchIndex: number
): number {
  if (matchIndex < 0 || matchIndex >= stackLength) return 0;
  return stackLength - 1 - matchIndex;
}
