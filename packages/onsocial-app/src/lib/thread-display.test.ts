import { describe, expect, it } from 'vitest';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import {
  buildReplyRows,
  leafThreadNode,
  repliesInEngagementBand,
  replyEngagementBand,
  sameReplyEngagementBand,
  threadFoldLabel,
  threadReplyRowKey,
  threadRootContinued,
  type ThreadReplyRow,
} from './thread-display';

function post(accountId: string, postId: string): PostRow {
  return { accountId, postId, value: '', blockHeight: 0, blockTimestamp: 0 };
}

describe('reply engagement band', () => {
  it('keeps mounted replies and takes in ones that just arrived', () => {
    const rows = ['1', '2', '3', '4'].map((id) => post('a.near', id));
    const keys = rows.map(postKey);
    const band = replyEngagementBand(keys, { start: 0, end: 1 });
    const late = post('b.near', '5');
    expect(repliesInEngagementBand([...rows, late], band)).toEqual([
      rows[0],
      rows[1],
      late,
    ]);
    expect(
      sameReplyEngagementBand(
        band,
        replyEngagementBand(keys, { start: 0, end: 1 })
      )
    ).toBe(true);
    expect(
      sameReplyEngagementBand(
        band,
        replyEngagementBand([...keys, postKey(late)], { start: 0, end: 1 })
      )
    ).toBe(false);
  });
});

describe('threadReplyRowKey', () => {
  it('keys post rows by postKey', () => {
    const row: ThreadReplyRow = {
      kind: 'post',
      post: post('a.near', 'p1'),
      connectedToPrevious: false,
    };
    expect(threadReplyRowKey(row)).toBe(postKey(row.post));
    expect(threadReplyRowKey(row)).toBe('a.near:p1');
  });

  it('keys fold rows by their parent so they never collide with a post key', () => {
    const parent = post('a.near', 'p1');
    const row: ThreadReplyRow = {
      kind: 'more',
      parent,
      hiddenCount: 3,
      hidden: [],
    };
    expect(threadReplyRowKey(row)).toBe('more-a.near:p1');
    expect(threadReplyRowKey(row)).not.toBe(postKey(parent));
  });
});

describe('threadRootContinued', () => {
  const reply = (accountId: string): ThreadReplyRow => ({
    kind: 'post',
    post: post(accountId, 'r1'),
    connectedToPrevious: false,
  });

  it('continues when the first reply is the opened author', () => {
    expect(threadRootContinued('a.near', [reply('a.near')])).toBe(true);
  });

  it('does not continue into another author branch', () => {
    expect(threadRootContinued('a.near', [reply('b.near')])).toBe(false);
    expect(threadRootContinued('a.near', [])).toBe(false);
    expect(threadRootContinued(undefined, [reply('a.near')])).toBe(false);
    expect(threadRootContinued('a.near', [reply('a.near')], 'newest')).toBe(
      false
    );
  });
});

describe('buildReplyRows', () => {
  const node = (
    accountId: string,
    postId: string,
    replies: ThreadNode[] = []
  ): ThreadNode => ({
    ...leafThreadNode(post(accountId, postId), `${accountId}/post/${postId}`),
    replies,
  });
  const ids = (rows: ThreadReplyRow[]) =>
    rows.map((row) =>
      row.kind === 'post' ? row.post.postId : `more:${row.hiddenCount}`
    );

  it('does not join sibling replies from the same author', () => {
    const rows = buildReplyRows(
      [node('bob.near', 'one'), node('bob.near', 'two')],
      'alice.near'
    );
    expect(rows[1]).toMatchObject({ connectedToPrevious: false });
  });

  it('leads with the author run and follows one line per branch', () => {
    const branch = node('bob.near', 'branch', [
      node('alice.near', 'answer'),
      node('cara.near', 'other'),
      node('dan.near', 'third'),
    ]);
    const own = node('alice.near', 'own', [node('alice.near', 'own-2')]);
    const rows = buildReplyRows([branch, own], 'alice.near');
    expect(ids(rows)).toEqual(['own', 'own-2', 'branch', 'answer']);
    expect(rows[3]).toMatchObject({ connectedToPrevious: true });
  });

  it('continues with anyone and ends in a link to the last reply', () => {
    const deep = node('eve.near', 'deep');
    const branch = node('bob.near', 'branch', [
      node('cara.near', 'one', [node('dan.near', 'two', [deep])]),
    ]);
    const rows = buildReplyRows([branch], 'alice.near');
    expect(ids(rows)).toEqual(['branch', 'one', 'two', 'more:1']);
    expect(rows[3]).toMatchObject({
      parent: { postId: 'two' },
      hidden: [deep.post],
    });
  });

  it('counts replies that are not loaded yet', () => {
    const branch = node('bob.near', 'branch');
    branch.post = { ...branch.post, replyCount: 3 };
    const rows = buildReplyRows([branch], 'alice.near');
    expect(rows[1]).toMatchObject({ kind: 'more', hiddenCount: 3 });
    expect(
      ids(buildReplyRows([branch], 'alice.near', { folds: false }))
    ).toEqual(['branch']);
  });

  it('follows the latest pinned reply and the viewer', () => {
    const branch = node('bob.near', 'branch', [
      node('alice.near', 'answer'),
      node('cara.near', 'cara'),
      node('me.near', 'mine'),
    ]);
    expect(
      ids(buildReplyRows([branch], 'alice.near', { viewer: 'me.near' }))
    ).toEqual(['branch', 'mine']);
    expect(
      ids(
        buildReplyRows([branch], 'alice.near', {
          viewer: 'me.near',
          pinned: new Set(['me.near/post/mine', 'cara.near/post/cara']),
        })
      )
    ).toEqual(['branch', 'cara']);
  });

  it('keeps the author run ahead of the viewer reply', () => {
    const own = node('alice.near', 'own', [
      node('alice.near', 'own-2'),
      node('me.near', 'mine'),
    ]);
    expect(
      ids(buildReplyRows([own], 'alice.near', { viewer: 'me.near' }))
    ).toEqual(['own', 'own-2']);
  });

  it('keeps ranked sorts flat and in server order', () => {
    const rows = buildReplyRows(
      [
        node('bob.near', 'b', [node('cara.near', 'c')]),
        node('alice.near', 'a'),
      ],
      'alice.near',
      { sort: 'top' }
    );
    expect(ids(rows)).toEqual(['b', 'a']);
  });

  it('labels the fold with its count', () => {
    expect(threadFoldLabel(1)).toBe('Show 1 more reply');
    expect(threadFoldLabel(4)).toBe('Show 4 more replies');
    expect(threadFoldLabel(1, 'post')).toBe('Show 1 more post');
    expect(threadFoldLabel(2, 'post')).toBe('Show 2 more posts');
  });
});
