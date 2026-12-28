import type { OnSocial } from '@onsocial/sdk';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { personalPostContentPath } from '@/lib/post-routes';

/**
 * Latest indexer write for a personal post path. Call only after
 * `postsCurrent` settled `null` — a live row is not a tombstone.
 * Query errors and a missing / `set` row stay unproven.
 */
export async function personalPostLatestOperationIsRemove(
  ref: {
    author: string;
    postId: string;
  },
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<boolean> {
  const path = personalPostContentPath(ref.author.trim(), ref.postId.trim());
  if (!path || path === '/post/') return false;
  try {
    const res = await client.query.graphql<{
      dataUpdates: Array<{ operation?: string | null }>;
    }>({
      query: `query PersonalPostLatestTombstone($path: String!) {
        dataUpdates(
          where: { path: { _eq: $path } }
          orderBy: [{ blockHeight: DESC }]
          limit: 1
        ) {
          operation
        }
      }`,
      variables: { path },
    });
    if (res.errors?.length) return false;
    return res.data?.dataUpdates?.[0]?.operation === 'remove';
  } catch {
    return false;
  }
}
