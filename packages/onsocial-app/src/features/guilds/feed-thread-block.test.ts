import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { feedThreadBlockPropsEqual } from '@/features/guilds/feed-thread-block';
import { EMPTY_POST_ENGAGEMENT } from '@/hooks/use-post-engagement';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import type { PollTally } from '@/lib/poll-votes';

const post = {
  accountId: 'ada.near',
  postId: '1',
  value: '',
  blockHeight: 1,
} as PostRow;

const original = {
  accountId: 'bob.near',
  postId: '9',
  value: '{"v":1,"text":"original"}',
  blockHeight: 1,
  refPath: 'dave.near/post/3',
} as PostRow;

const quoted = {
  accountId: 'dave.near',
  postId: '3',
  value: '{"v":1,"text":"quoted"}',
  blockHeight: 1,
} as PostRow;

const bareRepost = {
  accountId: 'carol.near',
  postId: '2',
  value: '{"v":1,"text":""}',
  blockHeight: 1,
  refType: 'repost',
  refPath: 'bob.near/post/9',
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

function profile(accountId: string, displayName: string): PostAuthorProfile {
  return { accountId, displayName, avatarUrl: null };
}

const carolProfile = profile('carol.near', 'Carol');
const bobProfile = profile('bob.near', 'Bob');
const daveProfile = profile('dave.near', 'Dave');
const bobbyProfile = profile('bob.near', 'Bobby');
const davidProfile = profile('dave.near', 'David');
const bareRepostBlock = [bareRepost];
const bareRepostProfiles = {
  'carol.near': carolProfile,
  'bob.near': bobProfile,
  'dave.near': daveProfile,
};
const bareRepostQuotedPosts = {
  'bob.near/post/9': original,
  'dave.near/post/3': quoted,
};
const originalEngagement = { ...EMPTY_POST_ENGAGEMENT, reactionCount: 1 };
const originalEngagementNext = { ...EMPTY_POST_ENGAGEMENT, reactionCount: 2 };
const bareRepostEngagement = {
  'carol.near:2': EMPTY_POST_ENGAGEMENT,
  'bob.near:9': originalEngagement,
  'dave.near:3': EMPTY_POST_ENGAGEMENT,
};
const isSavePending = () => false;
const isSharePending = () => false;
const isPollVotePending = () => false;
const pollTally: PollTally = {
  counts: [1, 0],
  total: 1,
  viewerOptionIndex: 0,
};
const pollTallyForOriginal = (row: PostRow) =>
  row.postId === '9' ? pollTally : undefined;

function bareRepostProps(
  over: Partial<Parameters<typeof feedThreadBlockPropsEqual>[0]> = {}
): Parameters<typeof feedThreadBlockPropsEqual>[0] {
  return {
    block: bareRepostBlock,
    postAuthorProfiles: bareRepostProfiles,
    quotedPosts: bareRepostQuotedPosts,
    engagement: bareRepostEngagement,
    isReactionPending,
    isSavePending,
    isSharePending,
    onToggleReaction,
    ...over,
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

  it('skips a bare repost when the painted original card did not change', () => {
    const prev = bareRepostProps();
    const next = bareRepostProps({
      engagement: {
        ...bareRepostEngagement,
        'other.near:8': EMPTY_POST_ENGAGEMENT,
      },
    });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(true);
  });

  it('repaints a bare repost when the painted original engagement changes', () => {
    const prev = bareRepostProps();
    const next = bareRepostProps({
      engagement: {
        ...bareRepostEngagement,
        'bob.near:9': originalEngagementNext,
      },
    });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(false);
  });

  it('repaints a bare repost when the painted original author profile changes', () => {
    const prev = bareRepostProps();
    const next = bareRepostProps({
      postAuthorProfiles: {
        ...bareRepostProfiles,
        'bob.near': bobbyProfile,
      },
    });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(false);
  });

  it('repaints a bare repost when the painted original quote or quoteSettled changes', () => {
    const quoteSettledPending = () => false;
    const quoteSettledOriginal = (row: PostRow) => row.postId === '9';
    const prev = bareRepostProps({
      quoteSettled: quoteSettledPending,
    });
    const settled = bareRepostProps({
      quoteSettled: quoteSettledOriginal,
    });
    expect(feedThreadBlockPropsEqual(prev, settled)).toBe(false);

    const nextQuote = { ...quoted, value: '{"v":1,"text":"updated quote"}' };
    const quotedChanged = bareRepostProps({
      quotedPosts: {
        ...bareRepostQuotedPosts,
        'dave.near/post/3': nextQuote,
      },
    });
    expect(feedThreadBlockPropsEqual(bareRepostProps(), quotedChanged)).toBe(
      false
    );
  });

  it('repaints a bare repost when the quoted author of the painted original changes', () => {
    const prev = bareRepostProps();
    const next = bareRepostProps({
      postAuthorProfiles: {
        ...bareRepostProfiles,
        'dave.near': davidProfile,
      },
    });
    expect(feedThreadBlockPropsEqual(prev, next)).toBe(false);
  });

  it('repaints a bare repost when painted original reaction, save, or share is pending', () => {
    const prev = bareRepostProps();
    expect(
      feedThreadBlockPropsEqual(
        prev,
        bareRepostProps({
          isReactionPending: (row) => row.postId === '9',
        })
      )
    ).toBe(false);
    expect(
      feedThreadBlockPropsEqual(
        prev,
        bareRepostProps({
          isSavePending: (row) => row.postId === '9',
        })
      )
    ).toBe(false);
    expect(
      feedThreadBlockPropsEqual(
        prev,
        bareRepostProps({
          isSharePending: (row) => row.postId === '9',
        })
      )
    ).toBe(false);
  });

  it('repaints a bare repost when the painted original poll tally or pending changes', () => {
    const prev = bareRepostProps({
      pollTallyFor: pollTallyForOriginal,
      isPollVotePending,
    });
    const nextTallyValue: PollTally = {
      ...pollTally,
      total: 2,
      counts: [2, 0],
    };
    const nextTally = bareRepostProps({
      pollTallyFor: (row) => (row.postId === '9' ? nextTallyValue : undefined),
      isPollVotePending,
    });
    expect(feedThreadBlockPropsEqual(prev, nextTally)).toBe(false);

    const pending = bareRepostProps({
      pollTallyFor: pollTallyForOriginal,
      isPollVotePending: (row) => row.postId === '9',
    });
    expect(feedThreadBlockPropsEqual(prev, pending)).toBe(false);
  });
});
