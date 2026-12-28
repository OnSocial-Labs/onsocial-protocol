import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { profileOnRow } from '@/features/home/resolved-feed-post-card';

function row(partial: Partial<PostRow> & Pick<PostRow, 'accountId'>): PostRow {
  return {
    postId: '1',
    value: '',
    blockHeight: 1,
    ...partial,
  } as PostRow;
}

describe('profileOnRow', () => {
  it('returns the fetched profile object so a memoized card can skip', () => {
    const fetched = {
      accountId: 'ada.near',
      displayName: 'Ada',
      avatarUrl: null,
    };
    const post = row({ accountId: 'ada.near', authorName: 'Ada' });
    expect(profileOnRow(post, fetched, post)).toBe(fetched);
  });

  it('reuses the row fallback so a scroll does not rebuild the profile', () => {
    const post = row({
      accountId: 'bea.near',
      authorName: 'Bea',
      authorAvatar: 'https://example.test/bea.png',
    });
    const first = profileOnRow(post, undefined, post);
    const second = profileOnRow(post, undefined, post);
    expect(first).toBe(second);
    expect(first?.displayName).toBe('Bea');
  });

  it('resolves a feed ipfs avatar before the face paints', () => {
    const post = row({
      accountId: 'bea.near',
      authorName: 'Bea',
      authorAvatar: 'ipfs://bafyBeaAvatar',
    });
    expect(profileOnRow(post, undefined, post)?.avatarUrl).toBe(
      'https://cdn.testnet.onsocial.id/ipfs/bafyBeaAvatar'
    );
  });
});
