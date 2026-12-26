import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { insertOptimisticFeedPost } from '@/features/home/personal-feed-list';

const homeSrc = dirname(fileURLToPath(import.meta.url));

function row(accountId: string, postId: string): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
  };
}

describe('HomeFeed confirmed personal post dedup', () => {
  it('still inserts through insertOptimisticFeedPost so a second confirm cannot duplicate', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('insertOptimisticFeedPost(current, post, parent)');
    expect(source).toContain('subscribePersonalPostConfirmed(onConfirmed)');
    expect(source).toContain('onConfirmed,');

    const confirmed = row('alice.near', 'fresh');
    const first = insertOptimisticFeedPost(
      [row('bob.near', 'other')],
      confirmed
    );
    const second = insertOptimisticFeedPost(first, confirmed);
    expect(second.map((post) => post.postId)).toEqual(['fresh', 'other']);
    expect(second.filter((post) => post.postId === 'fresh')).toHaveLength(1);
  });
});
