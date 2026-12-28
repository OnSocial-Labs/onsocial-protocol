'use client';

import { useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  PostThreadPanel,
  type PostThreadPanelProps,
  type PostThreadSurface,
} from '@/features/home/post-thread-panel';
import { APP_HOME_PATH } from '@/lib/app-routes';
import { fetchIndexedPost, fetchPersonalPost } from '@/lib/fetch-personal-post';
import {
  appendThreadFocusReply,
  postThreadPath,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';
import { isFeedRowSeed, paintedRootQueryKind } from '@/lib/row-seed-root';
import { threadContentPath } from '@/lib/thread-first-page';

export function LivePersonalPostPanel(props: PostThreadPanelProps) {
  const { author, postId, initial } = props;
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusReply = searchParams.get(THREAD_FOCUS_REPLY_QUERY);
  // A guild row opened in this pane (photo, audio, article) reads as guild.
  const seedGroupId =
    isFeedRowSeed(initial) &&
    initial?.root &&
    paintedRootQueryKind(initial.root) === 'group'
      ? initial.root.groupId?.trim() || null
      : null;
  const rootPath = threadContentPath({
    accountId: author,
    postId,
    groupId: seedGroupId,
  });
  const surface = useMemo<PostThreadSurface>(
    () => ({
      backHref: APP_HOME_PATH,
      screenClassName: 'thread-screen',
      source: {
        author,
        postId,
        groupId: seedGroupId,
        rootPath,
        fetchRoot: (client) =>
          seedGroupId
            ? client.query.groups.post({ author, groupId: seedGroupId, postId })
            : fetchPersonalPost({ author, postId }),
        onMissing: async () => {
          const indexed = await fetchIndexedPost({ author, postId }).catch(
            () => null
          );
          if (!indexed?.groupId) return false;
          const href = postThreadPath(indexed);
          router.replace(
            focusReply ? appendThreadFocusReply(href, focusReply) : href
          );
          return true;
        },
      },
    }),
    [author, focusReply, postId, rootPath, router, seedGroupId]
  );
  return <PostThreadPanel key={rootPath} {...props} surface={surface} />;
}
