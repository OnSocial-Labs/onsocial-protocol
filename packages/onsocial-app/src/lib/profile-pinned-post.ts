import type { PostRow } from '@onsocial/sdk';
import { accountIdsEqual } from '@/lib/account-match';
import { isRepostRefType } from '@/lib/post-relation';

/** Trimmed non-empty `profile/pinnedPost`, otherwise `null`. */
export function profilePinnedPostFromExtra(
  extra: Record<string, string> | null | undefined
): string | null {
  const raw = extra?.pinnedPost;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed || null;
}

/**
 * Profile pin write value. Unpin stores `""` — never `null`, which the
 * profile builder would JSON-encode as the string `"null"`.
 */
export function profilePinnedPostWriteValue(
  postId: string | null | undefined
): string {
  return postId?.trim() ?? '';
}

/** Owner's personal root or quote — not a reply, repost, or guild row. */
export function isPinnableProfilePost(
  post: PostRow,
  accountId: string
): boolean {
  if (!accountIdsEqual(post.accountId, accountId)) return false;
  if (post.parentPath) return false;
  if (isRepostRefType(post.refType)) return false;
  if (post.groupId || post.isGroupContent) return false;
  return Boolean(post.postId?.trim());
}

export function findPinnableProfilePost(
  posts: readonly PostRow[],
  pinnedPostId: string | null,
  accountId: string
): PostRow | null {
  if (!pinnedPostId) return null;
  return (
    posts.find(
      (post) =>
        post.postId === pinnedPostId && isPinnableProfilePost(post, accountId)
    ) ?? null
  );
}

/**
 * Promote the pinned personal root to index 0 and drop later copies.
 * Missing or ineligible pins leave the chronological list unchanged.
 */
export function promotePinnedProfilePost(
  posts: readonly PostRow[],
  pinnedPostId: string | null,
  accountId: string,
  hydrated?: PostRow | null
): PostRow[] {
  const pinned =
    findPinnableProfilePost(posts, pinnedPostId, accountId) ??
    (hydrated &&
    pinnedPostId &&
    hydrated.postId === pinnedPostId &&
    isPinnableProfilePost(hydrated, accountId)
      ? hydrated
      : null);
  if (!pinned) return [...posts];
  const rest = posts.filter(
    (post) =>
      !(
        post.postId === pinned.postId &&
        accountIdsEqual(post.accountId, pinned.accountId)
      )
  );
  return [pinned, ...rest];
}

/** Keep a pinned root that a working-set trim would otherwise drop. */
export function retainPinnedProfilePost(
  surviving: readonly PostRow[],
  current: readonly PostRow[],
  pinnedPostId: string | null,
  accountId: string
): PostRow[] {
  const pinned = findPinnableProfilePost(current, pinnedPostId, accountId);
  if (!pinned) return [...surviving];
  if (
    surviving.some(
      (post) =>
        post.postId === pinned.postId &&
        accountIdsEqual(post.accountId, pinned.accountId)
    )
  ) {
    return [...surviving];
  }
  return [pinned, ...surviving];
}

export async function writeProfilePinnedPost(
  client: {
    profiles: {
      update: (
        profile: { pinnedPost: string },
        opts?: { wait?: boolean }
      ) => Promise<unknown>;
    };
  },
  postId: string | null
): Promise<void> {
  await client.profiles.update(
    { pinnedPost: profilePinnedPostWriteValue(postId) },
    { wait: true }
  );
}
