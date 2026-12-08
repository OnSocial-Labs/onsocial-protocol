import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import {
  foldedReplyForFocus,
  threadReplyRowKey,
  threadRootContinued,
  type ThreadReplyRow,
} from './thread-display';

function post(accountId: string, postId: string): PostRow {
  return { accountId, postId, value: '', blockHeight: 0, blockTimestamp: 0 };
}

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

  it('keys fold rows by branch so they never collide with a post key', () => {
    const row: ThreadReplyRow = {
      kind: 'more',
      branchKey: 'a.near:p1',
      hiddenCount: 3,
      hidden: [],
    };
    expect(threadReplyRowKey(row)).toBe('more-a.near:p1');
    expect(threadReplyRowKey(row)).not.toBe(postKey(post('a.near', 'p1')));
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
  });
});

describe('foldedReplyForFocus', () => {
  it('returns a reply hidden behind a fold coil', () => {
    const deep = post('cara.near', 'nested');
    const rows: ThreadReplyRow[] = [
      {
        kind: 'post',
        post: post('bob.near', 'branch'),
        connectedToPrevious: false,
      },
      {
        kind: 'post',
        post: post('alice.near', 'first'),
        connectedToPrevious: true,
      },
      {
        kind: 'more',
        branchKey: 'bob.near:branch',
        hiddenCount: 1,
        hidden: [deep],
      },
    ];
    expect(foldedReplyForFocus(rows, 'nested')).toEqual(deep);
    expect(foldedReplyForFocus(rows, 'branch')).toBeNull();
    expect(foldedReplyForFocus(rows, 'gone')).toBeNull();
  });
});
