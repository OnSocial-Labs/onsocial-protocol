import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  clearDeletedPersonalPosts,
  dispatchPersonalPostDeleted,
  filterDeletedPersonalPosts,
} from '@/features/home/personal-post-delete';

const here = dirname(fileURLToPath(import.meta.url));
const opening = readFileSync(join(here, 'writing-shelf-opening.tsx'), 'utf8');

function article(postId: string, title: string): PostRow {
  return {
    accountId: 'alice.testnet',
    postId,
    value: JSON.stringify({
      v: 1,
      text: title,
      x: { onsocial: { article: { title } } },
    }),
    blockHeight: 1,
    blockTimestamp: 1,
  };
}

afterEach(() => {
  clearDeletedPersonalPosts();
});

describe('writing shelf opening', () => {
  it('paints the filtered warm count and rows after a delete', () => {
    expect(opening).toContain('usePersonalPostDeleteEpoch()');
    expect(opening).toContain('filterDeletedPersonalPosts(warm.articles)');
    expect(opening).toContain(
      'articleCount={articles ? articles.length : null}'
    );
    expect(opening).toContain('articles={articles}');

    const warm = [
      article('print', 'Quiet print'),
      article('night', 'Night drive'),
      article('tokyo', 'Tokyo lights'),
    ];
    dispatchPersonalPostDeleted(warm[0]!);
    const visible = filterDeletedPersonalPosts(warm);
    expect(visible).toHaveLength(2);
    expect(visible.map((row) => row.postId)).toEqual(['night', 'tokyo']);
  });
});
