'use client';

import { memo, useCallback, useMemo } from 'react';
import type { PostRow } from '@onsocial/sdk';
import type { WriteDockSubmit } from '@/contexts/compose-launcher-context';
import type { PostAmplifySuccessDetail } from '@/features/home/post-amplify-form';
import { postKey } from '@/features/home/post-card';
import { ResolvedFeedPostCard } from '@/features/home/resolved-feed-post-card';
import { ThreadRail } from '@/features/home/thread-rail';
import { ThreadFoldLink } from '@/features/home/thread-fold-button';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import type { PostEngagement } from '@/hooks/use-post-engagement';
import { resolveFeedRepostCard } from '@/lib/feed-repost-card';
import type { PollTally } from '@/lib/poll-votes';
import { resolveThreadFoldLabel } from '@/lib/thread-fold-label';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import {
  FEED_THREAD_MAX_UNCOLLAPSED,
  FEED_THREAD_TAIL_VISIBLE,
  feedVisibleThreadSeedReplies,
} from '@/lib/feed-threads';
import { postThreadPath } from '@/lib/post-routes';

interface FeedThreadBlockProps {
  /** Connected chain, oldest first (see `coalesceFeedThreads`). */
  block: PostRow[];
  /** When set, cards prefer this guild for thread links. */
  groupId?: string;
  showChannel?: boolean;
  /** Map post `channel` ids → room titles for the All feed. */
  channelTitleById?: Record<string, string>;
  /** Home / hashtag: show guild source above the author. */
  showGuildAttribution?: boolean;
  /** Guild feed: the screen already shows this guild, and maybe one room. */
  sheetContext?: ThreadSheetContext | null;
  guildNameById?: Record<string, string>;
  postAuthorProfiles: Record<string, PostAuthorProfile>;
  quotedPosts: Record<string, PostRow>;
  /** Home: this post's quote ref already resolved (including a miss). */
  quoteSettled?: (post: PostRow) => boolean;
  engagement: Record<string, PostEngagement>;
  isReactionPending: (post: PostRow) => boolean;
  isSavePending?: (post: PostRow) => boolean;
  isSharePending?: (post: PostRow) => boolean;
  onToggleReaction: (post: PostRow) => void;
  onToggleSave?: (post: PostRow) => void;
  onAmplifyConfirmed?: (
    post: PostRow,
    detail: PostAmplifySuccessDetail
  ) => void;
  pollTallyFor?: (post: PostRow) => PollTally | undefined;
  isPollVotePending?: (post: PostRow) => boolean;
  onPollVote?: (post: PostRow, optionIndex: number) => void;
  onReply?: (post: PostRow) => void;
  onExpandReply?: (post: PostRow, draft: WriteDockSubmit) => void;
  onQuote?: (post: PostRow) => void;
  onRepost?: (post: PostRow) => void;
  onUndoRepost?: (post: PostRow) => void;
  /** Standing lens — peek reply after the native chain (outside fold math). */
  standingPeek?: PostRow;
  /** Replies skipped between the native chain and `standingPeek`. */
  standingHidden?: PostRow[];
}

interface BlockRow {
  post: PostRow;
  /** Rail segment reaching up to the previous row. */
  up: boolean;
  /** Rail segment continuing down to the next row. */
  down: boolean;
  first: boolean;
}

function resolveThreadHref(post: PostRow, fallbackGroupId?: string): string {
  return postThreadPath({
    accountId: post.accountId,
    postId: post.postId,
    groupId: post.groupId ?? fallbackGroupId,
  });
}

/**
 * A connected conversation block in a feed: root on top, self-replies
 * beneath, avatars joined by one rail. Works for guild and personal feeds.
 */
