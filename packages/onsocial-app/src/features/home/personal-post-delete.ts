import type { PostRow, PostScarceEmbed } from '@onsocial/sdk';
import type { PostScarceEmbedStatus } from '@/features/scarces/use-post-scarce-embed';
import {
  isArticlePost,
  parseArticleSnapshot,
} from '@/lib/article-post-payload';
import { createAppCache } from '@/lib/app-cache';
import { postKey } from '@/lib/post-display';
import { postValueHasScarceMarker } from '@/features/home/personal-post-delete-verify';

export const THIS_POST_WAS_DELETED = 'This post was deleted';

export const THIS_ARTICLE_WAS_DELETED = 'This article was deleted';

export const DELETE_POST_CONFIRM_TITLE = 'Delete this post?';

export const DELETE_POST_CONFIRM_BODY =
  'This removes the post from feeds and profiles.';

export const DELETE_GROUP_POST_CONFIRM_BODY =
  'This removes the post from the guild, feeds and profiles.';

export function removeGroupPostConfirmTitle(authorLabel: string): string {
  return `Remove ${authorLabel}'s post?`;
}

export function removeGroupPostConfirmBody(authorLabel: string): string {
  return `This removes the post from the guild and frees ${authorLabel}'s storage allowance. It can't be undone.`;
}

export const REMOVE_GROUP_POST_FAILED = 'Could not remove this post.';

export const DELETE_POST_FAILED = 'Could not delete this post.';

export const DELETE_ARTICLE_CONFIRM_TITLE = 'Delete this article?';

export const DELETE_ARTICLE_CONFIRM_BODY =
  'This removes the article from your writing shelf, feeds and profile.';

export const DELETE_ARTICLE_FAILED = 'Could not delete this article.';

const PERSONAL_POST_DELETED = 'onsocial:personal-post-deleted';
const PERSONAL_POST_DELETE_FAILED = 'onsocial:personal-post-delete-failed';

const deletedPersonalPosts = createAppCache<PostRow>({
  name: 'personal-post-deleted',
  max: 48,
  viewer: true,
});

const deleteFailureByKey = createAppCache<string>({
  name: 'personal-post-delete-failed',
  max: 24,
  viewer: true,
});

export type PersonalPostDeleteDetail = {
  post: PostRow;
};

/** Author-owned guild posts and replies. Articles stay on the personal path. */
export function isGroupDeletablePost(
  post: Pick<PostRow, 'groupId' | 'value'>
): boolean {
  if (!post.groupId?.trim()) return false;
  return !isArticlePost(post);
}

/** Personal `post/{id}` roots and replies — not guild rows or writing articles. */
export function isPersonalDeletablePost(
  post: Pick<PostRow, 'groupId' | 'value'>,
  opts?: { allowArticles?: boolean }
): boolean {
  if (post.groupId?.trim()) return false;
  if (isArticlePost(post)) {
    return Boolean(opts?.allowArticles) && isPersonalDeletableArticle(post);
  }
  return true;
}

/**
 * Personal writing articles the author may delete. Collection pins, books,
 * and issues stay blocked; scarce checks still run at eligibility and submit.
 */
export function isPersonalDeletableArticle(
  post: Pick<PostRow, 'groupId' | 'value'>
): boolean {
  if (post.groupId?.trim()) return false;
  if (!isArticlePost(post)) return false;
  if (parseArticleSnapshot(post.value)?.collectionId) return false;
  return true;
}

/**
 * Fail-closed: Delete stays hidden until the scarce check settles clean,
 * and whenever the post carries a collection/token embed or any Scarce.
 */
