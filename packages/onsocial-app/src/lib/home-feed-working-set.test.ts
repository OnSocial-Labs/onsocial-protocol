import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  HOME_FEED_TRIM_NEAR_TOP_PX,
  HOME_FEED_WORKING_SET_POSTS,
  homeFeedMemoryTrimNeedsScrollAnchor,
  planHomeFeedMemoryTrim,
  trimHomeFeedWorkingSetKeepingHead,
} from './home-feed-working-set';

function row(postId: string, extra: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId,
    blockHeight: 1,
    blockTimestamp: 1,
    value: JSON.stringify({ text: postId }),
    ...extra,
  } as PostRow;
}

function ids(posts: readonly PostRow[]): string[] {
  return posts.map((post) => post.postId);
}

describe('trimHomeFeedWorkingSetKeepingHead', () => {
  it('keeps the newest head and drops the far-below tail', () => {
    const posts = Array.from({ length: 5 }, (_, i) => row(`p${i}`));
    const { posts: kept, dropped } = trimHomeFeedWorkingSetKeepingHead(
      posts,
      3
    );
    expect(kept.map((p) => p.postId)).toEqual(['p0', 'p1', 'p2']);
    expect(dropped.map((p) => p.postId)).toEqual(['p3', 'p4']);
  });

  it('is a no-op under the cap', () => {
    const posts = [row('a'), row('b')];
    expect(trimHomeFeedWorkingSetKeepingHead(posts, 10)).toEqual({
      posts,
      dropped: [],
    });
  });
});

describe('HOME_FEED_WORKING_SET_POSTS', () => {
  it('defaults above the session persist size', () => {
    expect(HOME_FEED_WORKING_SET_POSTS).toBeGreaterThanOrEqual(120);
  });
});

describe('planHomeFeedMemoryTrim', () => {
  it('keeps the head when the reader is still near the top', () => {
    const posts = Array.from({ length: 8 }, (_, index) => row(`p${index}`));
    const trimmed = planHomeFeedMemoryTrim({
      posts,
      scrollTop: HOME_FEED_TRIM_NEAR_TOP_PX,
      max: 5,
    });
    expect(ids(trimmed.posts)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(trimmed.droppedHead).toEqual([]);
    expect(ids(trimmed.droppedTail)).toEqual(['p5', 'p6', 'p7']);
  });

  it('keeps already-loaded newest posts once the reader has scrolled down', () => {
    const posts = Array.from({ length: 10 }, (_, index) => row(`p${index}`));
    const trimmed = planHomeFeedMemoryTrim({
      posts,
      scrollTop: HOME_FEED_TRIM_NEAR_TOP_PX + 1,
      max: 5,
    });
    expect(trimmed.posts).toBe(posts);
    expect(trimmed.droppedHead).toEqual([]);
    expect(trimmed.droppedTail).toEqual([]);
  });

  it('is a no-op under the cap', () => {
    const posts = [row('a'), row('b')];
    const trimmed = planHomeFeedMemoryTrim({
      posts,
      scrollTop: 4000,
      max: 10,
    });
    expect(trimmed.posts).toBe(posts);
    expect(trimmed.droppedHead).toEqual([]);
    expect(trimmed.droppedTail).toEqual([]);
  });
});

describe('homeFeedMemoryTrimNeedsScrollAnchor', () => {
  it('is true only when the head dropped', () => {
    expect(
      homeFeedMemoryTrimNeedsScrollAnchor({
        droppedHead: [row('a')],
      })
    ).toBe(true);
    expect(
      homeFeedMemoryTrimNeedsScrollAnchor({
        droppedHead: [],
      })
    ).toBe(false);
  });
});

describe('home feed trim bounds', () => {
  it('publishes the near-top scroll line', () => {
    expect(HOME_FEED_TRIM_NEAR_TOP_PX).toBe(480);
  });
});
