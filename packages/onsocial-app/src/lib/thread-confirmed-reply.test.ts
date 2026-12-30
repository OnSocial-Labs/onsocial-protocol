import { describe, expect, it } from 'vitest';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import { buildReplyRows, leafThreadNode } from '@/lib/thread-display';
import {
  feedOriginSeedLocalReplies,
  graftConfirmedReply,
  replyBelongsToThread,
  threadHasConfirmedReply,
  ungraftThreadReply,
  withConfirmedLocalsInThreadPage,
  withIndexedTimestamp,
} from '@/lib/thread-confirmed-reply';

function post(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    value: `{"v":1,"text":"${postId}"}`,
    blockHeight: 1,
    blockTimestamp: 1,
    ...extra,
  };
}

describe('graftConfirmedReply', () => {
  const rootPath = 'alice.near/post/root';

  it('appends a root-targeted reply at the tail (dock seat)', () => {
    const bob = post('bob.near', 'reply-one');
    const tree: ThreadNode[] = [leafThreadNode(bob, 'bob.near/post/reply-one')];
    const reply = post('dave.near', 'r1', {
      parentPath: rootPath,
      parentAuthor: 'alice.near',
    });
    const next = graftConfirmedReply(tree, reply, rootPath);
    expect(next).toHaveLength(2);
    expect(postKey(next[0]!.post)).toBe(postKey(bob));
    expect(postKey(next[1]!.post)).toBe(postKey(reply));
  });

  it('grafts a nested reply under its painted parent', () => {
    const bob = post('bob.near', 'reply-one');
    const tree: ThreadNode[] = [leafThreadNode(bob, 'bob.near/post/reply-one')];
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
      parentAuthor: 'bob.near',
    });
    const next = graftConfirmedReply(tree, nested, rootPath);
    expect(next[0]!.replies).toHaveLength(1);
    expect(postKey(next[0]!.replies[0]!.post)).toBe(postKey(nested));
  });

  it('counts the new reply on its parent', () => {
    const bob = post('bob.near', 'reply-one', { replyCount: 2 });
    const tree: ThreadNode[] = [leafThreadNode(bob, 'bob.near/post/reply-one')];
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
    });
    expect(
      graftConfirmedReply(tree, nested, rootPath)[0]!.post.replyCount
    ).toBe(3);
  });

  it('does not remount identity when the same reply is grafted again', () => {
    const reply = post('dave.near', 'r1', {
      parentPath: rootPath,
      parentAuthor: 'alice.near',
    });
    const first = graftConfirmedReply([], reply, rootPath);
    expect(threadHasConfirmedReply(first, reply)).toBe(true);
    const again = graftConfirmedReply(first, reply, rootPath);
    expect(again).toBe(first);
  });
});

describe('confirmed reply placement', () => {
  const rootPath = 'alice.near/post/root';
  const bob = post('bob.near', 'reply-one');
  const tree = () => [leafThreadNode(bob, 'bob.near/post/reply-one')];

  it('leaves out a reply that belongs to another thread', () => {
    const current = tree();
    const foreign = post('dave.near', 'r1', {
      parentPath: 'carol.near/post/other',
    });
    expect(replyBelongsToThread(current, foreign, rootPath)).toBe(false);
    expect(graftConfirmedReply(current, foreign, rootPath)).toBe(current);
  });

  it('leads a Newest list', () => {
    const reply = post('dave.near', 'r1', { parentPath: rootPath });
    const next = graftConfirmedReply(tree(), reply, rootPath, 'newest');
    expect(next.map((node) => node.post.postId)).toEqual(['r1', 'reply-one']);
  });

  it('keeps the viewer nested reply visible under its parent', () => {
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
      parentAuthor: 'bob.near',
      blockHeight: 0,
    });
    const rows = buildReplyRows(
      graftConfirmedReply(tree(), nested, rootPath),
      'alice.near',
      { viewer: 'dave.near' }
    );
    expect(
      rows.map((row) => (row.kind === 'post' ? row.post.postId : 'more'))
    ).toEqual(['reply-one', 'nested']);
    expect(rows[1]).toMatchObject({ kind: 'post', connectedToPrevious: true });
  });

  it('stores an optimistic time in nanoseconds', () => {
    const ms = 1_790_000_000_000;
    const reply = withIndexedTimestamp(
      post('dave.near', 'r1', { blockTimestamp: ms })
    );
    expect(reply.blockTimestamp).toBe(ms * 1_000_000);
    expect(withIndexedTimestamp(reply)).toBe(reply);
  });
});

describe('ungraftThreadReply', () => {
  it('drops a sending reply that never landed', () => {
    const rootPath = 'alice.near/post/root';
    const reply = post('dave.near', 'mine', {
      parentPath: rootPath,
      parentAuthor: 'alice.near',
    });
    const tree = graftConfirmedReply([], reply, rootPath);
    expect(ungraftThreadReply(tree, postKey(reply))).toEqual([]);
  });
});

describe('feedOriginSeedLocalReplies', () => {
  it('keeps feed-open seeds and ignores SSR pages', () => {
    const seed = post('dave.near', 'mine', { blockHeight: 0 });
    expect(
      feedOriginSeedLocalReplies({
        replies: [seed],
      })
    ).toEqual([withIndexedTimestamp(seed)]);
    expect(
      feedOriginSeedLocalReplies({
        replies: [seed],
        directRepliesResolved: true,
      })
    ).toEqual([]);
    expect(feedOriginSeedLocalReplies(null)).toEqual([]);
  });
});

describe('withConfirmedLocalsInThreadPage', () => {
  const rootPath = 'alice.near/post/root';

  it('merges locals into a first-page session snapshot', () => {
    const bob = post('bob.near', 'older');
    const seed = post('dave.near', 'mine', {
      parentPath: rootPath,
      parentAuthor: 'alice.near',
      blockHeight: 0,
    });
    const page = withConfirmedLocalsInThreadPage(
      {
        replies: [bob],
        replyTree: [leafThreadNode(bob, 'bob.near/post/older')],
      },
      [seed],
      rootPath
    );
    expect(page.replies.map((row) => row.postId)).toEqual(['older', 'mine']);
    expect(page.replyTree.map((node) => node.post.postId)).toEqual([
      'older',
      'mine',
    ]);
  });
});
