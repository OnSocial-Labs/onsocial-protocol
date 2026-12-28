import { describe, expect, it } from 'vitest';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import {
  planThreadReplyMemoryTrim,
  THREAD_REPLY_TRIM_NEAR_TOP_PX,
  THREAD_REPLY_WORKING_SET,
} from './thread-reply-working-set';

function row(postId: string): PostRow {
  return {
    accountId: 'alice.near',
    postId,
    blockHeight: 1,
    blockTimestamp: 1,
    value: JSON.stringify({ text: postId }),
  } as PostRow;
}

function node(
  postId: string,
  replies: ThreadNode[] = [],
  quotes: ThreadNode[] = []
): ThreadNode {
  return {
    post: row(postId),
    path: `alice.near/post/${postId}`,
    edge: 'reply',
    depth: 1,
    replies,
    quotes,
  };
}

describe('planThreadReplyMemoryTrim', () => {
  const tree = () =>
    Array.from({ length: 8 }, (_, index) =>
      node(`r${index}`, [node(`r${index}-child`)])
    );

  it('keeps the head with its nested replies and drops the far tail', () => {
    const trimmed = planThreadReplyMemoryTrim({
      tree: tree(),
      scrollTop: THREAD_REPLY_TRIM_NEAR_TOP_PX,
      max: 5,
    });
    expect(trimmed?.tree.map((entry) => entry.post.postId)).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(trimmed?.tree[0]?.replies.map((entry) => entry.post.postId)).toEqual(
      ['r0-child']
    );
    expect(trimmed?.droppedTail.map((reply) => reply.postId)).toEqual([
      'r5',
      'r6',
      'r7',
    ]);
    expect(trimmed?.cursor).toEqual({
      blockHeight: 1,
      path: 'alice.near/post/r4',
      offset: 5,
    });
  });

  it('keeps already-loaded replies once the reader has scrolled down', () => {
    expect(
      planThreadReplyMemoryTrim({
        tree: tree(),
        scrollTop: THREAD_REPLY_TRIM_NEAR_TOP_PX + 1,
        max: 5,
      })
    ).toBeNull();
  });

  it('does not trim onto a reply the indexer has not seen', () => {
    const list = tree();
    list[4] = { ...list[4]!, post: { ...list[4]!.post, blockHeight: 0 } };
    expect(
      planThreadReplyMemoryTrim({ tree: list, scrollTop: 0, max: 5 })
    ).toBeNull();
  });

  it('defaults above the reply page size', () => {
    expect(THREAD_REPLY_WORKING_SET).toBeGreaterThanOrEqual(120);
  });
});
