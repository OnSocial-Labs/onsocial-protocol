'use client';

import { memo, type ComponentProps } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { PostCard, postKey } from '@/features/home/post-card';
import { PostRowSkeleton } from '@/features/home/post-skeleton';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import {
  EMPTY_POST_ENGAGEMENT,
  type PostEngagement,
} from '@/hooks/use-post-engagement';
import { createAppCache } from '@/lib/app-cache';
import { resolveFeedRepostCard } from '@/lib/feed-repost-card';
import { postNeedsQuoteSeat } from '@/lib/post-relation';
import { peekGuildChannelTitle } from '@/lib/guild-channel-titles';
import type { PollTally } from '@/lib/poll-votes';
import { displayName, resolveProfileMediaUrl } from '@/lib/profile-display';

type PostCardProps = ComponentProps<typeof PostCard>;

/**
 * Row fallbacks, reused so a scroll does not hand PostCard a new profile
 * object. PostCard skips a render only when that object is the same one.
 */
const rowProfileFallbacks = createAppCache<PostAuthorProfile>({
  name: 'feed-row-profile-fallbacks',
  max: 400,
  idleMs: null,
});

/** Name and avatar already on the feed row, until a fresher profile arrives. */
export function profileOnRow(
  row: PostRow,
  fetched: PostAuthorProfile | undefined,
  shell: PostRow
): PostAuthorProfile | undefined {
  if (fetched?.displayName || fetched?.avatarUrl) return fetched;
  let displayName = row.authorName?.trim() ?? '';
  let avatarUrl = resolveProfileMediaUrl(row.authorAvatar);
  if (!displayName && !avatarUrl && shell.refAuthor === row.accountId) {
    displayName = shell.refAuthorName?.trim() ?? '';
    avatarUrl = resolveProfileMediaUrl(shell.refAuthorAvatar);
  }
  if (!displayName && !avatarUrl) return undefined;
  const key = `${row.accountId}\0${displayName}\0${avatarUrl ?? ''}`;
  const cached = rowProfileFallbacks.get(key);
  if (
    cached &&
    cached.displayName === displayName &&
    cached.avatarUrl === avatarUrl
  ) {
    return cached;
  }
  const next = { accountId: row.accountId, displayName, avatarUrl };
  rowProfileFallbacks.set(key, next);
  return next;
}

/**
 * Feed / thread PostCard with bare-repost Structure→Paint: attribution +
 * text chassis until the original resolves, then the original as the card.
 */
function ResolvedFeedPostCardImpl({
  post,
  quotedPosts,
  postAuthorProfiles,
  hrefForPost,
  engagement,
  isReactionPending,
  isSavePending,
  isSharePending,
  pollTallyFor,
  isPollVotePending,
  quoteSettled,
  channelTitleById,
  guildNameById,
  showChannel,
  showGuildAttribution,
  guildName,
  channelLabel,
  ...rest
}: {
  post: PostRow;
  quotedPosts: Record<string, PostRow>;
  postAuthorProfiles: Record<string, PostAuthorProfile>;
  /** Thread / quote href for the painted card (and its inset). */
  hrefForPost: (post: PostRow) => string | undefined;
  engagement: Record<string, PostEngagement>;
  isReactionPending: (post: PostRow) => boolean;
  isSavePending?: (post: PostRow) => boolean;
  isSharePending?: (post: PostRow) => boolean;
  pollTallyFor?: (post: PostRow) => PollTally | undefined;
  isPollVotePending?: (post: PostRow) => boolean;
  quoteSettled?: (post: PostRow) => boolean;
  /** Prefer maps so labels follow the painted card after bare-repost swap. */
  channelTitleById?: Record<string, string>;
  guildNameById?: Record<string, string>;
} & Omit<
  PostCardProps,
  | 'post'
  | 'authorProfile'
  | 'quotedPost'
  | 'quotedAuthorProfile'
  | 'quotedHref'
  | 'quotedPollTally'
  | 'nestedQuotedPost'
  | 'nestedQuotedAuthorProfile'
  | 'nestedQuotedPollTally'
  | 'repostedBy'
  | 'actionHref'
  | 'engagement'
  | 'reactionPending'
  | 'savePending'
  | 'sharePending'
  | 'pollTally'
  | 'pollVotePending'
  | 'quoteSettled'
>) {
  const resolved = resolveFeedRepostCard(post, quotedPosts, postAuthorProfiles);
  if (resolved.pending) {
    const reposter = displayName(
      post.accountId,
      postAuthorProfiles[post.accountId]?.displayName || post.authorName
    );
    return (
      <div className="post-card-pending-repost" aria-busy="true">
        <span className="post-card-repost-line" aria-hidden>
          {`${reposter} reposted`}
        </span>
        {/*
          Compact media chassis matches feedCardEstimateKind('media') for
          unresolved bare-repost shells — swap must not grow the row.
        */}
        <PostRowSkeleton rows={1} frames={['single']} />
      </div>
    );
  }
  const { card, quoted, repostedBy } = resolved;
  const authorProfile = profileOnRow(
    card,
    postAuthorProfiles[card.accountId],
    post
  );
  const quotedProfile = quoted
    ? profileOnRow(quoted, postAuthorProfiles[quoted.accountId], post)
    : undefined;
  const nestedPath =
    quoted && postNeedsQuoteSeat(quoted) ? quoted.refPath?.trim() : '';
  const nestedQuoted = nestedPath ? quotedPosts[nestedPath] : undefined;
  const nestedQuotedProfile = nestedQuoted
    ? profileOnRow(
        nestedQuoted,
        postAuthorProfiles[nestedQuoted.accountId],
        post
      )
    : undefined;
  const resolvedChannelLabel =
    channelLabel ??
    (showChannel && card.channel
      ? (channelTitleById?.[card.channel] ??
        (card.groupId
          ? peekGuildChannelTitle(card.groupId, card.channel)
          : undefined) ??
        card.channel)
      : undefined);
  const resolvedGuildName =
    guildName ??
    (card.groupId
      ? (guildNameById?.[card.groupId] ?? card.groupName ?? undefined)
      : undefined);
  return (
    <PostCard
      {...rest}
      post={card}
      authorProfile={authorProfile}
      repostedBy={repostedBy}
      actionHref={hrefForPost(card)}
      showChannel={showChannel}
      showGuildAttribution={showGuildAttribution}
      channelLabel={resolvedChannelLabel}
      guildName={resolvedGuildName}
      quotedPost={quoted}
      quotedAuthorProfile={quotedProfile}
      quotedHref={quoted ? hrefForPost(quoted) : undefined}
      quotedPollTally={quoted ? pollTallyFor?.(quoted) : undefined}
      nestedQuotedPost={nestedQuoted}
      nestedQuotedAuthorProfile={nestedQuotedProfile}
      nestedQuotedPollTally={
        nestedQuoted ? pollTallyFor?.(nestedQuoted) : undefined
      }
      engagement={engagement[postKey(card)] ?? EMPTY_POST_ENGAGEMENT}
      countsReady={engagement[postKey(card)] != null}
      reactionPending={isReactionPending(card)}
      savePending={isSavePending?.(card)}
      sharePending={isSharePending?.(card)}
      pollTally={pollTallyFor?.(card)}
      pollVotePending={isPollVotePending?.(card)}
      {...(quoteSettled ? { quoteSettled: quoteSettled(card) } : {})}
    />
  );
}

