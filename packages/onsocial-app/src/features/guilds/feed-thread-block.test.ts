import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { feedThreadBlockPropsEqual } from '@/features/guilds/feed-thread-block';
import { EMPTY_POST_ENGAGEMENT } from '@/hooks/use-post-engagement';

const post = {
  accountId: 'ada.near',
  postId: '1',
  value: '',
  blockHeight: 1,
} as PostRow;

const isReactionPending = () => false;
const onToggleReaction = () => undefined;
const block = [post];
const postAuthorProfiles = {};
const quotedPosts = {};

function props(
  engagement: Record<string, typeof EMPTY_POST_ENGAGEMENT>
): Parameters<typeof feedThreadBlockPropsEqual>[0] {
  return {
    block,
    postAuthorProfiles,
    quotedPosts,
    engagement,
    isReactionPending,
    onToggleReaction,
  };
}

describe('feedThreadBlockPropsEqual', () => {
  it('skips a block when a scroll rebuilds the engagement map around the same row', () => {
    const row = { ...EMPTY_POST_ENGAGEMENT, reactionCount: 2 };
    const prev = props({ 'ada.near:1': row, 'other.near:9': row });
    const next = props({ 'ada.near:1': row });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(true);
  });

  it('skips a block when a rebuilt quote map still has the same quoted row', () => {
    const quoted = { ...post, postId: 'q' };
    const quoting = { ...post, refPath: 'ada.near/post/q' };
    const prev = {
      ...props({ 'ada.near:1': EMPTY_POST_ENGAGEMENT }),
      block: [quoting],
      quotedPosts: { 'ada.near/post/q': quoted },
    };
    const next = {
      ...props({ 'ada.near:1': EMPTY_POST_ENGAGEMENT }),
      block: [quoting],
      quotedPosts: { 'ada.near/post/q': quoted, 'other.near/post/z': quoted },
    };
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(true);
  });

  it('repaints a block when that post engagement row changes', () => {
    const prev = props({
      'ada.near:1': { ...EMPTY_POST_ENGAGEMENT, reactionCount: 1 },
    });
    const next = props({
      'ada.near:1': { ...EMPTY_POST_ENGAGEMENT, reactionCount: 2 },
    });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(false);
  });

  it('repaints a block when a write handler is a new function', () => {
    const onReply = () => undefined;
    const prev = {
      ...props({ 'ada.near:1': EMPTY_POST_ENGAGEMENT }),
      onReply,
    };
    const next = {
      ...props({ 'ada.near:1': EMPTY_POST_ENGAGEMENT }),
      onReply: () => undefined,
    };
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(false);
    expect(
      feedThreadBlockPropsEqual(prev, {
        ...props({ 'ada.near:1': EMPTY_POST_ENGAGEMENT }),
        onReply,
      })
    ).toBe(true);
  });
});
