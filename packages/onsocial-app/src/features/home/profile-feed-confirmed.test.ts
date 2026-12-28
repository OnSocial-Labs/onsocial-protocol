// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  applyConfirmedPersonalPostToProfileFeed,
  mergeProfileFeedReadySeed,
  replayBufferedPersonalPostsOnProfileFeed,
} from '@/features/home/profile-feed-confirmed';
import { insertOptimisticFeedPost } from '@/features/home/personal-feed-list';
import {
  clearPersonalPostConfirmedBuffer,
  dispatchPersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';
import {
  clearDeletedPersonalPosts,
  dispatchPersonalPostDeleted,
} from '@/features/home/personal-post-delete';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
    ...extra,
  };
}

afterEach(() => {
  clearPersonalPostConfirmedBuffer();
  clearDeletedPersonalPosts();
});

describe('profile feed confirmed personal posts', () => {
  it('prepends a matching author root and ignores other accounts, replies, and reposts', () => {
    const current = [row('alice.near', 'older')];
    const root = row('alice.near', 'fresh');
    const next = applyConfirmedPersonalPostToProfileFeed(
      current,
      root,
      'alice.near'
    );
    expect(next.map((post) => post.postId)).toEqual(['fresh', 'older']);

    expect(
      applyConfirmedPersonalPostToProfileFeed(
        current,
        row('bob.near', 'theirs'),
        'alice.near'
      ).map((post) => post.postId)
    ).toEqual(['older']);

    expect(
      applyConfirmedPersonalPostToProfileFeed(
        current,
        row('alice.near', 'reply', { parentPath: 'alice.near/post/older' }),
        'alice.near'
      ).map((post) => post.postId)
    ).toEqual(['older']);

    expect(
      applyConfirmedPersonalPostToProfileFeed(
        current,
        row('alice.near', 'share', { refType: 'repost' }),
        'alice.near'
      ).map((post) => post.postId)
    ).toEqual(['older']);
  });

  it('prepends a matching author quote that has no parentPath', () => {
    const current = [row('alice.near', 'older')];
    const quote = row('alice.near', 'cite', {
      refType: 'post',
      refPath: 'bob.near/post/src',
    });
    expect(
      applyConfirmedPersonalPostToProfileFeed(current, quote, 'alice.near').map(
        (post) => post.postId
      )
    ).toEqual(['cite', 'older']);
  });

  it('does not insert the same confirmed post twice', () => {
    const current = [row('alice.near', 'older')];
    const root = row('alice.near', 'fresh');
    const once = applyConfirmedPersonalPostToProfileFeed(
      current,
      root,
      'alice.near'
    );
    const twice = applyConfirmedPersonalPostToProfileFeed(
      once,
      root,
      'alice.near'
    );
    expect(twice.map((post) => post.postId)).toEqual(['fresh', 'older']);
    expect(twice.filter((post) => post.postId === 'fresh')).toHaveLength(1);
  });

  it('keeps a freshly confirmed post when readySeed hydrates without it', () => {
    const confirmed = row('alice.near', 'fresh');
    dispatchPersonalPostConfirmed(confirmed);
    const current = [confirmed, row('alice.near', 'stale-local')];
    const seed = [row('alice.near', 'seed-a'), row('alice.near', 'seed-b')];
    const merged = mergeProfileFeedReadySeed(current, seed, 'alice.near');
    expect(merged.map((post) => post.postId)).toEqual([
      'fresh',
      'seed-a',
      'seed-b',
    ]);
  });

  it('does not duplicate a confirmed post that the seed already includes', () => {
    const confirmed = row('alice.near', 'fresh');
    dispatchPersonalPostConfirmed(confirmed);
    const seed = [confirmed, row('alice.near', 'seed-a')];
    const merged = mergeProfileFeedReadySeed([confirmed], seed, 'alice.near');
    expect(merged.map((post) => post.postId)).toEqual(['fresh', 'seed-a']);
    expect(merged.filter((post) => post.postId === 'fresh')).toHaveLength(1);
  });

  it('replays buffered confirmed posts for this author onto an empty first mount', () => {
    const buffered = [
      row('alice.near', 'fresh'),
      row('bob.near', 'theirs'),
      row('alice.near', 'reply', { parentPath: 'bob.near/post/x' }),
    ];
    const next = replayBufferedPersonalPostsOnProfileFeed(
      [],
      buffered,
      'alice.near'
    );
    expect(next.map((post) => post.postId)).toEqual(['fresh']);
  });

  it('does not replay a confirmed post after it was deleted', () => {
    const confirmed = row('alice.near', 'fresh');
    dispatchPersonalPostConfirmed(confirmed);
    dispatchPersonalPostDeleted(confirmed);
    const merged = mergeProfileFeedReadySeed(
      [confirmed],
      [row('alice.near', 'seed-a')],
      'alice.near'
    );
    expect(merged.map((post) => post.postId)).toEqual(['seed-a']);
  });
});

describe('HomeFeed confirmed insert dedup', () => {
  it('keeps a single row when composer onConfirmed and the personal-post event both insert', () => {
    const existing = [row('bob.near', 'other')];
    const confirmed = row('alice.near', 'fresh');
    const afterComposer = insertOptimisticFeedPost(existing, confirmed);
    const afterEvent = insertOptimisticFeedPost(afterComposer, confirmed);
    expect(afterEvent.map((post) => post.postId)).toEqual(['fresh', 'other']);
    expect(afterEvent.filter((post) => post.postId === 'fresh')).toHaveLength(
      1
    );
  });
});
