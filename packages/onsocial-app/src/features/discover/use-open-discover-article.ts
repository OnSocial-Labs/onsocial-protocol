'use client';

import { useCallback, useMemo } from 'react';
import type { PostRow } from '@onsocial/sdk';
import type { DiscoverCatalogArticle } from '@/features/discover/discover-catalog-search';
import {
  discoverArticleCoverKey,
  type DiscoverArticleCover,
} from '@/features/discover/use-discover-article-covers';
import type { FeedReadList } from '@/features/home/feed-read-face';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import {
  isArticlePost,
  parseArticleSnapshot,
} from '@/lib/article-post-payload';
import { fetchPersonalPost } from '@/lib/fetch-personal-post';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';
import { postKey } from '@/lib/post-display';

function coverHintFromDiscover(
  cover: DiscoverArticleCover | undefined
): WritingArticleCoverHint | null {
  if (!cover) return null;
  return {
    mediaUrl: cover.coverUrl,
    cardBg: cover.cardBg,
  };
}

function coverHintsFromDiscover(
  covers: Record<string, DiscoverArticleCover>,
  posts: readonly PostRow[]
): Record<string, WritingArticleCoverHint> {
  const out: Record<string, WritingArticleCoverHint> = {};
  for (const post of posts) {
    const cover = covers[discoverArticleCoverKey(post.accountId, post.postId)];
    const hint = coverHintFromDiscover(cover);
    if (hint) out[postKey(post)] = hint;
  }
  return out;
}

function discoverHoldingPost(article: DiscoverCatalogArticle): PostRow {
  return {
    accountId: article.accountId,
    postId: article.postId,
    value: JSON.stringify({ type: 'md', title: article.title }),
    blockHeight: article.blockHeight,
    blockTimestamp: article.blockTimestamp,
  };
}

function findArticlePost(
  posts: readonly PostRow[],
  article: { accountId: string; postId: string }
): PostRow | null {
  const match = posts.find(
    (post) =>
      post.accountId === article.accountId && post.postId === article.postId
  );
  return match && isArticlePost(match) ? match : null;
}

/**
 * Open a Discover essay on the place stack. Catalog rows and the More list
 * share this path. A row that already has the post paints it; otherwise the
 * hold fills in, and a failed fetch closes that hold.
 */
export function useOpenDiscoverArticle(
  posts: readonly PostRow[],
  covers: Record<string, DiscoverArticleCover>
) {
  const { openFeedRead, feedReadOpen, closeFeedRead } = usePostThreadLayer();
  const catalogList = useMemo((): Omit<FeedReadList, 'coverHint'> => {
    const articles = posts.filter(isArticlePost);
    return {
      articles,
      coverHints: coverHintsFromDiscover(covers, articles),
    };
  }, [covers, posts]);

  return useCallback(
    (
      article: DiscoverCatalogArticle,
      knownPost: PostRow | null = null,
      listPosts: readonly PostRow[] = posts
    ) => {
      const hydrated =
        (knownPost && isArticlePost(knownPost) ? knownPost : null) ??
        findArticlePost(listPosts, article) ??
        findArticlePost(posts, article);
      const listArticles = (() => {
        const fromList = listPosts.filter(isArticlePost);
        if (fromList.length > 0) return fromList;
        if (hydrated) return [hydrated];
        return catalogList.articles;
      })();
      const coverHints =
        listArticles === catalogList.articles
          ? catalogList.coverHints
          : coverHintsFromDiscover(covers, listArticles);
      const listFor = (post: PostRow): FeedReadList => ({
        coverHint:
          coverHints[postKey(post)] ??
          coverHintFromDiscover(
            covers[discoverArticleCoverKey(post.accountId, post.postId)]
          ),
        articles: listArticles.length > 0 ? listArticles : [post],
        coverHints,
      });

      if (hydrated) {
        const title =
          parseArticleSnapshot(hydrated.value)?.title?.trim() ||
          article.title.trim() ||
          null;
        openFeedRead({
          post: hydrated,
          body: hydrated,
          holding: false,
          documentTitle: title,
          book: null,
          list: listFor(hydrated),
        });
        return;
      }

      const stub = discoverHoldingPost(article);
      const stubKey = postKey(stub);
      openFeedRead({
        post: stub,
        body: stub,
        holding: true,
        documentTitle: article.title.trim() || null,
        book: null,
        list: listFor(stub),
      });
      void fetchPersonalPost({
        author: article.accountId,
        postId: article.postId,
      })
        .then((loaded) => {
          if (!feedReadOpen(stubKey)) return;
          if (!loaded || !isArticlePost(loaded)) {
            closeFeedRead(stubKey);
            return;
          }
          const title =
            parseArticleSnapshot(loaded.value)?.title?.trim() ||
            article.title.trim() ||
            null;
          openFeedRead({
            post: loaded,
            body: loaded,
            holding: false,
            documentTitle: title,
            book: null,
            list: listFor(loaded),
          });
        })
        .catch(() => {
          if (!feedReadOpen(stubKey)) return;
          closeFeedRead(stubKey);
        });
    },
    [catalogList, closeFeedRead, covers, feedReadOpen, openFeedRead, posts]
  );
}