function FeedThreadBlockImpl({
  block,
  groupId,
  showChannel = false,
  channelTitleById,
  showGuildAttribution = false,
  sheetContext = null,
  guildNameById,
  postAuthorProfiles,
  quotedPosts,
  quoteSettled,
  engagement,
  isReactionPending,
  isSavePending,
  isSharePending,
  onToggleReaction,
  onToggleSave,
  onAmplifyConfirmed,
  pollTallyFor,
  isPollVotePending,
  onPollVote,
  onReply,
  onExpandReply,
  onQuote,
  onRepost,
  onUndoRepost,
  standingPeek,
  standingHidden,
}: FeedThreadBlockProps) {
  const rootSeedReplies = useMemo(() => {
    const seeded = feedVisibleThreadSeedReplies(block, { standingPeek });
    return seeded.length > 0 ? seeded : null;
  }, [block, standingPeek]);
  const collapsed = block.length > FEED_THREAD_MAX_UNCOLLAPSED;
  const foldLabel = collapsed
    ? resolveThreadFoldLabel(
        block.slice(1, block.length - FEED_THREAD_TAIL_VISIBLE),
        {
          noun: 'post',
          earlier: true,
          profiles: postAuthorProfiles,
        }
      )
    : null;
  // Fold opens the native conversation root (parent of the standing chain),
  // not standingHidden[0] — that reply is not the thread root.
  const standingFoldRoot =
    standingHidden && standingHidden.length > 0 && block[0] ? block[0] : null;
  const standingFoldLabel = standingFoldRoot
    ? resolveThreadFoldLabel(standingHidden!, {
        profiles: postAuthorProfiles,
      })
    : null;

  const toRow = (
    post: PostRow,
    index: number,
    posts: PostRow[],
    options?: Partial<BlockRow>
  ): BlockRow => ({
    post,
    up: index > 0,
    down:
      index < posts.length - 1 ||
      Boolean(standingPeek && index === posts.length - 1),
    first: index === 0,
    ...options,
  });

  const head: BlockRow[] = collapsed
    ? [{ post: block[0]!, up: false, down: true, first: true }]
    : block.map((post, index, posts) => toRow(post, index, posts));

  const tail: BlockRow[] = collapsed
    ? block
        .slice(-FEED_THREAD_TAIL_VISIBLE)
        .map((post, index, posts) =>
          toRow(post, index, posts, { up: true, first: false })
        )
    : [];

  const standingPeekRow: BlockRow | null = standingPeek
    ? {
        post: standingPeek,
        up: true,
        down: false,
        first: false,
      }
    : null;

  const hrefForPost = useCallback(
    (target: PostRow) => resolveThreadHref(target, groupId),
    [groupId]
  );

  const renderRow = ({ post, up, down, first }: BlockRow) => {
    const itemClassName = [
      'post-thread-item',
      up ? 'post-thread-item--up post-thread-item--cont' : '',
      down ? 'post-thread-item--down' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div key={postKey(post)} className={itemClassName}>
        <ThreadRail up={up} down={down} />
        <ResolvedFeedPostCard
          post={post}
          quotedPosts={quotedPosts}
          quoteSettled={quoteSettled}
          postAuthorProfiles={postAuthorProfiles}
          hrefForPost={hrefForPost}
          showChannel={showChannel}
          channelTitleById={channelTitleById}
          showGuildAttribution={showGuildAttribution}
          sheetContext={sheetContext}
          guildNameById={guildNameById}
          showRelationBadge={first}
          authorProfiles={postAuthorProfiles}
          className={first ? undefined : 'post-card--chain-cont'}
          engagement={engagement}
          isReactionPending={isReactionPending}
          isSavePending={isSavePending}
          isSharePending={isSharePending}
          onToggleReaction={onToggleReaction}
          onToggleSave={onToggleSave}
          onAmplifyConfirmed={onAmplifyConfirmed}
          pollTallyFor={pollTallyFor}
          isPollVotePending={isPollVotePending}
          onPollVote={onPollVote}
          onReply={onReply}
          onExpandReply={onExpandReply}
          onQuote={onQuote}
          onRepost={onRepost}
          onUndoRepost={onUndoRepost}
          openThreadSeedReplies={first ? rootSeedReplies : null}
        />
      </div>
    );
  };

  return (
    <div className="post-thread-block">
      {head.map(renderRow)}
      {collapsed && block[0] && foldLabel ? (
        <ThreadFoldLink
          href={resolveThreadHref(block[0], groupId)}
          root={block[0]}
          context={sheetContext}
        >
          {foldLabel}
        </ThreadFoldLink>
      ) : null}
      {tail.map(renderRow)}
      {standingFoldRoot && standingFoldLabel ? (
        <ThreadFoldLink
          href={resolveThreadHref(standingFoldRoot, groupId)}
          root={standingFoldRoot}
          context={sheetContext}
        >
          {standingFoldLabel}
        </ThreadFoldLink>
      ) : null}
      {standingPeekRow ? renderRow(standingPeekRow) : null}
    </div>
  );
}

function samePosts(prev: PostRow[] | undefined, next: PostRow[] | undefined) {
  if (prev === next) return true;
  if (!prev || !next || prev.length !== next.length) return false;
  return prev.every((post, index) => post === next[index]);
}

