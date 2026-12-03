import type { PostRow } from '@onsocial/sdk';
import { replyLoadMoreCursor } from '@/lib/thread-first-page';

const GROUP_POST_PATH = /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;

export const THREAD_CATCH_UP_ERROR = "Couldn't summarize right now";
export const THREAD_CATCH_UP_EMPTY = 'Not much to catch up on yet';
export const REPLY_UNAVAILABLE = 'Reply no longer available';
export const THREAD_CATCH_UP_REGION_ID = 'thread-catch-up';

/** Same query as load-more, in larger steps so a cited reply is one or two pages away. */
export const THREAD_CITE_PAGE_SIZE = 100;
const CITE_PAGE_BUDGET = 40;

export interface ThreadCatchUpBullet {
  text: string;
  replyId: string;
  author: string;
}

/** Same rule the gateway enforces: personal, and only the `public` audience. */
export function isPublicPersonalThreadPost(
  post: Pick<PostRow, 'isGroupContent' | 'groupId' | 'audiences' | 'parentPath'>
): boolean {
  if (post.isGroupContent === true) return false;
  if (post.groupId?.trim()) return false;
  const parent = post.parentPath?.trim() ?? '';
  if (GROUP_POST_PATH.test(parent)) return false;
  const tokens = audienceTokens(post.audiences);
  return tokens.every((token) => token === 'public');
}

export function audienceTokens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return trimmed
    .split('|')
    .map((token) => token.trim())
    .filter(Boolean);
}

export function catchUpChipVisible(input: {
  embedded: boolean;
  ready: boolean;
  post: Pick<
    PostRow,
    'isGroupContent' | 'groupId' | 'audiences' | 'parentPath'
  > | null;
  replyCount: number;
}): boolean {
  if (input.embedded || !input.ready || !input.post) return false;
  if (input.replyCount < 1) return false;
  return isPublicPersonalThreadPost(input.post);
}

export function readCatchUpBullets(
  body: unknown
): ThreadCatchUpBullet[] | null {
  if (!body || typeof body !== 'object') return null;
  const bullets = (body as { bullets?: unknown }).bullets;
  if (!Array.isArray(bullets)) return null;
  const parsed: ThreadCatchUpBullet[] = [];
  for (const item of bullets) {
    if (parsed.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    const replyId =
      typeof record.replyId === 'string' ? record.replyId.trim() : '';
    const author =
      typeof record.author === 'string' ? record.author.trim() : '';
    if (!text || !replyId || !author) continue;
    parsed.push({ text, replyId, author });
  }
  return parsed;
}

type ReplyCursor = ReturnType<typeof replyLoadMoreCursor>;

/**
 * Walk the existing reply keyset until `replyId` is in the loaded pages.
 * A short page means the thread ended without that reply.
 */
export async function expandRepliesToTarget(input: {
  replyId: string;
  loaded: readonly PostRow[];
  pageSize: number;
  fetchPage: (cursor: ReplyCursor) => Promise<PostRow[]>;
}): Promise<{
  status: 'present' | 'expanded' | 'missing';
  replies: PostRow[];
  hasMore: boolean;
}> {
  const replyId = input.replyId.trim();
  if (input.loaded.some((post) => post.postId === replyId)) {
    return {
      status: 'present',
      replies: [...input.loaded],
      hasMore: false,
    };
  }

  const replies = [...input.loaded];
  const seen = new Set(
    replies.map((post) => `${post.accountId}\0${post.postId}`)
  );
  for (let page = 0; page < CITE_PAGE_BUDGET; page += 1) {
    let next: PostRow[];
    try {
      next = await input.fetchPage(replyLoadMoreCursor(replies));
    } catch {
      return { status: 'missing', replies, hasMore: false };
    }
    const fresh = next.filter((post) => {
      const key = `${post.accountId}\0${post.postId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    replies.push(...fresh);
    const hasMore = next.length >= input.pageSize;
    if (replies.some((post) => post.postId === replyId)) {
      return { status: 'expanded', replies, hasMore };
    }
    if (!hasMore) return { status: 'missing', replies, hasMore: false };
  }
  return { status: 'missing', replies, hasMore: true };
}

export async function requestThreadSummary(
  author: string,
  postId: string,
  signal: AbortSignal
): Promise<{ ok: true; bullets: ThreadCatchUpBullet[] } | { ok: false }> {
  const response = await fetch('/api/onapi/summaries/thread', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ author, postId }),
    signal,
    cache: 'no-store',
  });
  if (!response.ok) return { ok: false };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false };
  }
  const bullets = readCatchUpBullets(body);
  if (!bullets) return { ok: false };
  return { ok: true, bullets };
}
