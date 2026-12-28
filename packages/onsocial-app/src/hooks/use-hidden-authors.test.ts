import { describe, expect, it, vi } from 'vitest';
import { withoutHiddenPostAuthors } from '@/hooks/use-hidden-authors';

vi.mock('@/lib/viewer-mute-block-filter', () => ({
  getViewerHiddenAccountIdSet: () => new Set(['muted.near']),
}));

describe('withoutHiddenPostAuthors', () => {
  it('drops posts by, answering, or reposting a hidden author', () => {
    const kept = { accountId: 'ada.near' };
    const quote = {
      accountId: 'ada.near',
      refAuthor: 'muted.near',
      refType: 'post',
    };
    expect(
      withoutHiddenPostAuthors([
        kept,
        { accountId: 'Muted.near' },
        { accountId: 'ada.near', parentAuthor: 'muted.near' },
        { accountId: 'ada.near', refAuthor: 'muted.near', refType: 'repost' },
        quote,
      ])
    ).toEqual([kept, quote]);
  });
});
