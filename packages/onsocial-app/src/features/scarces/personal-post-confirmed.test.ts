// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  clearPersonalPostConfirmedBuffer,
  dispatchPersonalPostConfirmed,
  listBufferedPersonalPostsConfirmed,
  subscribePersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';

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
});

describe('personal post confirmed dispatcher', () => {
  it('exports a dispatcher that notifies subscribers and buffers the post', () => {
    const seen: string[] = [];
    const stop = subscribePersonalPostConfirmed((post) => {
      seen.push(post.postId);
    });

    dispatchPersonalPostConfirmed(row('alice.near', 'root-1'));

    expect(seen).toEqual(['root-1']);
    expect(
      listBufferedPersonalPostsConfirmed().map((post) => post.postId)
    ).toEqual(['root-1']);
    stop();
  });

  it('replays nothing to a listener that subscribed after the emit unless it reads the buffer', () => {
    dispatchPersonalPostConfirmed(row('alice.near', 'early'));
    const seen: string[] = [];
    const stop = subscribePersonalPostConfirmed((post) => {
      seen.push(post.postId);
    });

    expect(seen).toEqual([]);
    expect(
      listBufferedPersonalPostsConfirmed().map((post) => post.postId)
    ).toEqual(['early']);
    stop();
  });

  it('keeps newest confirmed posts first and drops a duplicate key', () => {
    dispatchPersonalPostConfirmed(row('alice.near', 'one'));
    dispatchPersonalPostConfirmed(row('alice.near', 'two'));
    dispatchPersonalPostConfirmed(row('alice.near', 'one'));

    expect(
      listBufferedPersonalPostsConfirmed().map((post) => post.postId)
    ).toEqual(['one', 'two']);
  });

  it('does not notify after unsubscribe', () => {
    const listener = vi.fn();
    const stop = subscribePersonalPostConfirmed(listener);
    stop();
    dispatchPersonalPostConfirmed(row('alice.near', 'later'));
    expect(listener).toHaveBeenCalledTimes(0);
  });
});
