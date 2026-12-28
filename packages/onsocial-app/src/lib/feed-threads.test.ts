import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import {
  assignStableFeedBlockKeys,
  coalesceFeedThreads,
  feedBlockTipKey,
  feedVisibleThreadSeedReplies,
  homeFeedPostsForSessionPersist,
} from './feed-threads';

function post(overrides: Partial<PostRow> & Pick<PostRow, 'postId'>): PostRow {
  return {
    accountId: 'alice.near',
    value: '{"text":"hi"}',
    blockHeight: 1,
    blockTimestamp: 1,
    groupId: 'dao',
    ...overrides,
  };
}

const parentPathFor = (author: string, postId: string) =>
  `${author}/groups/dao/content/post/${postId}`;

describe('coalesceFeedThreads', () => {
  it('keeps unrelated posts as single blocks', () => {
    const a = post({ postId: 'a' });
    const b = post({ postId: 'b', accountId: 'bob.near' });

    expect(coalesceFeedThreads([a, b])).toEqual([
      { posts: [a] },
      { posts: [b] },
    ]);
  });

  it('joins a self-reply when Pulse listed the original first', () => {
    const parent = post({ postId: 'root', blockTimestamp: 1 });
    const reply = post({
      postId: 'r1',
      blockTimestamp: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([parent, reply])).toEqual([
      { posts: [parent, reply] },
    ]);
  });

  it('joins a self-reply with its parent, parent first', () => {
    const parent = post({ postId: 'root', blockTimestamp: 1 });
    const reply = post({
      postId: 'r1',
      blockTimestamp: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    // Newest-first feed: reply appears before its parent.
    expect(coalesceFeedThreads([reply, parent])).toEqual([
      { posts: [parent, reply] },
    ]);
  });

  it('hides cross-author replies from the feed', () => {
    const parent = post({ postId: 'root', accountId: 'bob.near' });
    const reply = post({
      postId: 'r1',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });

    // The reply lives on bob's thread page; the feed keeps only his post.
    expect(coalesceFeedThreads([reply, parent])).toEqual([{ posts: [parent] }]);
  });

  it('keeps cross-author replies when includeForeignReplies is set', () => {
    const parent = post({ postId: 'root', accountId: 'bob.near' });
    const reply = post({
      postId: 'r1',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });

    expect(
      coalesceFeedThreads([reply, parent], { includeForeignReplies: true })
    ).toEqual([{ posts: [reply] }, { posts: [parent] }]);
  });

  it('tucks a stood-with reply under the parent post', () => {
    const parent = post({ postId: 'root', accountId: 'bob.near' });
    const reply = post({
      postId: 'r1',
      accountId: 'alice.near',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });

    expect(
      coalesceFeedThreads([reply, parent], {
        stoodWithAccountIds: new Set(['alice.near']),
      })
    ).toEqual([{ posts: [parent], standingPeek: reply }]);
  });

  it('shows only the newest stood-with reply with a coil tail for longer chains', () => {
    const bobsPost = post({ postId: 'root', accountId: 'bob.near' });
    const aliceReply = post({
      postId: 'r1',
      accountId: 'alice.near',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });
    const aliceFollowUp = post({
      postId: 'r2',
      accountId: 'alice.near',
      blockTimestamp: 3,
      parentPath: parentPathFor('alice.near', 'r1'),
      parentAuthor: 'alice.near',
    });

    expect(
      coalesceFeedThreads([aliceFollowUp, aliceReply, bobsPost], {
        stoodWithAccountIds: new Set(['alice.near']),
      })
    ).toEqual([
      {
        posts: [bobsPost],
        standingPeek: aliceFollowUp,
        standingHidden: [aliceReply],
      },
    ]);
  });

  it('keeps the newest stood-with reply when several accounts reply to one parent', () => {
    const parent = post({
      postId: 'root',
      accountId: 'bob.near',
      blockTimestamp: 1,
    });
    const aliceReply = post({
      postId: 'alice-r',
      accountId: 'alice.near',
      blockTimestamp: 2,
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });
    const carolReply = post({
      postId: 'carol-r',
      accountId: 'carol.near',
      blockTimestamp: 4,
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });
    const daveReply = post({
      postId: 'dave-r',
      accountId: 'dave.near',
      blockTimestamp: 3,
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });

    expect(
      coalesceFeedThreads([carolReply, daveReply, aliceReply, parent], {
        stoodWithAccountIds: new Set(['alice.near', 'carol.near', 'dave.near']),
      })
    ).toEqual([{ posts: [parent], standingPeek: carolReply }]);
  });

  it('tucks a newer stood-with reply under the post it answers', () => {
    const root = post({ postId: 'root', blockTimestamp: 1 });
    const r2 = post({
      postId: 'r2',
      blockTimestamp: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });
    const r3 = post({
      postId: 'r3',
      blockTimestamp: 3,
      parentPath: parentPathFor('alice.near', 'r2'),
      parentAuthor: 'alice.near',
    });
    const r4 = post({
      postId: 'r4',
      blockTimestamp: 4,
      parentPath: parentPathFor('alice.near', 'r3'),
      parentAuthor: 'alice.near',
    });
    const r5 = post({
      postId: 'r5',
      blockTimestamp: 5,
      parentPath: parentPathFor('alice.near', 'r4'),
      parentAuthor: 'alice.near',
    });
    const bobReply = post({
      postId: 'bob-r',
      accountId: 'bob.near',
      blockTimestamp: 6,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    expect(
      coalesceFeedThreads([bobReply, r5, r4, r3, r2, root], {
        stoodWithAccountIds: new Set(['bob.near']),
      })
    ).toEqual([
      {
        posts: [root],
        standingPeek: bobReply,
      },
    ]);
    const underR2 = {
      ...bobReply,
      parentPath: parentPathFor('alice.near', 'r2'),
    };
    expect(
      coalesceFeedThreads([underR2, r5, r4, r3, r2, root], {
        stoodWithAccountIds: new Set(['bob.near']),
      })
    ).toEqual([{ posts: [root, r2], standingPeek: underR2 }]);
    const older = { ...bobReply, blockTimestamp: 0 };
    expect(
      coalesceFeedThreads([root, r2, older], {
        stoodWithAccountIds: new Set(['bob.near']),
      })
    ).toEqual([{ posts: [root, r2] }]);
  });

  it('hides a self-thread rooted in a reply to someone else', () => {
    const bobsPost = post({ postId: 'root', accountId: 'bob.near' });
    const aliceReply = post({
      postId: 'r1',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });
    const aliceFollowUp = post({
      postId: 'r2',
      parentPath: parentPathFor('alice.near', 'r1'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([aliceFollowUp, aliceReply, bobsPost])).toEqual([
      { posts: [bobsPost] },
    ]);
  });

  it('anchors the block at the newest member position', () => {
    const other = post({ postId: 'x', accountId: 'bob.near' });
    const parent = post({ postId: 'root' });
    const reply = post({
      postId: 'r1',
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([reply, other, parent])).toEqual([
      { posts: [parent, reply] },
      { posts: [other] },
    ]);
  });

  it('walks multi-level self-thread chains', () => {
    const a = post({ postId: 'a' });
    const b = post({
      postId: 'b',
      parentPath: parentPathFor('alice.near', 'a'),
      parentAuthor: 'alice.near',
    });
    const c = post({
      postId: 'c',
      parentPath: parentPathFor('alice.near', 'b'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([c, b, a])).toEqual([{ posts: [a, b, c] }]);
  });

  it('joins a self-reply when group vs personal parent paths disagree', () => {
    const parent = post({ postId: 'root', groupId: 'dao' });
    const reply = post({
      postId: 'r1',
      parentPath: 'alice.near/post/root',
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([reply, parent])).toEqual([
      { posts: [parent, reply] },
    ]);
  });

  it('keeps a self-reply alone when the parent is not on this page', () => {
    const reply = post({
      postId: 'r1',
      parentPath: parentPathFor('alice.near', 'off-page'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([reply])).toEqual([{ posts: [reply] }]);
  });

  it('gives the parent to the newest sibling only', () => {
    const parent = post({ postId: 'root' });
    const newer = post({
      postId: 'r2',
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });
    const older = post({
      postId: 'r1',
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([newer, older, parent])).toEqual([
      { posts: [parent, newer] },
    ]);
  });

  it('does not paint an older self-reply again below a hot parent', () => {
    const parent = post({ postId: 'root', blockTimestamp: 1, blockHeight: 1 });
    const older = post({
      postId: 'r1',
      blockTimestamp: 2,
      blockHeight: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });
    const newer = post({
      postId: 'r2',
      blockTimestamp: 3,
      blockHeight: 3,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    expect(coalesceFeedThreads([parent, older, newer])).toEqual([
      { posts: [parent, newer] },
    ]);
  });
});

describe('assignStableFeedBlockKeys', () => {
  it('keeps the orphan tip key when the parent joins the chain', () => {
    const parent = post({ postId: 'root', blockTimestamp: 1 });
    const reply = post({
      postId: 'r1',
      blockTimestamp: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    const orphan = coalesceFeedThreads([reply]);
    const first = assignStableFeedBlockKeys(orphan);
    expect(first.keys).toEqual([postKey(reply)]);

    const joined = coalesceFeedThreads([reply, parent]);
    const second = assignStableFeedBlockKeys(joined, first.state);
    expect(second.keys).toEqual([postKey(reply)]);
    expect(feedBlockTipKey(joined[0]!)).toBe(postKey(reply));
  });

  it('keeps the parent key when a continuation attaches', () => {
    const parent = post({ postId: 'root', blockTimestamp: 1 });
    const reply = post({
      postId: 'r1',
      blockTimestamp: 2,
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });

    const alone = coalesceFeedThreads([parent]);
    const first = assignStableFeedBlockKeys(alone);
    expect(first.keys).toEqual([postKey(parent)]);

    const grown = coalesceFeedThreads([parent, reply]);
    const second = assignStableFeedBlockKeys(grown, first.state);
    expect(second.keys).toEqual([postKey(parent)]);
  });

  it('keeps the block key when a standing peek attaches', () => {
    const parent = post({ postId: 'root', accountId: 'bob.near' });
    const reply = post({
      postId: 'r1',
      accountId: 'alice.near',
      parentPath: parentPathFor('bob.near', 'root'),
      parentAuthor: 'bob.near',
    });

    const alone = coalesceFeedThreads([parent]);
    const first = assignStableFeedBlockKeys(alone);
    const withPeek = coalesceFeedThreads([reply, parent], {
      stoodWithAccountIds: new Set(['alice.near']),
    });
    const second = assignStableFeedBlockKeys(withPeek, first.state);
    expect(second.keys).toEqual([postKey(parent)]);
  });
});

describe('feedVisibleThreadSeedReplies', () => {
  it('returns empty for a single-post block', () => {
    expect(feedVisibleThreadSeedReplies([post({ postId: 'a' })])).toEqual([]);
  });

  it('seeds the self-reply chain under the OP', () => {
    const root = post({ postId: 'root' });
    const r1 = post({
      postId: 'r1',
      parentPath: parentPathFor('alice.near', 'root'),
    });
    expect(feedVisibleThreadSeedReplies([root, r1])).toEqual([r1]);
  });

  it('skips deeper self-chain lines that are not direct children of the OP', () => {
    const root = post({ postId: 'root' });
    const r1 = post({
      postId: 'r1',
      parentPath: parentPathFor('alice.near', 'root'),
    });
    const r2 = post({
      postId: 'r2',
      parentPath: parentPathFor('alice.near', 'r1'),
    });
    expect(feedVisibleThreadSeedReplies([root, r1, r2])).toEqual([r1]);
  });

  it('seeds the reply a collapsed chain hides', () => {
    const chain = ['root', 'r1', 'r2', 'r3'].map((postId, i, ids) =>
      post({
        postId,
        ...(i ? { parentPath: parentPathFor('alice.near', ids[i - 1]!) } : {}),
      })
    );
    expect(feedVisibleThreadSeedReplies(chain)).toEqual([chain[1]]);
  });

  it('seeds a standing peek that replies to the OP', () => {
    const root = post({ postId: 'root' });
    const peek = post({
      postId: 'peek',
      accountId: 'bob.near',
      parentPath: parentPathFor('alice.near', 'root'),
      parentAuthor: 'alice.near',
    });
    expect(
      feedVisibleThreadSeedReplies([root], { standingPeek: peek })
    ).toEqual([peek]);
  });
});

describe('homeFeedPostsForSessionPersist', () => {
  it('keeps a parent that sits past the session head, in feed order', () => {
    const posts = Array.from({ length: 66 }, (_, index) =>
      post({ postId: String(index), blockHeight: 100 - index })
    );
    posts[3] = post({
      postId: '3',
      blockHeight: 97,
      parentPath: parentPathFor('alice.near', '65'),
      parentAuthor: 'alice.near',
    });
    const kept = homeFeedPostsForSessionPersist(posts, 60);
    expect(kept).toHaveLength(61);
    expect(kept.slice(0, 60).map((row) => row.postId)).toEqual(
      posts.slice(0, 60).map((row) => row.postId)
    );
    expect(kept.at(-1)?.postId).toBe('65');
  });

  it('does not grow a list that already fits', () => {
    const posts = [post({ postId: 'a' }), post({ postId: 'b' })];
    expect(homeFeedPostsForSessionPersist(posts, 60)).toEqual(posts);
  });
});
