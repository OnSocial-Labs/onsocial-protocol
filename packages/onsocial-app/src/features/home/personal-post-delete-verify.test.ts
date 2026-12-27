import { describe, expect, it, vi } from 'vitest';
import type { OnSocial } from '@onsocial/sdk';
import {
  postValueHasScarceMarker,
  verifyPersonalPostScarceClear,
} from '@/features/home/personal-post-delete-verify';

function clientWith(
  graphql: ReturnType<typeof vi.fn>,
  getToken: ReturnType<typeof vi.fn> = vi.fn()
): OnSocial {
  return {
    query: { graphql },
    scarces: { tokens: { get: getToken } },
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

function declaredGraphqlVars(query: string): string[] {
  const header = query.match(/query\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
  if (!header) return [];
  return [...header[1].matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    (match) => match[1]
  );
}

function graphqlBody(query: string): string {
  const start = query.indexOf('{');
  return start >= 0 ? query.slice(start) : query;
}

function unusedDeclaredGraphqlVars(query: string): string[] {
  const body = graphqlBody(query);
  return declaredGraphqlVars(query).filter(
    (name) => !new RegExp(`\\$${name}\\b`).test(body)
  );
}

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
          query.includes('listingKey: ASC') &&
          query.includes('sourcePostPath')
      )
    ).toBe(true);
    const eventQuery = queries.find((query) => query.includes('scarcesEvents'));
    expect(eventQuery).toContain('eventType');
    expect(eventQuery).toContain('operation');
    expect(eventQuery).not.toContain('event_type');
    for (const call of graphql.mock.calls) {
      const request = call[0] as {
        query?: string;
        variables?: Record<string, unknown>;
      };
      const query = String(request.query ?? '');
      const variables = request.variables ?? {};
      expect(unusedDeclaredGraphqlVars(query)).toEqual([]);
      for (const name of declaredGraphqlVars(query)) {
        expect(Object.prototype.hasOwnProperty.call(variables, name)).toBe(
          true
        );
      }
      expect(Object.keys(variables).sort()).toEqual(
        declaredGraphqlVars(query).sort()
      );
    }
    const authorListing = graphql.mock.calls
      .map(
        (call) =>
          call[0] as {
            query?: string;
            variables?: Record<string, unknown>;
          }
      )
      .find((request) =>
        String(request.query ?? '').includes(
          'DeleteGuardScarcesListingsByAuthor'
        )
      );
    expect(authorListing?.query).toContain('$author: String!');
    expect(authorListing?.query).not.toContain('$sourcePostPath');
    expect(authorListing?.variables).toEqual({
      limit: 40,
      offset: 0,
      author: 'alice.near',
    });
    const pathListing = graphql.mock.calls
      .map(
        (call) =>
          call[0] as {
            query?: string;
            variables?: Record<string, unknown>;
          }
      )
      .find((request) =>
        String(request.query ?? '').includes('DeleteGuardScarcesListingsByPath')
      );
    expect(pathListing?.query).toContain('$sourcePostPath: String!');
    expect(pathListing?.query).not.toContain('$author');
    expect(pathListing?.variables).toEqual({
      limit: 40,
      offset: 0,
      sourcePostPath: 'alice.near/post/root',
    });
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

  it('blocks delete when a third-party active listing references this post', async () => {
    const graphql = vi.fn(
      async ({
        query,
        variables,
      }: {
        query: string;
        variables: { sourcePostPath?: string | null };
      }) => {
        if (query.includes('scarcesEvents')) {
          return { data: { scarcesEvents: [] } };
        }
        if (query.includes('scarcesCollectionsCurrent')) {
          return { data: { scarcesCollectionsCurrent: [] } };
        }
        if (query.includes('scarcesActiveListings')) {
          if (variables.sourcePostPath === 'alice.near/post/root') {
            return {
              data: {
                scarcesActiveListings: [
                  {
                    listingKey: 'lazy:ll:third',
                    sourcePostPath: 'alice.near/post/root',
                  },
                ],
              },
            };
          }
          return { data: { scarcesActiveListings: [] } };
        }
        throw new Error(`unexpected query: ${query}`);
      }
    );
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('fails closed when the active listing query fails', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesActiveListings')) {
        throw new Error('500');
      }
      if (query.includes('scarcesEvents')) {
        return { data: { scarcesEvents: [] } };
      }
      return { data: { scarcesCollectionsCurrent: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('reads ids-only quick_mint tokens and blocks a matching source post', async () => {
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: [
              {
                id: 'evt-ids',
                eventType: 'SCARCE_UPDATE',
                operation: 'quick_mint',
                tokenId: 's:15',
                extraData: JSON.stringify({
                  operation: 'quick_mint',
                  author: 'alice.near',
                  token_id: 's:15',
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
    const matching = vi.fn().mockResolvedValue({
      token_id: 's:15',
      owner_id: 'alice.near',
      metadata: {
        extra:
          '{"sourcePost":{"author":"alice.near","postId":"root","path":"alice.near/post/root"}}',
      },
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, matching), post)
    ).resolves.toBe(false);

    const unrelated = vi.fn().mockResolvedValue({
      token_id: 's:15',
      owner_id: 'alice.near',
      metadata: {
        extra:
          '{"sourcePost":{"author":"alice.near","postId":"other","path":"alice.near/post/other"}}',
      },
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, unrelated), post)
    ).resolves.toBe(true);

    const failed = vi.fn().mockRejectedValue(new Error('rpc'));
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, failed), post)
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
