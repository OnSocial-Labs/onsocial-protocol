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
    return { data: { scarcesTokensCurrent: [] } };
  });
}

const post = {
  accountId: 'alice.near',
  postId: 'root',
  value: '{"v":1,"text":"hello"}',
};

describe('verifyPersonalPostScarceClear', () => {
  it('clears a plain post after empty event and collection walks', async () => {
    await expect(
      verifyPersonalPostScarceClear(clientWith(emptyGraphql()), post)
    ).resolves.toBe(true);
  });

  it('paginates past 50 author events and matches a later source post', async () => {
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
                  tokenId: `s:${i}`,
                  extraData: JSON.stringify({
                    sourcePost: { author: 'alice.near', postId: `other-${i}` },
                  }),
                })),
              },
            };
          }
          return {
            data: {
              scarcesEvents: [
                {
                  tokenId: 's:match',
                  extraData: JSON.stringify({
                    sourcePost: {
                      author: 'alice.near',
                      postId: 'root',
                      path: 'alice.near/post/root',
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
        return { data: { scarcesTokensCurrent: [] } };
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
              tokenId: `s:${i}`,
              extraData: '{}',
            })),
          },
        };
      }
      return { data: { scarcesCollectionsCurrent: [] } };
    });
    await expect(
      verifyPersonalPostScarceClear(clientWith(graphql), post)
    ).resolves.toBe(false);
  });

  it('fails closed on catalog or collection query errors', async () => {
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
      return { data: { scarcesTokensCurrent: [] } };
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