type ResolvedFeedPostCardProps = ComponentProps<
  typeof ResolvedFeedPostCardImpl
>;

function sameResolvedCard(
  prev: ResolvedFeedPostCardProps,
  next: ResolvedFeedPostCardProps
): boolean {
  const keys = new Set([
    ...(Object.keys(prev) as Array<keyof ResolvedFeedPostCardProps>),
    ...(Object.keys(next) as Array<keyof ResolvedFeedPostCardProps>),
  ]);
  for (const key of keys) {
    if (
      key === 'engagement' ||
      key === 'postAuthorProfiles' ||
      key === 'quotedPosts' ||
      key === 'isReactionPending' ||
      key === 'isSavePending' ||
      key === 'isSharePending' ||
      key === 'pollTallyFor' ||
      key === 'isPollVotePending' ||
      key === 'quoteSettled' ||
      key === 'hrefForPost'
    ) {
      continue;
    }
    if (!Object.is(prev[key], next[key])) return false;
  }
  const posts = [next.post];
  const quotedPath = next.post.refPath?.trim();
  const quoted = quotedPath ? next.quotedPosts[quotedPath] : undefined;
  if (quoted) posts.push(quoted);
  const nestedPath =
    quoted && postNeedsQuoteSeat(quoted) ? quoted.refPath?.trim() : '';
  const nested = nestedPath ? next.quotedPosts[nestedPath] : undefined;
  if (nested) posts.push(nested);
  for (const post of posts) {
    const cardKey = postKey(post);
    if (prev.engagement[cardKey] !== next.engagement[cardKey]) return false;
    if (
      prev.postAuthorProfiles[post.accountId] !==
      next.postAuthorProfiles[post.accountId]
    ) {
      return false;
    }
    if (prev.hrefForPost(post) !== next.hrefForPost(post)) return false;
    if (
      Boolean(prev.isReactionPending(post)) !==
      Boolean(next.isReactionPending(post))
    ) {
      return false;
    }
    if (
      Boolean(prev.isSavePending?.(post)) !==
      Boolean(next.isSavePending?.(post))
    ) {
      return false;
    }
    if (
      Boolean(prev.isSharePending?.(post)) !==
      Boolean(next.isSharePending?.(post))
    ) {
      return false;
    }
    if (
      Boolean(prev.quoteSettled?.(post)) !== Boolean(next.quoteSettled?.(post))
    ) {
      return false;
    }
    if (
      Boolean(prev.isPollVotePending?.(post)) !==
      Boolean(next.isPollVotePending?.(post))
    ) {
      return false;
    }
    const prevTally = prev.pollTallyFor?.(post);
    const nextTally = next.pollTallyFor?.(post);
    if (prevTally !== nextTally) {
      if (!prevTally || !nextTally) return false;
      if (
        prevTally.total !== nextTally.total ||
        prevTally.viewerOptionIndex !== nextTally.viewerOptionIndex ||
        prevTally.counts.join() !== nextTally.counts.join()
      ) {
        return false;
      }
    }
  }
  if (
    quotedPath &&
    prev.quotedPosts[quotedPath] !== next.quotedPosts[quotedPath]
  ) {
    return false;
  }
  if (
    nestedPath &&
    prev.quotedPosts[nestedPath] !== next.quotedPosts[nestedPath]
  ) {
    return false;
  }
  return true;
}

/** Scroll moves the window; unchanged rows keep the card they already painted. */
export const ResolvedFeedPostCard = memo(
  ResolvedFeedPostCardImpl,
  sameResolvedCard
);
