import type { PostRow } from '@onsocial/sdk';
import { splitPostRichText } from '@/features/home/post-rich-segments';
import { parsePostText } from '@/lib/post-display';
import { summaryAuthorizationHeaders } from '@/lib/summary-viewer-auth';
import { replyLoadMoreCursor } from '@/lib/thread-first-page';

const GROUP_POST_PATH = /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;

export const THREAD_CATCH_UP_ERROR = "Couldn't summarize right now";
export const THREAD_CATCH_UP_LOADING = 'Catching up\u2026';
export const THREAD_CATCH_UP_HEADING = 'Catch up';
export const THREAD_CATCH_UP_AI_LABEL = 'AI-written';
export const THREAD_CATCH_UP_CLOSE = 'Close catch up';
export const THREAD_CATCH_UP_POST_SCOPE = 'from this post';
export const THREAD_CATCH_UP_PIECE_SCOPE = 'from this piece';

/** Thread = conversation. Piece = reader writing takeaways. */
export type CatchUpSummaryScope = 'thread' | 'piece';

/** Long root with no text replies can still offer a post TL;DR. */
export const CATCH_UP_POST_SUMMARY_MIN_CHARS = 480;

export function catchUpCoverageLabel(replyCount: number): string {
  const count = Math.max(0, Math.trunc(replyCount));
  return `from ${count} ${count === 1 ? 'reply' : 'replies'}`;
}

export function catchUpScopeLabel(input: {
  replyCount: number | null;
  postOnly?: boolean;
  piece?: boolean;
}): string {
  if (input.piece) return THREAD_CATCH_UP_PIECE_SCOPE;
  if (input.postOnly) return THREAD_CATCH_UP_POST_SCOPE;
  if (input.replyCount == null || input.replyCount <= 0) return '';
  return catchUpCoverageLabel(input.replyCount);
}

/**
 * Same text the gateway summarizes: plain post fields, else article body.
 * Do not use parsePostText — it falls back to the whole JSON blob.
 */
export function catchUpRootTextLength(
  value: string | null | undefined
): number {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return 0;
  if (!trimmed.startsWith('{')) return trimmed.length;
  try {
    const parsed = JSON.parse(trimmed) as {
      text?: unknown;
      body?: unknown;
      content?: unknown;
      x?: { onsocial?: { article?: { body?: unknown; title?: unknown } } };
    };
    if (typeof parsed.text === 'string' && parsed.text.trim()) {
      return parsed.text.trim().length;
    }
    if (typeof parsed.body === 'string' && parsed.body.trim()) {
      return parsed.body.trim().length;
    }
    if (typeof parsed.content === 'string' && parsed.content.trim()) {
      return parsed.content.trim().length;
    }
    const article = parsed.x?.onsocial?.article;
    if (typeof article?.body === 'string' && article.body.trim()) {
      return article.body.trim().length;
    }
    if (typeof article?.title === 'string' && article.title.trim()) {
      return article.title.trim().length;
    }
  } catch {
    return trimmed.length;
  }
  return 0;
}

export function catchUpTextBearingReplyCount(
  posts: readonly Pick<PostRow, 'value'>[]
): number {
  let count = 0;
  for (const post of posts) {
    if (parsePostText(post.value).trim()) count += 1;
  }
  return count;
}

export function catchUpUsesPostSummary(input: {
  textBearingReplyCount: number;
  rootTextLength: number;
}): boolean {
  return (
    input.textBearingReplyCount === 0 &&
    input.rootTextLength >= CATCH_UP_POST_SUMMARY_MIN_CHARS
  );
}

export function readCatchUpReplyCount(body: unknown): number | null {
  if (!body || typeof body !== 'object' || !('replyCount' in body)) return null;
  const value = (body as { replyCount?: unknown }).replyCount;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.trunc(value);
}
export const REPLY_UNAVAILABLE = 'Reply no longer available';
export const REPLY_UNREACHABLE = "Couldn't reach that reply";
export const REPLY_PAGE_ERROR = 'Could not load more replies.';
export const THREAD_CATCH_UP_REGION_ID = 'thread-catch-up';

/** Same query as load-more, in larger steps so a cited reply is one or two pages away. */
export const THREAD_CITE_PAGE_SIZE = 100;
export const CITE_PAGE_BUDGET = 40;

export type CiteExpandStatus =
  | 'present'
  | 'expanded'
  | 'missing'
  | 'unreachable'
  | 'error';

/** Opened post and already painted replies focus immediately. */
export function citeNeedsPaging(input: {
  replyId: string;
  openedPostId: string;
  paintedReplyIds: readonly string[];
}): boolean {
  if (input.replyId === input.openedPostId) return false;
  return !input.paintedReplyIds.includes(input.replyId);
}

export interface ThreadCatchUpBullet {
  text: string;
  replyId: string;
  author: string;
}

function isGuildCatchUpPost(
  post: Pick<PostRow, 'groupId' | 'isGroupContent'>
): boolean {
  return post.isGroupContent === true || Boolean(post.groupId?.trim());
}

/**
 * Catch me up eligibility.
 * - Public personal / guild: every audience token is `public` (empty personal
 *   audiences stay unrestricted).
 * - Guild `|members|`: only when `guildMember` — viewer must be in the room;
 *   the gateway re-checks membership with the verified viewer JWT.
 *
 * Unknown audiences (`null`) are never eligible (Talked about seed race).
 * Guild rows with empty audiences are not enough without an ancestor tip.
 */