export function personalPostDeleteEligible(input: {
  isSelf: boolean;
  isConnected: boolean;
  post: Pick<PostRow, 'groupId' | 'value'>;
  scarceStatus: PostScarceEmbedStatus;
  scarceEmbedStatus: PostScarceEmbed['status'] | null | undefined;
  scarceTokenId?: string | null;
  scarceCollectionId?: string | null;
  /** Default off so ordinary post Delete stays unchanged. */
  allowArticles?: boolean;
  /** Hold shell, book, or issue reader — never offer article Delete. */
  articleDeleteBlocked?: boolean;
}): boolean {
  if (!input.isSelf || !input.isConnected) return false;
  if (input.articleDeleteBlocked) return false;
  if (
    !isPersonalDeletablePost(input.post, {
      allowArticles: input.allowArticles,
    }) &&
    !isGroupDeletablePost(input.post)
  ) {
    return false;
  }
  if (postValueHasScarceMarker(input.post.value)) return false;
  if (input.scarceStatus !== 'ready') return false;
  if (input.scarceEmbedStatus !== 'none') return false;
  if (input.scarceTokenId?.trim() || input.scarceCollectionId?.trim()) {
    return false;
  }
  return true;
}

export function isPersonalPostDeleted(
  post: Pick<PostRow, 'accountId' | 'postId'>
): boolean {
  return deletedPersonalPosts.has(postKey(post as PostRow));
}

export function filterDeletedPersonalPosts(
  posts: readonly PostRow[]
): PostRow[] {
  return posts.filter((post) => !isPersonalPostDeleted(post));
}

export function rememberDeletedPersonalPost(post: PostRow): void {
  deletedPersonalPosts.set(postKey(post), post);
  deleteFailureByKey.delete(postKey(post));
}

export function forgetDeletedPersonalPost(post: PostRow): void {
  deletedPersonalPosts.delete(postKey(post));
}

export function peekDeletedPersonalPost(
  post: Pick<PostRow, 'accountId' | 'postId'>
): PostRow | undefined {
  return deletedPersonalPosts.peek(postKey(post as PostRow));
}

export function rememberPersonalPostDeleteFailure(
  post: PostRow,
  message = DELETE_POST_FAILED
): void {
  deleteFailureByKey.set(postKey(post), message);
}

export function clearPersonalPostDeleteFailure(
  post: Pick<PostRow, 'accountId' | 'postId'>
): void {
  deleteFailureByKey.delete(postKey(post as PostRow));
}

export function peekPersonalPostDeleteFailure(
  post: Pick<PostRow, 'accountId' | 'postId'>
): string | null {
  return deleteFailureByKey.peek(postKey(post as PostRow)) ?? null;
}

export function personalPostDeleteFailedMessage(
  post: Pick<PostRow, 'value'>
): string {
  return isArticlePost(post) ? DELETE_ARTICLE_FAILED : DELETE_POST_FAILED;
}

export function dispatchPersonalPostDeleted(post: PostRow): void {
  rememberDeletedPersonalPost(post);
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PersonalPostDeleteDetail>(PERSONAL_POST_DELETED, {
      detail: { post },
    })
  );
}

export function dispatchPersonalPostDeleteFailed(
  post: PostRow,
  message = DELETE_POST_FAILED
): void {
  forgetDeletedPersonalPost(post);
  rememberPersonalPostDeleteFailure(post, message);
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PersonalPostDeleteDetail>(PERSONAL_POST_DELETE_FAILED, {
      detail: { post },
    })
  );
}

function subscribeDetail(
  eventName: string,
  listener: (post: PostRow) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<PersonalPostDeleteDetail>).detail;
    if (detail?.post) listener(detail.post);
  };
  window.addEventListener(eventName, handler);
  return () => window.removeEventListener(eventName, handler);
}

export function subscribePersonalPostDeleted(
  listener: (post: PostRow) => void
): () => void {
  return subscribeDetail(PERSONAL_POST_DELETED, listener);
}

export function subscribePersonalPostDeleteFailed(
  listener: (post: PostRow) => void
): () => void {
  return subscribeDetail(PERSONAL_POST_DELETE_FAILED, listener);
}

export function clearDeletedPersonalPosts(): void {
  deletedPersonalPosts.clear();
  deleteFailureByKey.clear();
}
