import { describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  isPinnableProfilePost,
  profilePinnedPostFromExtra,
  profilePinnedPostWriteValue,
  promotePinnedProfilePost,
  retainPinnedProfilePost,
  writeProfilePinnedPost,
} from '@/lib/profile-pinned-post';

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

describe('profilePinnedPostFromExtra', () => {
  it('returns a trimmed non-empty profile/pinnedPost', () => {
    expect(profilePinnedPostFromExtra({ pinnedPost: '  abc  ' })).toBe('abc');
  });

  it('returns null for missing, blank, or non-string values', () => {
    expect(profilePinnedPostFromExtra(undefined)).toBeNull();
    expect(profilePinnedPostFromExtra({})).toBeNull();
    expect(profilePinnedPostFromExtra({ pinnedPost: '   ' })).toBeNull();
    expect(profilePinnedPostFromExtra({ pinnedPost: '' })).toBeNull();
  });
});

describe('profilePinnedPostWriteValue', () => {
  it('writes the post id on pin and an empty string on unpin', () => {
    expect(profilePinnedPostWriteValue('post-1')).toBe('post-1');
    expect(profilePinnedPostWriteValue(null)).toBe('');
    expect(profilePinnedPostWriteValue('  ')).toBe('');
  });
});

describe('writeProfilePinnedPost', () => {
  it('pins with the post id and unpins with an empty string, never null', async () => {
    const update = vi.fn(
      async (
        _profile: { pinnedPost: string },
        _opts?: { wait?: boolean }
      ) => ({})
    );
    await writeProfilePinnedPost({ profiles: { update } }, 'post-9');
    await writeProfilePinnedPost({ profiles: { update } }, null);

    expect(update).toHaveBeenNthCalledWith(
      1,
      { pinnedPost: 'post-9' },
      { wait: true }
    );
    expect(update).toHaveBeenNthCalledWith(
      2,
      { pinnedPost: '' },
      { wait: true }
    );
    expect(update.mock.calls[1]?.[0].pinnedPost).toBe('');
    expect(update.mock.calls[1]?.[0].pinnedPost).not.toBeNull();
  });
});

describe('isPinnableProfilePost', () => {
  it('allows the owner personal root and quote only', () => {
    expect(isPinnableProfilePost(row('alice.near', 'root'), 'alice.near')).toBe(
      true
    );
    expect(
      isPinnableProfilePost(
        row('alice.near', 'quote', {
          refType: 'post',
          refPath: 'bob.near/post/src',
        }),
        'alice.near'
      )
    ).toBe(true);
    expect(
      isPinnableProfilePost(
        row('alice.near', 'reply', { parentPath: 'bob.near/post/x' }),
        'alice.near'
      )
    ).toBe(false);
    expect(
      isPinnableProfilePost(
        row('alice.near', 'share', { refType: 'repost' }),
        'alice.near'
      )
    ).toBe(false);
    expect(
      isPinnableProfilePost(
        row('alice.near', 'guild', { groupId: 'g1', isGroupContent: true }),
        'alice.near'
      )
    ).toBe(false);
    expect(isPinnableProfilePost(row('bob.near', 'theirs'), 'alice.near')).toBe(
      false
    );
  });
});

describe('promotePinnedProfilePost', () => {
  it('moves the pinned root to index 0 and drops the later copy', () => {
    const posts = [
      row('alice.near', 'newer'),
      row('alice.near', 'pinned'),
      row('alice.near', 'older'),
    ];
    expect(
      promotePinnedProfilePost(posts, 'pinned', 'alice.near').map(
        (post) => post.postId
      )
    ).toEqual(['pinned', 'newer', 'older']);
  });

  it('hydrates an off-page pinned root at index 0', () => {
    const posts = [row('alice.near', 'newer'), row('alice.near', 'older')];
    expect(
      promotePinnedProfilePost(
        posts,
        'buried',
        'alice.near',
        row('alice.near', 'buried')
      ).map((post) => post.postId)
    ).toEqual(['buried', 'newer', 'older']);
  });

  it('leaves the chronological list when the pin is missing or ineligible', () => {
    const posts = [row('alice.near', 'newer'), row('alice.near', 'older')];
    expect(
      promotePinnedProfilePost(posts, 'gone', 'alice.near').map(
        (post) => post.postId
      )
    ).toEqual(['newer', 'older']);
    expect(
      promotePinnedProfilePost(
        posts,
        'reply',
        'alice.near',
        row('alice.near', 'reply', { parentPath: 'bob.near/post/x' })
      ).map((post) => post.postId)
    ).toEqual(['newer', 'older']);
  });
});

describe('retainPinnedProfilePost', () => {
  it('puts a trimmed pinned root back at the head', () => {
    const current = [
      row('alice.near', 'pinned'),
      row('alice.near', 'newer'),
      row('alice.near', 'older'),
    ];
    expect(
      retainPinnedProfilePost(
        [row('alice.near', 'newer')],
        current,
        'pinned',
        'alice.near'
      ).map((post) => post.postId)
    ).toEqual(['pinned', 'newer']);
  });
});
