import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OnSocial, PostRow } from '@onsocial/sdk';
import {
  fetchPersonalPost,
  resetPersonalPostActorIdFallback,
} from '@/lib/fetch-personal-post';

const ROW: PostRow = {
  accountId: 'alice.testnet',
  postId: 'root',
  value: '{"v":1,"text":"Hello"}',
  blockHeight: 1,
  blockTimestamp: 1,
  actorId: 'pat.delegate.testnet',
};

function schemaMiss(): Error {
  const error = new Error(
    'GraphQL query failed: field "actorId" not found in type: \'posts_current\''
  );
  error.name = 'GraphQLValidationError';
  (error as Error & { errors: Array<{ message: string }> }).errors = [
    { message: 'field "actorId" not found in type: \'posts_current\'' },
  ];
  return error;
}

function clientWith(graphql: OnSocial['query']['graphql']): OnSocial {
  return { query: { graphql } } as OnSocial;
}

describe('fetchPersonalPost actorId', () => {
  afterEach(() => {
    resetPersonalPostActorIdFallback();
  });

  it('requests actorId on the personal post query', async () => {
    const graphql = vi
      .fn()
      .mockResolvedValue({ data: { postsCurrent: [ROW] } });
    const post = await fetchPersonalPost(
      { author: 'alice.testnet', postId: 'root' },
      clientWith(graphql)
    );
    expect(post?.actorId).toBe('pat.delegate.testnet');
    expect(graphql).toHaveBeenCalledOnce();
    expect(String(graphql.mock.calls[0]?.[0]?.query)).toContain('actorId');
  });

  it('retries without actorId when Hasura has not tracked the column', async () => {
    const graphql = vi
      .fn()
      .mockRejectedValueOnce(schemaMiss())
      .mockResolvedValueOnce({
        data: { postsCurrent: [{ ...ROW, actorId: undefined }] },
      });
    const post = await fetchPersonalPost(
      { author: 'alice.testnet', postId: 'root' },
      clientWith(graphql)
    );
    expect(post?.postId).toBe('root');
    expect(post?.actorId).toBeUndefined();
    expect(graphql).toHaveBeenCalledTimes(2);
    expect(String(graphql.mock.calls[0]?.[0]?.query)).toContain('actorId');
    expect(String(graphql.mock.calls[1]?.[0]?.query)).not.toContain('actorId');

    graphql.mockResolvedValueOnce({
      data: { postsCurrent: [{ ...ROW, actorId: undefined }] },
    });
    await fetchPersonalPost(
      { author: 'alice.testnet', postId: 'root' },
      clientWith(graphql)
    );
    expect(graphql).toHaveBeenCalledTimes(3);
    expect(String(graphql.mock.calls[2]?.[0]?.query)).not.toContain('actorId');
  });

  it('does not swallow unrelated GraphQL failures', async () => {
    const graphql = vi.fn().mockRejectedValue(new Error('network down'));
    await expect(
      fetchPersonalPost(
        { author: 'alice.testnet', postId: 'root' },
        clientWith(graphql)
      )
    ).rejects.toThrow('network down');
    expect(graphql).toHaveBeenCalledOnce();
  });
});