export function isCatchUpEligibleRoot(
  post: Pick<PostRow, 'audiences' | 'groupId' | 'isGroupContent'>,
  options?: { guildMember?: boolean }
): boolean {
  if (post.audiences == null) return false;
  const tokens = audienceTokens(post.audiences);
  const guild = isGuildCatchUpPost(post);
  if (guild && tokens.length === 0) return false;
  if (tokens.every((token) => token === 'public')) return true;
  if (
    options?.guildMember &&
    guild &&
    tokens.every((token) => token === 'public' || token === 'members')
  ) {
    return true;
  }
  return false;
}

/**
 * Mid guild replies often store empty audiences; the conversation tip holds
 * the room. Prefer a non-empty audience from the opened post or an ancestor.
 */
export function catchUpAudienceSource(
  opened:
    | Pick<PostRow, 'audiences' | 'groupId' | 'isGroupContent'>
    | null
    | undefined,
  ancestors: readonly Pick<
    PostRow,
    'audiences' | 'groupId' | 'isGroupContent'
  >[] = []
): Pick<PostRow, 'audiences' | 'groupId' | 'isGroupContent'> | null {
  if (!opened) return null;
  if (opened.audiences != null && opened.audiences.trim() !== '') {
    return opened;
  }
  for (const ancestor of ancestors) {
    if (ancestor.audiences != null && ancestor.audiences.trim() !== '') {
      return {
        audiences: ancestor.audiences,
        groupId: opened.groupId ?? ancestor.groupId,
        isGroupContent: opened.isGroupContent ?? ancestor.isGroupContent,
      };
    }
  }
  return opened;
}

/** Personal-only public root (guild posts use isCatchUpEligibleRoot). */
export function isPublicPersonalThreadPost(
  post: Pick<PostRow, 'isGroupContent' | 'groupId' | 'audiences' | 'parentPath'>
): boolean {
  if (post.isGroupContent === true) return false;
  if (post.groupId?.trim()) return false;
  const parent = post.parentPath?.trim() ?? '';
  if (GROUP_POST_PATH.test(parent)) return false;
  return isCatchUpEligibleRoot(post);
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
  /**
   * Media-face drawer. The in-app post sheet is a header surface and shows
   * the chip; that drawer has its own close header and does not.
   */
  mediaDrawer: boolean;
  ready: boolean;
  post: Pick<PostRow, 'audiences' | 'groupId' | 'isGroupContent'> | null;
  textBearingReplyCount: number;
  rootTextLength: number;
  /** Guild sheet: viewer is a resolved member of the room. */
  guildMember?: boolean;
}): boolean {
  if (input.mediaDrawer || !input.ready || !input.post) return false;
  if (
    !isCatchUpEligibleRoot(input.post, {
      guildMember: input.guildMember,
    })
  ) {
    return false;
  }
  if (input.textBearingReplyCount >= 1) return true;
  return catchUpUsesPostSummary({
    textBearingReplyCount: input.textBearingReplyCount,
    rootTextLength: input.rootTextLength,
  });
}

/** Reader (article / essay / book post) — piece takeaways, replies ignored. */
export function catchUpPieceChipVisible(input: {
  ready: boolean;
  post: Pick<PostRow, 'audiences' | 'groupId' | 'isGroupContent'> | null;
  rootTextLength: number;
  guildMember?: boolean;
}): boolean {
  if (!input.ready || !input.post) return false;
  if (
    !isCatchUpEligibleRoot(input.post, {
      guildMember: input.guildMember,
    })
  ) {
    return false;
  }
  return input.rootTextLength >= CATCH_UP_POST_SUMMARY_MIN_CHARS;
}

/** Account ids referenced as @mentions inside Catch me up bullet prose. */
export function catchUpMentionAccountIds(texts: readonly string[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const text of texts) {
    for (const segment of splitPostRichText(text)) {
      if (segment.type !== 'mention') continue;
      const id = segment.accountId.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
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

/**
 * Reader piece must stay writing-only. A thread-shaped payload means the
 * gateway ignored `scope: "piece"` (or cited a reply) — reject it.
 */
export function isPieceSummaryPayload(input: {
  postId: string;
  bullets: readonly ThreadCatchUpBullet[];
  replyCount: number | null;
}): boolean {
  if (input.replyCount != null && input.replyCount > 0) return false;
  const rootId = input.postId.trim();
  if (!rootId || input.bullets.length === 0) return false;
  return input.bullets.every((bullet) => bullet.replyId === rootId);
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
  maxPages?: number;
}): Promise<{
  status: CiteExpandStatus;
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
  const maxPages = input.maxPages ?? CITE_PAGE_BUDGET;
  for (let page = 0; page < maxPages; page += 1) {
    let next: PostRow[];
    try {
      next = await input.fetchPage(replyLoadMoreCursor(replies));
    } catch {
      return { status: 'error', replies, hasMore: false };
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
  return { status: 'unreachable', replies, hasMore: true };
}

export async function requestThreadSummary(
  author: string,
  postId: string,
  signal: AbortSignal,
  /** Connected account. Used only to mint a silent viewer JWT. */
  viewerAccountId?: string | null,
  scope: CatchUpSummaryScope = 'thread'
): Promise<
  | { ok: true; bullets: ThreadCatchUpBullet[]; replyCount: number | null }
  | { ok: false }
> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(await summaryAuthorizationHeaders(viewerAccountId)),
  };
  const response = await fetch('/api/onapi/summaries/thread', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      author,
      postId,
      ...(scope === 'piece' ? { scope: 'piece' } : {}),
    }),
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
  const replyCount = readCatchUpReplyCount(body);
  if (
    scope === 'piece' &&
    !isPieceSummaryPayload({ postId, bullets, replyCount })
  ) {
    return { ok: false };
  }
  return { ok: true, bullets, replyCount };
}
