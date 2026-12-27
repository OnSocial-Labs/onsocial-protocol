import { describe, expect, it, vi } from 'vitest';
import type { OnSocial } from '@onsocial/sdk';
import {
  postValueHasScarceMarker,
  verifyPersonalPostScarceClear,
} from '@/features/home/personal-post-delete-verify';

function clientWith(graphql: ReturnType<typeof vi.fn>): OnSocial {
  return {
    query: { graphql },
  } as unknown as OnSocial;
}

function emptyGraphql() {
  return vi.fn(async ({ query }: { query: string }) => {
    if (query.includes('scarcesEvents')) {
      return { data: { scarcesEvents: [] } };
    }
    if (query.includes('scarcesCollectionsCurrent')) {
      return { data: { scarcesCollectionsCurrent: [] } };
    }
    if (query.includes('scarcesActiveListings')) {
      return { data: { scarcesActiveListings: [] } };
    }
    throw new Error(`unexpected query: ${query}`);
  });
}

const post = {
  accountId: 'alice.near',
  postId: 'root',
  value: '{"v":1,"text":"hello"}',
};

describe('verifyPersonalPostScarceClear', () => {
  it('clears a plain post after empty event, collection, and listing walks', async () => {
    const graphql = emptyGraphql();
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(true);
    const queries = graphql.mock.calls.map((call) =>
      String(call[0]?.query ?? '')
    );
    expect(
      queries.some((query) => query.includes('scarcesTokensCurrent'))
    ).toBe(false);
    expect(
      queries.some(
        (query) =>
          query.includes('scarcesEvents') &&
          query.includes('blockHeight: DESC') &&
          query.includes('id: DESC')
      )
    ).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.includes('scarcesCollectionsCurrent') &&
          query.includes('collectionId: ASC')
      )
    ).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.includes('scarcesActiveListings') &&
          query.includes('listingKey: ASC')
      )
    ).toBe(true);
  });

  it('lets an author with unrelated token events delete a plain post', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: [
              {
                id: 'evt-1',
                tokenId: 's:99',
                extraData: JSON.stringify({
                  extra: JSON.stringify({
                    sourcePost: {
                      author: 'alice.near',
                      postId: 'other',
                      path: 'alice.near/post/other',
                    },
                  }),
                }),
              },
            ],
          },
        };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      if (query.includes('scarcesActiveListings')) {
        return { data: { scarcesActiveListings: [] } };
      }
      throw new Error(`unexpected query: ${query}`);
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(true);
  });

  it('blocks delete when lazy-create extra is a nested JSON string', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: [
              {
                id: 'evt-lazy',
                extraData: JSON.stringify({
                  extra:
                    '{"sourcePost":{"path":"alice.near/post/root"},"theme":{"bg":"dusk"}}',
                }),
              },
            ],
          },
        };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      return { data: { scarcesActiveListings: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('blocks delete when metadata.extra names the source post', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: [
              {
                id: 'evt-mint',
                tokenId: 's:1',
                extraData: JSON.stringify({
                  metadata:
                    '{"title":"From post","extra":"{\\"kind\\":\\"art\\",\\"sourcePost\\":{\\"author\\":\\"alice.near\\",\\"postId\\":\\"root\\",\\"path\\":\\"alice.near/post/root\\"}}"}',
                }),
              },
            ],
          },
        };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      return { data: { scarcesActiveListings: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('blocks delete when an active listing sourcePostPath matches', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return { data: { scarcesEvents: [] } };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      if (query.includes('scarcesActiveListings')) {
        return {
          data: {
            scarcesActiveListings: [
              {
                listingKey: 'lazy:ll:1',
                sourcePostPath: 'alice.near/post/root',
              },
            ],
          },
        };
      }
      throw new Error(`unexpected query: ${query}`);
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('paginates past 50 author events and matches a later nested source post', async () => {
    const graphql = vi.fn(
      async ({
        query,
        variables,
      }: {
        query: string;
        variables: { offset?: number };
      }) => {
        if (query.includes('scarcesEvents')) {
          if ((variables.offset ?? 0) === 0) {
            return {
              data: {
                scarcesEvents: Array.from({ length: 50 }, (_, i) => ({
                  id: `evt-${i}`,
                  tokenId: `s:${i}`,
                  extraData: JSON.stringify({
                    extra: {
                      sourcePost: {
                        author: 'alice.near',
                        postId: `other-${i}`,
                      },
                    },
                  }),
                })),
              },
            };
          }
          return {
            data: {
              scarcesEvents: [
                {
                  id: 'evt-match',
                  tokenId: 's:match',
                  extraData: JSON.stringify({
                    extra: {
                      sourcePost: {
                        author: 'alice.near',
                        postId: 'root',
                        path: 'alice.near/post/root',
                      },
                    },
                  }),
                },
              ],
            },
          };
        }
        if (query.includes('scarcesCollectionsCurrent')) {
          return { data: { scarcesCollectionsCurrent: [] } };
        }
        return { data: { scarcesActiveListings: [] } };
      }
    );
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
    expect(
      graphql.mock.calls.filter((call) =>
        String(call[0]?.query ?? '').includes('scarcesEvents')
      )
    ).toHaveLength(2);
  });

  it('fails closed when the event walk hits the safety cap', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: Array.from({ length: 50 }, (_, i) => ({
              id: `evt-${i}`,
              tokenId: `s:${i}`,
              extraData: '{}',
            })),
          },
        };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      return { data: { scarcesActiveListings: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('fails closed on catalog, collection, or listing query errors', async () => {
    await expect(
      verifyPersonalPostScarceClear(
        clientWith(vi.fn().mockRejectedValue(new Error('500'))),
        post
      )
    ).resolves.toBe(false);
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesCollectionsCurrent')) {
        throw new Error('500');
      }
      if (query.includes('scarcesEvents')) {
        return { data: { scarcesEvents: [] } };
      }
      return { data: { scarcesActiveListings: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('fails closed when post JSON already names a drop', async () => {
    expect(
      postValueHasScarceMarker(
        JSON.stringify({
          v: 1,
          text: 'drop',
          x: { onsocial: { drop: { tokenId: 's:1' } } },
        })
      )
    ).toBe(true);
    await expect(
      verifyPersonalPostScarceClear(clientWith(emptyGraphql()), {
        ...post,
        value: JSON.stringify({
          v: 1,
          text: 'drop',
          x: { onsocial: { drop: { tokenId: 's:1' } } },
        }),
      })
    ).resolves.toBe(false);
  });
});
