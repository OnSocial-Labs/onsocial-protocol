import { describe, expect, it } from 'vitest';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import { postKey } from '@/features/home/post-card';
import { buildReplyRows, leafThreadNode } from '@/lib/thread-display';
import {
  feedOriginSeedLocalReplies,
  graftConfirmedReply,
  paintedReplyPosts,
  threadHasConfirmedReply,
  withConfirmedLocalReplyRows,
  withConfirmedLocalsInThreadPage,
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
    const tree: ThreadNode[] = [
      leafThreadNode(bob, 'bob.near/post/reply-one'),
    ];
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
    const tree: ThreadNode[] = [
      leafThreadNode(bob, 'bob.near/post/reply-one'),
    ];
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
      parentAuthor: 'bob.near',
    });
    const next = graftConfirmedReply(tree, nested, rootPath);
    expect(next[0]!.replies).toHaveLength(1);
    expect(postKey(next[0]!.replies[0]!.post)).toBe(postKey(nested));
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

describe('withConfirmedLocalReplyRows', () => {
  const rootPath = 'alice.near/post/root';

  it('splices a nested local under its painted parent', () => {
    const bob = post('bob.near', 'reply-one');
    const rows = buildReplyRows(
      [leafThreadNode(bob, 'bob.near/post/reply-one')],
      'alice.near'
    );
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
      parentAuthor: 'bob.near',
      blockHeight: 0,
    });
    const next = withConfirmedLocalReplyRows(rows, [nested], [], rootPath);
    expect(next.map((row) => (row.kind === 'post' ? row.post.postId : 'more')))
      .toEqual(['reply-one', 'nested']);
    expect(next[1]).toMatchObject({
      kind: 'post',
      connectedToPrevious: true,
    });
  });

  it('keeps nested locals when the fold model would hide them in the tree', () => {
    const bob = post('bob.near', 'reply-one');
    const nested = post('dave.near', 'nested', {
      parentPath: 'bob.near/post/reply-one',
      parentAuthor: 'bob.near',
      blockHeight: 0,
    });
    const tree = graftConfirmedReply(
      [leafThreadNode(bob, 'bob.near/post/reply-one')],
      nested,
      rootPath
    );
    const rows = buildReplyRows(tree, 'alice.near');
    // Fold model paints Bob only — Dave is in the tree but not in rows.
    expect(paintedReplyPosts(rows).map((p) => p.postId)).toEqual(['reply-one']);
    const next = withConfirmedLocalReplyRows(rows, [nested], paintedReplyPosts(rows), rootPath);
    expect(next.some((row) => row.kind === 'post' && row.post.postId === 'nested')).toBe(
      true
    );
  });

  it('keeps a feed-origin seed visible after first-page wipe', () => {
    const seed = post('dave.near', 'mine', {
      parentPath: rootPath,
      parentAuthor: 'alice.near',
      blockHeight: 0,
    });
    const bob = post('bob.near', 'older');
    const wipedTree = [leafThreadNode(bob, 'bob.near/post/older')];
    const wipedRows = buildReplyRows(wipedTree, 'alice.near');
    const next = withConfirmedLocalReplyRows(
      wipedRows,
      [seed],
      paintedReplyPosts(wipedRows),
      rootPath
    );
    expect(
      next.map((row) => (row.kind === 'post' ? row.post.postId : 'more'))
    ).toEqual(['older', 'mine']);
  });
});

describe('feedOriginSeedLocalReplies', () => {
  it('keeps feed-open seeds and ignores SSR pages', () => {
    const seed = post('dave.near', 'mine', { blockHeight: 0 });
    expect(
      feedOriginSeedLocalReplies({
        replies: [seed],
      })
    ).toEqual([seed]);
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
