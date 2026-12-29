'use client';

import { useCallback } from 'react';
import type { PostRow, PostScarceEmbed } from '@onsocial/sdk';
import { usePostCollectionEmbed } from '@/features/scarces/use-post-collection-embed';
import { usePostScarceEmbed } from '@/features/scarces/use-post-scarce-embed';
import { usePostTokenEmbed } from '@/features/scarces/use-post-token-embed';
import {
  parsePostCollectionEmbed,
  parsePostTokenEmbed,
} from '@/lib/post-display';

/**
 * Same scarce path the original post card uses: collection embed, then
 * token resale, then the catalog row keyed by the mint post.
 */
export function useQuotedScarceEmbed(post: PostRow): {
  embed: PostScarceEmbed | null;
  scarceRef: (node: HTMLElement | null) => void;
} {
  const hasCollectionEmbed = Boolean(parsePostCollectionEmbed(post.value));
  const hasTokenEmbed = Boolean(parsePostTokenEmbed(post.value));
  const { rootRef: collectionEmbedRef, embed: collectionEmbed } =
    usePostCollectionEmbed(post, { enabled: hasCollectionEmbed });
  const { rootRef: tokenEmbedRef, embed: tokenEmbed } = usePostTokenEmbed(
    post,
    { enabled: !hasCollectionEmbed && hasTokenEmbed }
  );
  const { rootRef: fromPostRef, embed: fromPostEmbed } = usePostScarceEmbed(
    post,
    { enabled: !hasCollectionEmbed && !hasTokenEmbed }
  );
  const scarceRef = useCallback(
    (node: HTMLElement | null) => {
      collectionEmbedRef.current = node;
      tokenEmbedRef.current = node;
      fromPostRef.current = node;
    },
    [collectionEmbedRef, tokenEmbedRef, fromPostRef]
  );
  return {
    embed: collectionEmbed ?? tokenEmbed ?? fromPostEmbed,
    scarceRef,
  };
}
