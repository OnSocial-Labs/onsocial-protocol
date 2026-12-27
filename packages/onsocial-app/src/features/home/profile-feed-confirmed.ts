import type { PostRow } from '@onsocial/sdk';
import {
  insertOptimisticFeedPost,
  shouldPrependOptimisticFeedPost,
} from '@/features/home/personal-feed-list';
import { listBufferedPersonalPostsConfirmed } from '@/features/scarces/drop-compose-host';
import { accountIdsEqual } from '@/lib/account-match';
import { postKey } from '@/lib/post-display';
import { isRepostRefType } from '@/lib/post-relation';
import {
  filterDeletedPersonalPosts,
  isPersonalPostDeleted,
} from '@/features/home/personal-post-delete';

/** Author root or quote for this profile Posts tab — not a reply, repost, or guild row. */
export function isProfilePostsTabConfirmedPost(
  post: PostRow,
  accountId: string
): boolean {
  if (!accountIdsEqual(post.accountId, accountId)) return false;
  if (post.parentPath) return false;
  if (isRepostRefType(post.refType)) return false;
  return shouldPrependOptimisticFeedPost(post);
}

export function applyConfirmedPersonalPostToProfileFeed(
  posts: readonly PostRow[],
  post: PostRow,
  accountId: string
): PostRow[] {
  if (isPersonalPostDeleted(post)) return filterDeletedPersonalPosts(posts);
  if (!isProfilePostsTabConfirmedPost(post, accountId)) return [...posts];
  return insertOptimisticFeedPost(posts, post);
}

export function replayBufferedPersonalPostsOnProfileFeed(
  posts: readonly PostRow[],
  buffered: readonly PostRow[],
  accountId: string
): PostRow[] {
  let next = [...posts];
  for (let index = buffered.length - 1; index >= 0; index -= 1) {
    const post = buffered[index];
    if (!post) continue;
    next = applyConfirmedPersonalPostToProfileFeed(next, post, accountId);
  }
  return next;
}

/** Keep freshly confirmed roots/quotes when the portfolio seed replaces the list. */
export function mergeProfileFeedReadySeed(
  current: readonly PostRow[],
  seedPosts: readonly PostRow[],
  accountId: string
): PostRow[] {
  const buffered = listBufferedPersonalPostsConfirmed();
  const bufferedKeys = new Set(buffered.map(postKey));
  const extras = current.filter(
    (post) =>
      bufferedKeys.has(postKey(post)) &&
      isProfilePostsTabConfirmedPost(post, accountId)
  );
  const seen = new Set(extras.map(postKey));
  const pending = [
    ...extras,
    ...buffered.filter((post) => !seen.has(postKey(post))),
  ];
  return filterDeletedPersonalPosts(
    replayBufferedPersonalPostsOnProfileFeed(seedPosts, pending, accountId)
  );
}
