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

const POST_BLOCK_HEIGHT = 284_150_400;
const HISTORICAL_MINT_HEIGHT = 247_720_669;

function idsOnlyQuickMintEvent(
  tokenId: string,
  blockHeight: number | string | null,
  id = `evt-${tokenId}`
) {
  return {
    id,
    eventType: 'SCARCE_UPDATE',
    operation: 'quick_mint',
    tokenId,
    blockHeight,
    extraData: JSON.stringify({
      operation: 'quick_mint',
      author: 'alice.near',
      token_id: tokenId,
    }),
  };
}

function unrelatedToken(tokenId: string) {
  return {
    token_id: tokenId,
    owner_id: 'alice.near',
    metadata: {
      extra:
        '{"sourcePost":{"author":"alice.near","postId":"other","path":"alice.near/post/other"}}',
    },
  };
}

function matchingToken(tokenId: string) {
  return {
    token_id: tokenId,
    owner_id: 'alice.near',
    metadata: {
      extra:
        '{"sourcePost":{"author":"alice.near","postId":"root","path":"alice.near/post/root"}}',
    },
  };
}

function graphqlWithEvents(events: unknown[]) {
  return vi.fn(async ({ query }: { query: string }) => {
    if (query.includes('scarcesEvents')) {
      return { data: { scarcesEvents: events } };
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

function assertGraphqlVarsMatch(graphql: ReturnType<typeof vi.fn>) {
  for (const call of graphql.mock.calls) {
    const request = call[0] as {
      query?: string;
      variables?: Record<string, unknown>;
    };
    const query = String(request.query ?? '');
    const variables = request.variables ?? {};
    expect(unusedDeclaredGraphqlVars(query)).toEqual([]);
    for (const name of declaredGraphqlVars(query)) {
      expect(Object.prototype.hasOwnProperty.call(variables, name)).toBe(true);
    }
    expect(Object.keys(variables).sort()).toEqual(
      declaredGraphqlVars(query).sort()
    );
  }
}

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

  it('clears a new post when >32 historical ids-only quick_mint events predate post.blockHeight', async () => {
    const postBlockHeight = 284_150_400;
    const historicalMintHeight = 247_720_669;
    const graphql = vi.fn(async ({ query }: { query: string }) => {
      if (query.includes('scarcesEvents')) {
        return {
          data: {
            scarcesEvents: Array.from({ length: 40 }, (_, i) => ({
              id: `evt-hist-${i}`,
              eventType: 'SCARCE_UPDATE',
              operation: 'quick_mint',
              tokenId: `s:hist-${i}`,
              blockHeight: historicalMintHeight,
              extraData: JSON.stringify({
                operation: 'quick_mint',
                author: 'alice.near',
                token_id: `s:hist-${i}`,
              }),
            })),
          },
        };
      }
      if (query.includes('scarcesCollectionsCurrent')) {
        return { data: { scarcesCollectionsCurrent: [] } };
      }
      return { data: { scarcesActiveListings: [] } };
    });
    const getToken = vi.fn().mockResolvedValue({
      token_id: 's:hist',
      owner_id: 'alice.near',
      metadata: {
        extra:
          '{"sourcePost":{"author":"alice.near","postId":"other","path":"alice.near/post/other"}}',
      },
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: postBlockHeight,
      })
    ).resolves.toBe(true);
    expect(getToken).not.toHaveBeenCalled();
    const eventQuery = graphql.mock.calls
      .map((call) => String(call[0]?.query ?? ''))
      .find((query) => query.includes('scarcesEvents'));
    expect(eventQuery).toContain('$minBlockHeight: bigint!');
    expect(eventQuery).toContain('blockHeight: { _gte: $minBlockHeight }');
    expect(eventQuery).toContain('blockHeight');
    assertGraphqlVarsMatch(graphql);
    const eventCall = graphql.mock.calls
      .map(
        (call) =>
          call[0] as {
            query?: string;
            variables?: Record<string, unknown>;
          }
      )
      .find((request) =>
        String(request.query ?? '').includes(
          'DeleteGuardScarcesEventsFromBlock'
        )
      );
    expect(eventCall?.variables).toEqual({
      author: 'alice.near',
      limit: 50,
      offset: 0,
      minBlockHeight: String(postBlockHeight),
    });
  });

  it('still checks and blocks ids-only quick_mint events at or after post.blockHeight', async () => {
    const graphql = graphqlWithEvents([
      idsOnlyQuickMintEvent('s:hist', HISTORICAL_MINT_HEIGHT),
      idsOnlyQuickMintEvent('s:new', POST_BLOCK_HEIGHT),
    ]);
    const getToken = vi.fn(async (tokenId: string) => matchingToken(tokenId));
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: POST_BLOCK_HEIGHT,
      })
    ).resolves.toBe(false);
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(getToken).toHaveBeenCalledWith('s:new');
  });

  it('fail-closes when post.blockHeight is missing or invalid and historical ids-only mints exceed the unscoped cap', async () => {
    const events = Array.from({ length: 40 }, (_, i) =>
      idsOnlyQuickMintEvent(`s:hist-${i}`, HISTORICAL_MINT_HEIGHT)
    );
    const graphql = graphqlWithEvents(events);
    const getToken = vi.fn(async (tokenId: string) => unrelatedToken(tokenId));
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), post)
    ).resolves.toBe(false);
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: 0,
      })
    ).resolves.toBe(false);
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: 'not-a-height',
      })
    ).resolves.toBe(false);
    const eventQuery = graphql.mock.calls
      .map((call) => String(call[0]?.query ?? ''))
      .find((query) => query.includes('scarcesEvents'));
    expect(eventQuery).toContain('DeleteGuardScarcesEvents(');
    expect(eventQuery).not.toContain('$minBlockHeight');
    assertGraphqlVarsMatch(graphql);
  });

  it('fail-closes when post-creation ids-only mints exceed the raised cap', async () => {
    const events = Array.from({ length: 129 }, (_, i) =>
      idsOnlyQuickMintEvent(`s:new-${i}`, POST_BLOCK_HEIGHT + i)
    );
    const graphql = graphqlWithEvents(events);
    const getToken = vi.fn(async (tokenId: string) => unrelatedToken(tokenId));
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: POST_BLOCK_HEIGHT,
      })
    ).resolves.toBe(false);
    expect(getToken).not.toHaveBeenCalled();
  });

  it('reads post-creation ids-only tokens with bounded concurrency', async () => {
    const events = Array.from({ length: 20 }, (_, i) =>
      idsOnlyQuickMintEvent(`s:new-${i}`, POST_BLOCK_HEIGHT)
    );
    const graphql = graphqlWithEvents(events);
    let inFlight = 0;
    let maxInFlight = 0;
    const getToken = vi.fn(async (tokenId: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;
      return unrelatedToken(tokenId);
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql, getToken), {
        ...post,
        blockHeight: POST_BLOCK_HEIGHT,
      })
    ).resolves.toBe(true);
    expect(getToken).toHaveBeenCalledTimes(20);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(8);
  });

  it('treats a null token as clear only when a scarces burn event proves that tokenId', async () => {
    const mint = idsOnlyQuickMintEvent('s:burned', POST_BLOCK_HEIGHT);
    const burned = {
      id: 'evt-burn',
      eventType: 'SCARCE_UPDATE',
      operation: 'burn',
      tokenId: 's:burned',
      blockHeight: POST_BLOCK_HEIGHT + 10,
      extraData: JSON.stringify({
        operation: 'burn',
        token_id: 's:burned',
      }),
    };
    const getToken = vi.fn().mockResolvedValue(null);

    await expect(
      verifyPersonalPostScarceClear(
        clientWith(graphqlWithEvents([mint, burned]), getToken),
        { ...post, blockHeight: POST_BLOCK_HEIGHT }
      )
    ).resolves.toBe(true);

    await expect(
      verifyPersonalPostScarceClear(
        clientWith(graphqlWithEvents([mint]), getToken),
        { ...post, blockHeight: POST_BLOCK_HEIGHT }
      )
    ).resolves.toBe(false);

    await expect(
      verifyPersonalPostScarceClear(
        clientWith(
          graphqlWithEvents([
            mint,
            {
              ...burned,
              tokenId: 's:other',
            },
          ]),
          getToken
        ),
        { ...post, blockHeight: POST_BLOCK_HEIGHT }
      )
    ).resolves.toBe(false);
  });

  it('declares only used GraphQL vars on the height-filtered event walk', async () => {
    const graphql = emptyGraphql();
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), {
        ...post,
        blockHeight: String(POST_BLOCK_HEIGHT),
      })
    ).resolves.toBe(true);
    const eventCall = graphql.mock.calls
      .map(
        (call) =>
          call[0] as {
            query?: string;
            variables?: Record<string, unknown>;
          }
      )
      .find((request) => String(request.query ?? '').includes('scarcesEvents'));
    expect(eventCall?.query).toContain(
      'query DeleteGuardScarcesEventsFromBlock($author: String!, $limit: Int!, $offset: Int!, $minBlockHeight: bigint!)'
    );
    expect(eventCall?.query).not.toContain('query DeleteGuardScarcesEvents(');
    expect(eventCall?.variables).toEqual({
      author: 'alice.near',
      limit: 50,
      offset: 0,
      minBlockHeight: String(POST_BLOCK_HEIGHT),
    });
    assertGraphqlVarsMatch(graphql);
  });
});
