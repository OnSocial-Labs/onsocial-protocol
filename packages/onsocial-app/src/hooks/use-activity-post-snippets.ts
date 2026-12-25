'use client';

import { useEffect, useState } from 'react';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  notificationSnippetKey,
  snippetFromPostValue,
} from '@/lib/notification-display';

/** Post lines for the Activity rows read this session. */
const ACTIVITY_SNIPPET_LIMIT = 500;
const snippetCache = createAppCache<string | null>({
  name: 'activity-post-snippets',
  max: ACTIVITY_SNIPPET_LIMIT,
});

function readCachedSnippets(
  refs: Array<{ author: string; postId: string }>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ref of refs) {
    const key = notificationSnippetKey(ref.author, ref.postId);
    const cached = snippetCache.peek(key);
    if (cached) out[key] = cached;
  }
  return out;
}

async function fetchActivityPostSnippetsBatch(
  refs: Array<{ author: string; postId: string }>
): Promise<Record<string, string>> {
  const unique = new Map<string, { author: string; postId: string }>();
  for (const ref of refs) {
    if (!ref.author || !ref.postId) continue;
    unique.set(notificationSnippetKey(ref.author, ref.postId), ref);
  }
  if (unique.size === 0) return {};

  const loaded = await snippetCache.loadMany(
    [...unique.keys()],
    async (missingKeys) => {
      const missing = missingKeys.flatMap((key) => {
        const ref = unique.get(key);
        return ref ? [ref] : [];
      });
      const next: Record<string, string | null> = {};
      try {
        const client = createReadOnlyOnSocialClient();
        const accounts = [...new Set(missing.map((ref) => ref.author))];
        const postIds = [...new Set(missing.map((ref) => ref.postId))];
        const res = await client.query.graphql<{
          postsCurrent: Array<{
            accountId: string;
            postId: string;
            value: string | null;
          }>;
        }>({
          query: `query ActivityPostSnippets($accounts: [String!]!, $postIds: [String!]!, $limit: Int!) {
          postsCurrent(
            where: {
              _and: [
                { accountId: { _in: $accounts } },
                { postId: { _in: $postIds } }
              ]
            },
            limit: $limit
          ) { accountId postId value }
        }`,
          variables: {
            accounts,
            postIds,
            limit: Math.max(missing.length * 2, 40),
          },
        });
        const byKey = new Map(
          (res.data?.postsCurrent ?? []).map(
            (row) =>
              [
                notificationSnippetKey(row.accountId, row.postId),
                row.value,
              ] as const
          )
        );
        for (const key of missingKeys) {
          next[key] = snippetFromPostValue(byKey.get(key) ?? null);
        }
      } catch {
        for (const key of missingKeys) next[key] = null;
      }
      return next;
    }
  );
  const out: Record<string, string> = {};
  for (const [key, snippet] of Object.entries(loaded)) {
    if (snippet) out[key] = snippet;
  }
  return out;
}

/** First-line post text keyed by `author\\0postId` for old Activity rows. */
export function useActivityPostSnippets(
  refs: Array<{ author: string; postId: string }>
): Record<string, string> {
  const refsKey = refs
    .map((ref) => notificationSnippetKey(ref.author, ref.postId))
    .filter(Boolean)
    .sort()
    .join('\n');
  const list = refsKey
    ? refsKey.split('\n').map((key) => {
        const [author, postId] = key.split('\0');
        return { author, postId };
      })
    : [];
  const fromCache = readCachedSnippets(list);
  const [fetched, setFetched] = useState<Record<string, string>>({});
  const [fetchedKey, setFetchedKey] = useState('');

  useEffect(() => {
    if (!refsKey) return;

    let cancelled = false;

    void fetchActivityPostSnippetsBatch(list).then((next) => {
      if (cancelled) return;
      setFetched(next);
      setFetchedKey(refsKey);
    });

    return () => {
      cancelled = true;
    };
  }, [refsKey]);

  const activeFetched = fetchedKey === refsKey ? fetched : {};
  return { ...fromCache, ...activeFetched };
}
