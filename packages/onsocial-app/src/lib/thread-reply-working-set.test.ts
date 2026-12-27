import { describe, expect, it } from 'vitest';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import {
  planThreadReplyMemoryTrim,
  THREAD_REPLY_TRIM_NEAR_TOP_PX,
  THREAD_REPLY_WORKING_SET,
  threadReplyTreeAfterMemoryTrim,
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
  it('keeps the conversation head near the top and drops the far tail', () => {
    const replies = Array.from({ length: 8 }, (_, index) => row(`r${index}`));
    const trimmed = planThreadReplyMemoryTrim({
      replies,
      scrollTop: THREAD_REPLY_TRIM_NEAR_TOP_PX,
      sort: 'relevant',
      max: 5,
    });
    expect(trimmed.replies.map((reply) => reply.postId)).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(trimmed.droppedTail.map((reply) => reply.postId)).toEqual([
      'r5',
      'r6',
      'r7',
    ]);
  });

  it('keeps already-loaded replies once the reader has scrolled down', () => {
    const replies = Array.from({ length: 8 }, (_, index) => row(`r${index}`));
    const trimmed = planThreadReplyMemoryTrim({
      replies,
      scrollTop: THREAD_REPLY_TRIM_NEAR_TOP_PX + 1,
      sort: 'relevant',
      max: 5,
    });
    expect(trimmed.replies).toBe(replies);
    expect(trimmed.droppedTail).toEqual([]);
  });

  it('leaves ranked sorts alone', () => {
    const replies = Array.from({ length: 8 }, (_, index) => row(`r${index}`));
    const trimmed = planThreadReplyMemoryTrim({
      replies,
      scrollTop: 0,
      sort: 'recent',
      max: 5,
    });
    expect(trimmed.replies).toBe(replies);
    expect(trimmed.droppedTail).toEqual([]);
  });

  it('defaults above the reply page size', () => {
    expect(THREAD_REPLY_WORKING_SET).toBeGreaterThanOrEqual(120);
  });
});

describe('threadReplyTreeAfterMemoryTrim', () => {
  it('drops trimmed descendants and keeps the surviving branch', () => {
    const tree = [node('r0', [node('r0-child')]), node('r1'), node('r2')];
    const kept = threadReplyTreeAfterMemoryTrim(tree, [
      row('r0'),
      row('r0-child'),
    ]);
    expect(kept.map((entry) => entry.post.postId)).toEqual(['r0']);
    expect(kept[0]?.replies.map((entry) => entry.post.postId)).toEqual([
      'r0-child',
    ]);
  });

  it('keeps nested replies and quotes of direct replies that survived the trim', () => {
    const tree = [
      node(
        'r0',
        [node('r0-child', [node('r0-grandchild')])],
        [node('r0-quote')]
      ),
      node('r1', [node('r1-child')], [node('r1-quote')]),
      node('r2'),
    ];
    const kept = threadReplyTreeAfterMemoryTrim(tree, [row('r0'), row('r1')]);
    expect(kept.map((entry) => entry.post.postId)).toEqual(['r0', 'r1']);
    expect(kept[0]?.replies.map((entry) => entry.post.postId)).toEqual([
      'r0-child',
    ]);
    expect(
      kept[0]?.replies[0]?.replies.map((entry) => entry.post.postId)
    ).toEqual(['r0-grandchild']);
    expect(kept[0]?.quotes.map((entry) => entry.post.postId)).toEqual([
      'r0-quote',
    ]);
    expect(kept[1]?.replies.map((entry) => entry.post.postId)).toEqual([
      'r1-child',
    ]);
    expect(kept[1]?.quotes.map((entry) => entry.post.postId)).toEqual([
      'r1-quote',
    ]);
  });
});
