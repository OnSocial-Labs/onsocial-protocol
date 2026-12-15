'use client';

import { useState } from 'react';
import { usePublishReadThread } from '@/features/home/place-layer-dock-claim';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { FeedArticleReadScreen } from '@/features/home/feed-article-read-screen';
import { useFeedReadBridge } from '@/features/home/feed-read-bridge';
import type { FeedReadFace } from '@/features/home/feed-read-face';
import {
  PostEngagementRow,
  type PostEngagementRowBaseProps,
} from '@/features/home/post-card-engagement';
import { PostLayerOwnerZProvider } from '@/features/home/post-layer-owner-z';
import { WritingReadDocument } from '@/features/scarces/scarce-writing-read-sheet';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { accountIdsEqual } from '@/lib/account-match';
import { postKey } from '@/lib/post-display';
import { resolveGlassSheetZIndex } from '@onsocial/ui';

/**
 * Feed Read on the place stack. Same slide-over as a drop Read, with this
 * post's engagement footer. The card does not paint a second screen.
 */
export function FeedReadLayerScreen({
  face,
  zIndex,
  openedAboveMediaFace,
  parked,
  yielded = false,
  open,
  layerId,
  onReadThread,
  onClose,
  onClosed,
  onLeave,
}: {
  face: FeedReadFace;
  zIndex: number;
  openedAboveMediaFace: boolean;
  /** Covered by a place above, or a profile hop. Keep it mounted. */
  parked: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  open: boolean;
  /** Place-stack id. Reply state is reported under this key. */
  layerId: string;
  onReadThread: (id: string, open: boolean) => void;
  onClose: () => void;
  onClosed: () => void;
  onLeave: (href: string) => void;
}) {
  const bridge = useFeedReadBridge(postKey(face.post));
  const profiles = usePostAuthorProfiles([face.body.accountId]);
  const { accountId: viewerAccountId } = useAppWallet();
  const [threadOpen, setThreadOpen] = useState(false);
  usePublishReadThread(layerId, open && threadOpen, onReadThread);
  const renderedZ = resolveGlassSheetZIndex(zIndex, openedAboveMediaFace);
  const authorProfile =
    profiles[face.body.accountId] ??
    (accountIdsEqual(face.body.accountId, face.post.accountId)
      ? bridge?.authorProfile
      : undefined);
  const book = face.book;
  const shelf = face.shelf;
  const list = shelf ?? face.list;
  const engagement: PostEngagementRowBaseProps | null = bridge
    ? {
        post: face.post,
        engagement: bridge.engagement,
        countsReady: bridge.countsReady,
        reactionPending: bridge.reactionPending,
        savePending: bridge.savePending,
        sharePending: bridge.sharePending,
        onReply: () => setThreadOpen(true),
        onQuote: bridge.onQuote,
        onRepost: bridge.onRepost,
        onUndoRepost: bridge.onUndoRepost,
        onToggleReaction: bridge.onToggleReaction,
        onToggleSave: bridge.onToggleSave,
      }
    : null;

  return (
    <PostLayerOwnerZProvider value={renderedZ}>
      <FeedArticleReadScreen
        open={open}
        parked={parked}
        yielded={yielded}
        onPlaceLeave={onLeave}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        onClosed={onClosed}
        onReturnToShelf={shelf ? onClose : undefined}
        post={face.body}
        authorProfile={authorProfile}
        documentTitle={face.documentTitle ?? undefined}
        coverHint={list?.coverHint ?? null}
        articles={list?.articles}
        coverHints={list?.coverHints}
        holding={face.holding}
        threadOpen={threadOpen}
        onDismissThread={() => setThreadOpen(false)}
        onReply={() => setThreadOpen(true)}
        threadAuthor={face.post.accountId}
        threadPostId={face.post.postId}
        threadRoot={face.post}
        renderBody={
          face.holding
            ? () => null
            : book
              ? ({ onChromeTap }) => (
                  <WritingReadDocument
                    open={open}
                    title={book.title}
                    cover={book.cover}
                    coverSvg={book.coverSvg}
                    collectionId={book.collectionId}
                    accountId={viewerAccountId}
                    creatorId={book.creatorId}
                    sourcePostPath={book.sourcePostPath}
                    readables={book.readables}
                    bookPdf={book.bookPdf}
                    writingFormat={book.writingFormat}
                    hydrateSettled
                    onChromeTap={onChromeTap}
                  />
                )
              : undefined
        }
        commerce={bridge?.commerce ?? null}
        engagement={
          engagement && bridge ? (
            <PostEngagementRow
              {...engagement}
              shareHref={bridge.shareHref}
              shareTitle={bridge.shareTitle}
              onAmplify={bridge.onAmplify}
              shareDrawerZIndex={renderedZ}
            />
          ) : null
        }
      />
    </PostLayerOwnerZProvider>
  );
}
