import { afterEach, describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  clearDeletedPersonalPosts,
  DELETE_ARTICLE_CONFIRM_BODY,
  DELETE_ARTICLE_CONFIRM_TITLE,
  DELETE_ARTICLE_FAILED,
  DELETE_POST_CONFIRM_BODY,
  dispatchPersonalPostDeleted,
  dispatchPersonalPostDeleteFailed,
  filterDeletedPersonalPosts,
  isPersonalPostDeleted,
  personalPostDeleteEligible,
  THIS_ARTICLE_WAS_DELETED,
  THIS_POST_WAS_DELETED,
} from '@/features/home/personal-post-delete';
import {
  clearPersonalPostConfirmedBuffer,
  dispatchPersonalPostConfirmed,
  forgetBufferedPersonalPostConfirmed,
  listBufferedPersonalPostsConfirmed,
} from '@/features/scarces/drop-compose-host';

function row(extra: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'root',
    value: JSON.stringify({ v: 1, text: 'hello' }),
    blockHeight: 1,
    blockTimestamp: 1,
    ...extra,
  };
}

afterEach(() => {
  clearDeletedPersonalPosts();
  clearPersonalPostConfirmedBuffer();
});

describe('personalPostDeleteEligible', () => {
  const base = {
    isSelf: true,
    isConnected: true,
    post: row(),
    scarceStatus: 'ready' as const,
    scarceEmbedStatus: 'none' as const,
  };

  it('allows the author on a settled plain personal post', () => {
    expect(personalPostDeleteEligible(base)).toBe(true);
  });

  it('hides Delete for visitors and other authors', () => {
    expect(personalPostDeleteEligible({ ...base, isSelf: false })).toBe(false);
  });

  it('fail-closes while scarce lookup is idle, loading, or error', () => {
    expect(personalPostDeleteEligible({ ...base, scarceStatus: 'idle' })).toBe(
      false
    );
    expect(
      personalPostDeleteEligible({ ...base, scarceStatus: 'loading' })
    ).toBe(false);
    expect(personalPostDeleteEligible({ ...base, scarceStatus: 'error' })).toBe(
      false
    );
    expect(
      personalPostDeleteEligible({
        ...base,
        scarceStatus: 'error',
        scarceEmbedStatus: 'none',
      })
    ).toBe(false);
  });

  it('hides Delete for collection, token, minted, listed, auction, drop, and sold Scarce', () => {
    expect(
      personalPostDeleteEligible({
        ...base,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'drop',
            embeds: [
              {
                kind: 'collection',
                chain: 'near',
                contract: 'scarces.near',
                collectionId: 'night',
              },
            ],
          }),
        }),
      })
    ).toBe(false);
    expect(
      personalPostDeleteEligible({
        ...base,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'token',
            embeds: [
              {
                kind: 'token',
                chain: 'near',
                contract: 'scarces.near',
                tokenId: 's:1',
              },
            ],
          }),
        }),
      })
    ).toBe(false);
    for (const status of [
      'minted',
      'sold',
      'listed',
      'auction',
      'drop',
      'lazy_listing',
    ] as const) {
      expect(
        personalPostDeleteEligible({ ...base, scarceEmbedStatus: status })
      ).toBe(false);
    }
  });

  it('fail-closes when post JSON carries a drop snapshot or token on a none embed', () => {
    expect(
      personalPostDeleteEligible({
        ...base,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'drop',
            x: { onsocial: { drop: { collectionId: 'night' } } },
          }),
        }),
      })
    ).toBe(false);
    expect(
      personalPostDeleteEligible({
        ...base,
        scarceTokenId: 's:1',
      })
    ).toBe(false);
  });

  it('allows Delete on the author guild post and hides it on writing articles', () => {
    expect(
      personalPostDeleteEligible({
        ...base,
        post: row({ groupId: 'builders' }),
      })
    ).toBe(true);
    expect(
      personalPostDeleteEligible({
        ...base,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'essay',
            x: { onsocial: { article: { title: 'Night' } } },
          }),
        }),
      })
    ).toBe(false);
  });

  it('opts a personal article in only when allowArticles is set', () => {
    const article = row({
      postId: 'print',
      value: JSON.stringify({
        v: 1,
        text: 'essay',
        x: { onsocial: { article: { title: 'Quiet print' } } },
      }),
    });
    expect(
      personalPostDeleteEligible({
        ...base,
        post: article,
        allowArticles: true,
      })
    ).toBe(true);
    expect(
      personalPostDeleteEligible({
        ...base,
        post: article,
      })
    ).toBe(false);
  });

  it('blocks collection articles, hold shells, and the default post path stays closed', () => {
    expect(
      personalPostDeleteEligible({
        ...base,
        allowArticles: true,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'essay',
            x: {
              onsocial: {
                article: { title: 'Night drive', collectionId: 'night-essay' },
              },
            },
          }),
        }),
      })
    ).toBe(false);
    expect(
      personalPostDeleteEligible({
        ...base,
        allowArticles: true,
        articleDeleteBlocked: true,
        post: row({
          value: JSON.stringify({
            v: 1,
            text: 'essay',
            x: { onsocial: { article: { title: 'Quiet print' } } },
          }),
        }),
      })
    ).toBe(false);
    expect(personalPostDeleteEligible(base)).toBe(true);
  });
});

describe('deleted personal post buffer', () => {
  it('drops a deleted row from feeds and the confirmed buffer so replay cannot restore it', () => {
    const post = row();
    dispatchPersonalPostConfirmed(post);
    dispatchPersonalPostDeleted(post);
    forgetBufferedPersonalPostConfirmed(post);

    expect(isPersonalPostDeleted(post)).toBe(true);
    expect(filterDeletedPersonalPosts([post, row({ postId: 'keep' })])).toEqual(
      [row({ postId: 'keep' })]
    );
    expect(listBufferedPersonalPostsConfirmed()).toEqual([]);
  });

  it('restores the deleted mark on write failure', () => {
    const post = row();
    dispatchPersonalPostDeleted(post);
    dispatchPersonalPostDeleteFailed(post);
    expect(isPersonalPostDeleted(post)).toBe(false);
    expect(filterDeletedPersonalPosts([post])).toEqual([post]);
  });

  it('keeps the quiet deleted copy and a plain confirm body', () => {
    expect(THIS_POST_WAS_DELETED).toBe('This post was deleted');
    expect(THIS_ARTICLE_WAS_DELETED).toBe('This article was deleted');
    expect(DELETE_POST_CONFIRM_BODY).toBe(
      'This removes the post from feeds and profiles.'
    );
    expect(DELETE_ARTICLE_CONFIRM_TITLE).toBe('Delete this article?');
    expect(DELETE_ARTICLE_CONFIRM_BODY).toBe(
      'This removes the article from your writing shelf, feeds and profile.'
    );
    expect(DELETE_ARTICLE_FAILED).toBe('Could not delete this article.');
    expect(DELETE_POST_CONFIRM_BODY).not.toMatch(
      /storage allowance|NEAR|refund|payout|wallet/i
    );
  });
});
