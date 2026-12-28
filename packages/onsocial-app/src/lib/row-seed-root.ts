import type { PostRow } from '@onsocial/sdk';

/**
 * What a background refetch of a feed-row open may say about the painted
 * root. The row itself stays on screen either way.
 */
export type ThreadRootRevision = 'edited' | 'deleted';

type SeedPage = {
  /**
   * Set by the SSR loaders, including when the reply page failed.
   * A feed-row seed (`seedEmbeddedThread` / `seedGuildThread`) omits it.
   */
  directRepliesResolved?: boolean;
  root?: Pick<PostRow, 'accountId' | 'postId' | 'groupId'> | null;
};

/**
 * A sheet opened from a tapped row. Permalink / SSR pages always set
 * `directRepliesResolved`, so they keep today's root swap.
 */
export function isFeedRowSeed(
  initial: SeedPage | null | undefined
): initial is SeedPage {
  return initial != null && typeof initial.directRepliesResolved !== 'boolean';
}

/**
 * Solid enough to skip the sheet settle cover on first paint.
 * Thin Talked about parent shells (`blockHeight` 0 + empty body) are not —
 * keep settle until soft-fill so the sheet does not flash blank.
 */
export function isSolidThreadRootSeed(
  root: Pick<PostRow, 'value' | 'blockHeight'> | null | undefined
): boolean {
  if (!root) return false;
  if (heightOf(root.blockHeight) <= 0 && !String(root.value ?? '').trim()) {
    return false;
  }
  return true;
}

const FILLABLE_ROOT_FIELDS = [
  'channel',
  'kind',
  'audiences',
  'receiptId',
  'parentPath',
  'parentAuthor',
  'parentType',
  'refPath',
  'refAuthor',
  'refType',
  'rootPath',
  'rootAuthor',
  'actorId',
  'authorName',
  'authorAvatar',
  'groupName',
] as const satisfies readonly (keyof PostRow)[];

/**
 * Keep the painted row and add the fields it was opened without. Returns
 * the same object when nothing is missing.
 */
export function fillThreadRootSeed(painted: PostRow, full: PostRow): PostRow {
  let next: PostRow | null = null;
  const set = <K extends keyof PostRow>(key: K, value: PostRow[K]) => {
    next ??= { ...painted };
    next[key] = value;
  };
  for (const key of FILLABLE_ROOT_FIELDS) {
    const value = full[key];
    if (painted[key] == null && value != null && value !== '') {
      set(key, value);
    }
  }
  if (heightOf(painted.blockHeight) <= 0 && heightOf(full.blockHeight) > 0) {
    set('blockHeight', full.blockHeight);
    set('blockTimestamp', full.blockTimestamp);
  }
  return next ?? painted;
}

/** A reopened thread keeps the tapped row unless that row is a shell. */
export function reopenedThreadRoot(
  tapped: PostRow | null | undefined,
  saved: PostRow
): PostRow {
  if (!tapped || !isSolidThreadRootSeed(tapped)) return saved;
  return fillThreadRootSeed(tapped, saved);
}

/**
 * Background feed-row refresh may keep the painted OP (revision only).
 * Thin Talked about shells are not solid — soft-fill the fetched root.
 * After soft-fill, `paintedRoot` is solid so later reconciles keep it.
 */
export function shouldKeepFeedRowRoot(input: {
  background: boolean;
  seedMatches: boolean;
  seedRoot: Pick<PostRow, 'value' | 'blockHeight'> | null | undefined;
  paintedRoot?: Pick<PostRow, 'value' | 'blockHeight'> | null | undefined;
}): boolean {
  if (!input.background || !input.seedMatches || !input.seedRoot) return false;
  return (
    isSolidThreadRootSeed(input.seedRoot) ||
    isSolidThreadRootSeed(input.paintedRoot)
  );
}

/**
 * Personal `postsCurrent` requires `isGroupContent: false`. A guild row
 * opened in that pane (photo, audio, article) misses that filter. An empty
 * personal read is not a tombstone for it — the group query is.
 */
export function paintedRootQueryKind(
  root: { groupId?: string | null; isGroupContent?: boolean } | null | undefined
): 'personal' | 'group' {
  if (!root) return 'personal';
  if (root.isGroupContent === true) return 'group';
  if (root.groupId?.trim()) return 'group';
  return 'personal';
}

/** The seed is the post this sheet is showing, not a stale open. */
export function feedRowSeedMatches(
  initial: SeedPage | null | undefined,
  ref: { author: string; postId: string; groupId?: string | null }
): boolean {
  if (!isFeedRowSeed(initial) || !initial.root) return false;
  if (initial.root.accountId !== ref.author) return false;
  if (initial.root.postId !== ref.postId) return false;
  if (
    ref.groupId != null &&
    ref.groupId !== '' &&
    (initial.root.groupId ?? '') !== ref.groupId
  ) {
    return false;
  }
  return true;
}

function heightOf(value: number | string | null | undefined): number {
  const height = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(height) ? height : 0;
}

/**
 * Compare a painted feed row with a resolved `postsCurrent` read.
 *
 * A tombstone deletes the `posts_current` row (`operation: "remove"`), so
 * the query comes back empty. That is Deleted only for a row the indexer
 * already wrote (`blockHeight > 0`). An optimistic composer row uses
 * `blockHeight: 0`; an empty read there is "not indexed yet", not a delete.
 * A thrown fetch must not be passed in — callers leave the label alone.
 *
 * A later block, or the same block with a different receipt, is Edited.
 * The painted row's text stays; the label is the only change.
 */
export function rowSeedRevision(
  painted: { blockHeight: number | string; receiptId?: string | null },
  fetched: {
    blockHeight: number | string;
    receiptId?: string | null;
  } | null
): ThreadRootRevision | null {
  if (heightOf(painted.blockHeight) <= 0) return null;
  if (!fetched) return 'deleted';
  const paintedHeight = heightOf(painted.blockHeight);
  const fetchedHeight = heightOf(fetched.blockHeight);
  if (fetchedHeight > paintedHeight) return 'edited';
  const paintedReceipt = painted.receiptId?.trim() ?? '';
  const fetchedReceipt = fetched.receiptId?.trim() ?? '';
  if (
    paintedReceipt &&
    fetchedReceipt &&
    paintedReceipt !== fetchedReceipt &&
    fetchedHeight >= paintedHeight
  ) {
    return 'edited';
  }
  return null;
}

export function threadRootRevisionLabel(
  revision: ThreadRootRevision | null | undefined
): 'Edited' | 'Deleted' | null {
  if (revision === 'edited') return 'Edited';
  if (revision === 'deleted') return 'Deleted';
  return null;
}
