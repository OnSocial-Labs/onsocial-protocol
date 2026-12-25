import type { PostRow } from '@onsocial/sdk';
import type { PostQuotesPageData } from '@/lib/load-post-quotes-page';
import type { PostEngagement } from '@/hooks/use-post-engagement';
import { createAppCache } from '@/lib/app-cache';
import { postKey } from '@/lib/post-display';
import {
  readGuildThreadSession,
  readThreadSession,
  THREAD_SESSION_CACHE_MAX,
} from '@/lib/thread-session-cache';

/** Match `POST_QUOTES_PAGE_SIZE` / `THREAD_QUOTE_PAGE_SIZE` — keep as a leaf so
 * this cache never value-imports SSR loaders (circular TDZ on post pages). */
const QUOTES_SESSION_PAGE_SIZE = 12;

export interface QuotesSessionSnapshot extends PostQuotesPageData {
  fetchedAt: number;
}

/*
 * Stale-while-revalidate quotes store — same SPA lifetime as thread session.
 * Opening View quotes from a thread that already fetched quotes paints the
 * list immediately; a dedicated write from the quotes panel keeps reposters
 * for reopen. Cap matches `THREAD_SCREEN_MEMORY.sessionCacheMax`.
 */
const cache = createAppCache<QuotesSessionSnapshot>({
  name: 'quotes-session',
  max: THREAD_SESSION_CACHE_MAX,
});

function contentPath(
  accountId: string,
  postId: string,
  groupId?: string | null
) {
  const account = accountId.trim();
  const id = postId.trim();
  if (!account || !id) return '';
  const group = groupId?.trim();
  return group
    ? `${account}/groups/${group}/content/post/${id}`
    : `${account}/post/${id}`;
}

export function readQuotesSession(
  rootPath: string
): QuotesSessionSnapshot | null {
  const path = rootPath.trim();
  if (!path) return null;
  return cache.get(path) ?? null;
}

export function writeQuotesSession(
  rootPath: string,
  data: PostQuotesPageData
): void {
  const path = rootPath.trim();
  if (!path) return;
  cache.set(path, { ...data, fetchedAt: Date.now() });
}

export function invalidateQuotesSession(rootPath: string): void {
  cache.delete(rootPath.trim());
}

/**
 * Prefer a dedicated quotes snapshot; fall back to thread-session quotes
 * already fetched on the open thread (reposters empty until quotes refresh).
 * Optional `root` paints the quotes shell immediately when both caches miss.
 */
export function seedQuotesFromSession(input: {
  accountId: string;
  postId: string;
  groupId?: string | null;
  root?: PostRow | null;
  rootEngagement?: PostEngagement | null;
}): PostQuotesPageData | null {
  const path = contentPath(input.accountId, input.postId, input.groupId);
  if (!path) return null;
  const dedicated = readQuotesSession(path);
  if (dedicated) {
    const data: PostQuotesPageData & { fetchedAt?: number } = {
      ...dedicated,
      quotesSettled: dedicated.quotesSettled ?? true,
      repostersSettled: dedicated.repostersSettled ?? true,
    };
    delete data.fetchedAt;
    return data;
  }
  const thread = input.groupId
    ? readGuildThreadSession(path)
    : readThreadSession(path);
  if (thread?.root) {
    return {
      root: thread.root,
      quotes: thread.quotes ?? [],
      reposters: [],
      hasMoreQuotes: (thread.quotes?.length ?? 0) >= QUOTES_SESSION_PAGE_SIZE,
      hasMoreReposters: false,
      engagement: thread.engagement ?? {},
      scarceEmbeds: thread.scarceEmbeds ?? {},
      quotesSettled: true,
      repostersSettled: false,
    };
  }
  if (!input.root) return null;
  return {
    root: input.root,
    quotes: [],
    reposters: [],
    hasMoreQuotes: false,
    hasMoreReposters: false,
    engagement: input.rootEngagement
      ? { [postKey(input.root)]: input.rootEngagement }
      : {},
    scarceEmbeds: {},
    quotesSettled: false,
    repostersSettled: false,
  };
}

/** Test hook — module state must not leak between specs. */
export function clearQuotesSessionCache(): void {
  cache.clear();
}
