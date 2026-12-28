import { describe, expect, it, vi } from 'vitest';
import type { OnSocial } from '@onsocial/sdk';
import { personalPostLatestOperationIsRemove } from '@/features/home/personal-post-tombstone';

function clientWith(graphql: ReturnType<typeof vi.fn>): OnSocial {
  return { query: { graphql } } as unknown as OnSocial;
}

describe('personalPostLatestOperationIsRemove', () => {
  it('returns true when the latest dataUpdates row is remove', async () => {
    const graphql = vi.fn(async () => ({
      data: { dataUpdates: [{ operation: 'remove' }] },
    }));
    await expect(
      personalPostLatestOperationIsRemove(
        { author: 'alice.near', postId: 'own-root' },
        clientWith(graphql)
      )
    ).resolves.toBe(true);
    expect(graphql).toHaveBeenCalledTimes(1);
    const request = graphql.mock.calls.at(0)?.at(0) as
      | {
          query: string;
          variables: Record<string, unknown>;
        }
      | undefined;
    expect(request).toBeTruthy();
    if (!request) return;
    expect(request.variables).toEqual({ path: 'alice.near/post/own-root' });
    expect(request.query).toContain('PersonalPostLatestTombstone');
    expect(request.query).toContain('path: { _eq: $path }');
    expect(request.query).toContain('orderBy: [{ blockHeight: DESC }]');
    expect(request.query).toContain('limit: 1');
    expect(request.query).toContain('operation');
    const declared = [...request.query.matchAll(/\$([A-Za-z]+):/g)].map(
      (match) => match[1]
    );
    const used = [...request.query.matchAll(/\$([A-Za-z]+)/g)].map(
      (match) => match[1]
    );
    expect(declared).toEqual(['path']);
    expect(new Set(used)).toEqual(new Set(['path']));
    expect(Object.keys(request.variables)).toEqual(['path']);
  });

  it('returns false when the latest row is set', async () => {
    const graphql = vi.fn(async () => ({
      data: { dataUpdates: [{ operation: 'set' }] },
    }));
    await expect(
      personalPostLatestOperationIsRemove(
        { author: 'alice.near', postId: 'own-root' },
        clientWith(graphql)
      )
    ).resolves.toBe(false);
  });

  it('returns false when no dataUpdates row exists', async () => {
    const graphql = vi.fn(async () => ({
      data: { dataUpdates: [] },
    }));
    await expect(
      personalPostLatestOperationIsRemove(
        { author: 'alice.near', postId: 'own-root' },
        clientWith(graphql)
      )
    ).resolves.toBe(false);
  });

  it('returns false when the tombstone query throws', async () => {
    const graphql = vi.fn(async () => {
      throw new Error('dataUpdates 500');
    });
    await expect(
      personalPostLatestOperationIsRemove(
        { author: 'alice.near', postId: 'own-root' },
        clientWith(graphql)
      )
    ).resolves.toBe(false);
  });

  it('returns false when GraphQL reports errors', async () => {
    const graphql = vi.fn(async () => ({
      data: { dataUpdates: [{ operation: 'remove' }] },
      errors: [{ message: 'partial' }],
    }));
    await expect(
      personalPostLatestOperationIsRemove(
        { author: 'alice.near', postId: 'own-root' },
        clientWith(graphql)
      )
    ).resolves.toBe(false);
  });
});