function samePoll(
  prev: FeedThreadBlockProps,
  next: FeedThreadBlockProps,
  post: PostRow
): boolean {
  const prevTally = prev.pollTallyFor?.(post);
  const nextTally = next.pollTallyFor?.(post);
  if (prevTally !== nextTally) {
    if (!prevTally || !nextTally) return false;
    if (
      prevTally.total !== nextTally.total ||
      prevTally.viewerOptionIndex !== nextTally.viewerOptionIndex ||
      prevTally.counts.length !== nextTally.counts.length ||
      prevTally.counts.some((count, index) => count !== nextTally.counts[index])
    ) {
      return false;
    }
  }
  return (
    Boolean(prev.isPollVotePending?.(post)) ===
    Boolean(next.isPollVotePending?.(post))
  );
}

function samePaintedCard(
  prev: FeedThreadBlockProps,
  next: FeedThreadBlockProps,
  post: PostRow
): boolean {
  const key = postKey(post);
  return (
    prev.engagement[key] === next.engagement[key] &&
    prev.postAuthorProfiles[post.accountId] ===
      next.postAuthorProfiles[post.accountId] &&
    Boolean(prev.quoteSettled?.(post)) === Boolean(next.quoteSettled?.(post)) &&
    Boolean(prev.isReactionPending(post)) ===
      Boolean(next.isReactionPending(post)) &&
    Boolean(prev.isSavePending?.(post)) ===
      Boolean(next.isSavePending?.(post)) &&
    Boolean(prev.isSharePending?.(post)) ===
      Boolean(next.isSharePending?.(post)) &&
    samePoll(prev, next, post)
  );
}

function paintedCardsForBlock(
  post: PostRow,
  quotedPosts: Record<string, PostRow>
): PostRow[] {
  const resolved = resolveFeedRepostCard(post, quotedPosts);
  if (resolved.pending || resolved.card === post) return [post];
  const cards = [post, resolved.card];
  if (resolved.quoted) cards.push(resolved.quoted);
  return cards;
}

function sameQuotedPaint(
  prev: FeedThreadBlockProps,
  next: FeedThreadBlockProps,
  post: PostRow
): boolean {
  for (const card of paintedCardsForBlock(post, next.quotedPosts)) {
    const path = card.refPath?.trim();
    if (path && prev.quotedPosts[path] !== next.quotedPosts[path]) {
      return false;
    }
  }
  return true;
}

function sameBlockPaint(
  prev: FeedThreadBlockProps,
  next: FeedThreadBlockProps,
  post: PostRow
): boolean {
  return paintedCardsForBlock(post, next.quotedPosts).every((card) =>
    samePaintedCard(prev, next, card)
  );
}

/** Scroll rebuilds list maps. A block skips when its own rows did not change. */
export function feedThreadBlockPropsEqual(
  prev: FeedThreadBlockProps,
  next: FeedThreadBlockProps
): boolean {
  if (
    !samePosts(prev.block, next.block) ||
    prev.standingPeek !== next.standingPeek ||
    !samePosts(prev.standingHidden, next.standingHidden) ||
    prev.groupId !== next.groupId ||
    prev.showChannel !== next.showChannel ||
    prev.showGuildAttribution !== next.showGuildAttribution ||
    prev.channelTitleById !== next.channelTitleById ||
    prev.guildNameById !== next.guildNameById ||
    prev.onToggleReaction !== next.onToggleReaction ||
    prev.onToggleSave !== next.onToggleSave ||
    prev.onAmplifyConfirmed !== next.onAmplifyConfirmed ||
    prev.onPollVote !== next.onPollVote ||
    prev.onReply !== next.onReply ||
    prev.onExpandReply !== next.onExpandReply ||
    prev.onQuote !== next.onQuote ||
    prev.onRepost !== next.onRepost ||
    prev.onUndoRepost !== next.onUndoRepost
  ) {
    return false;
  }
  const prevSheet = prev.sheetContext ?? null;
  const nextSheet = next.sheetContext ?? null;
  if (
    prevSheet?.guildId !== nextSheet?.guildId ||
    prevSheet?.roomId !== nextSheet?.roomId
  ) {
    return false;
  }
  const posts = [
    ...next.block,
    ...(next.standingPeek ? [next.standingPeek] : []),
  ];
  if (posts.some((post) => !sameQuotedPaint(prev, next, post))) {
    return false;
  }
  return posts.every((post) => sameBlockPaint(prev, next, post));
}

/**
 * A window move re-renders the list. Blocks whose painted rows did not
 * change keep the cards they already painted.
 */
export const FeedThreadBlock = memo(
  FeedThreadBlockImpl,
  feedThreadBlockPropsEqual
);
