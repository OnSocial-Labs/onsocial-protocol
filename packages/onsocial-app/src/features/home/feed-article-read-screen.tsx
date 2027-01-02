'use client';

import type { ReactNode } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { ArticleReadOverlay } from '@/components/portfolio/article-read-screen';
import { FeedFaceThreadPane } from '@/features/home/feed-media-thread-sheet';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';
import { displayName } from '@/lib/profile-display';

/**
 * Feed article — same overlay reader as Writing list.
 * Footer is the feed post row (reply / quote / amplify / like / save / share).
 * Writing shelf / Discover omit engagement so the default article footer
 * paints. Post-detail cover / Read more one-shot a detail bridge (feed underlay
 * still wins when present). Reply always opens the mounted thread pane.
 */
export function FeedArticleReadScreen({
  open,
  parked = false,
  yielded = false,
  onPlaceLeave,
  onOpenChange,
  onClosed,
  onReturnToShelf,
  post,
  authorProfile,
  engagement = null,
  commerce = null,
  renderBody,
  documentTitle,
  coverHint = null,
  articles,
  coverHints,
  holding = false,
  threadOpen = false,
  onDismissThread,
  onReply,
  threadAuthor = null,
  threadPostId = null,
  threadRoot = null,
}: {
  open: boolean;
  /** Covered by a place above, or a profile hop. Stay mounted and keep the dock. */
  parked?: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  /** Author and Writing leave through the place stack. Open post stacks. */
  onPlaceLeave?: (href: string) => void;
  onOpenChange: (open: boolean) => void;
  /** After the exit slide — parents drop the tree (overlay-idle). */
  onClosed?: () => void;
  /** Writing shelf: dismiss onto the list under this reader. */
  onReturnToShelf?: () => void;
  post: PostRow;
  authorProfile?: PostAuthorProfile;
  engagement?: ReactNode;
  commerce?: ReactNode;
  /** Book pages inside this post's reader. Footer stays the post controls. */
  renderBody?: (chrome: { onChromeTap: () => void }) => ReactNode;
  documentTitle?: string;
  coverHint?: WritingArticleCoverHint | null;
  articles?: readonly PostRow[];
  coverHints?: Record<string, WritingArticleCoverHint>;
  /** Holding shell — no writing footer until the essay lands. */
  holding?: boolean;
  /** Reply opens the same thread drawer as a photo. */
  threadOpen?: boolean;
  onDismissThread?: () => void;
  /** Writing footer + More-by trail — open the pane (engagement row owns its own). */
  onReply?: () => void;
  threadAuthor?: string | null;
  threadPostId?: string | null;
  threadRoot?: PostRow | null;
}) {
  const authorName = displayName(post.accountId, authorProfile?.displayName);
  const hasSocial = Boolean(commerce || engagement);
  // Holding shell: no footer until the essay lands. Readable essay without a
  // feed/detail bridge (Writing shelf, Discover) uses the default writing
  // footer. Drop-backed shells keep engagement / commerce.
  const footer =
    !hasSocial && holding
      ? null
      : hasSocial ? (
          <div className="scarce-post-medium-chrome">
            {commerce}
            {engagement}
          </div>
        ) : undefined;

  return (
    <ArticleReadOverlay
      open={open}
      parked={parked}
      yielded={yielded}
      onPlaceLeave={onPlaceLeave}
      onOpenChange={onOpenChange}
      onClosed={onClosed}
      onReturnToShelf={onReturnToShelf}
      accountId={post.accountId}
      titleLabel={authorName}
      avatarUrl={authorProfile?.avatarUrl}
      post={post}
      documentTitle={documentTitle}
      coverHint={coverHint}
      articles={articles}
      coverHints={coverHints}
      renderBody={renderBody}
      holding={holding}
      onReply={onReply}
      threadOpen={threadOpen}
      onDismissThread={onDismissThread}
      pane={
        <FeedFaceThreadPane
          open={threadOpen}
          onDismiss={() => onDismissThread?.()}
          author={threadAuthor}
          postId={threadPostId}
          initialRoot={threadRoot}
        />
      }
      {...(footer !== undefined ? { footer } : {})}
    />
  );
}
