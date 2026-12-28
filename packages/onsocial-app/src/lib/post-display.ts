import type { PostRow } from '@onsocial/sdk';
import {
  formatSocialCalendarTime,
  formatSocialRelativeTime,
} from '@onsocial/ui';
import {
  parsePostContentLabels,
  postHasContentLabels,
  sensitiveGateLabel,
} from '@/lib/post-content-labels';

/** Composer hard cap for post body text. */
export const POST_TEXT_MAX_LENGTH = 4000;

/**
 * Stored size cap for post body text. The SDK keeps a whole post under 5700
 * bytes; the rest is left for the key, reply links and media.
 */
export const POST_TEXT_MAX_BYTES = 4800;

/** Bytes this text takes once stored as JSON. */
export function postTextStoredBytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      if (code === 0x22 || code === 0x5c) bytes += 2;
      else if (code < 0x20) {
        bytes +=
          code === 0x08 ||
          code === 0x09 ||
          code === 0x0a ||
          code === 0x0c ||
          code === 0x0d
            ? 2
            : 6;
      } else bytes += 1;
    } else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else bytes += 6;
    } else if (code >= 0xd800 && code <= 0xdfff) bytes += 6;
    else bytes += 3;
  }
  return bytes;
}

/** Room left under whichever cap is tighter: characters or stored size. */
export function postTextRemaining(text: string): number {
  return Math.min(
    POST_TEXT_MAX_LENGTH - text.length,
    POST_TEXT_MAX_BYTES - postTextStoredBytes(text)
  );
}

export function postTextFits(text: string): boolean {
  return postTextRemaining(text) >= 0;
}

/** Feed / list preview before “Show more” (text-only). */
export const POST_FEED_PREVIEW_CHARS = 280;

/** Tighter feed preview when the card also shows media. */
export const POST_FEED_PREVIEW_CHARS_WITH_MEDIA = 140;

/** Quoted-post inset preview. */
export const POST_QUOTE_PREVIEW_CHARS = 120;

/** Launcher / shelf post peek excerpt. */
export const POST_PEEK_EXCERPT_CHARS = 120;

const POST_KIND_PEEK_LABELS: Record<string, string> = {
  poll: 'Poll',
  text: 'Post',
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  repost: 'Repost',
  quote: 'Quote',
};

/** Soft warn in composer when remaining budget dips below this. */
export const POST_TEXT_WARN_REMAINING = 200;

export function parsePostText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      text?: unknown;
      body?: unknown;
      content?: unknown;
    };

    if (typeof parsed.text === 'string') return parsed.text.trim();
    if (typeof parsed.body === 'string') return parsed.body.trim();
    if (typeof parsed.content === 'string') return parsed.content.trim();
  } catch {
    // plain text fallback
  }

  return trimmed;
}

/** Poll embed stored on post JSON (`embeds[].kind === 'poll'`). */
export interface PostPollEmbed {
  kind: 'poll';
  question: string;
  options: string[];
  closesAt?: number;
}

export function parsePostPollEmbed(value: string): PostPollEmbed | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as { embeds?: unknown };
    if (!Array.isArray(parsed.embeds)) return null;

    for (const entry of parsed.embeds) {
      if (!entry || typeof entry !== 'object') continue;
      const embed = entry as Record<string, unknown>;
      if (embed.kind !== 'poll') continue;
      if (typeof embed.question !== 'string' || !embed.question.trim()) {
        continue;
      }
      if (!Array.isArray(embed.options)) continue;
      const options = embed.options
        .filter((option): option is string => typeof option === 'string')
        .map((option) => option.trim())
        .filter(Boolean);
      if (options.length < 2) continue;

      const closesAt =
        typeof embed.closesAt === 'number' && Number.isFinite(embed.closesAt)
          ? embed.closesAt
          : undefined;

      return {
        kind: 'poll',
        question: embed.question.trim(),
        options,
        closesAt,
      };
    }
  } catch {
    return null;
  }

  return null;
}

/** Collection (Drop) embed stored on post JSON (`embeds[].kind === 'collection'`). */
export interface PostCollectionEmbed {
  kind: 'collection';
  chain: string;
  contract: string;
  collectionId: string;
  /** Holder edition when the post is about a specific seat / token. */
  tokenId?: string;
}

export function parsePostCollectionEmbed(
  value: string
): PostCollectionEmbed | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as { embeds?: unknown };
    if (!Array.isArray(parsed.embeds)) return null;

    for (const entry of parsed.embeds) {
      if (!entry || typeof entry !== 'object') continue;
      const embed = entry as Record<string, unknown>;
      if (embed.kind !== 'collection') continue;
      if (typeof embed.chain !== 'string' || !embed.chain.trim()) continue;
      if (typeof embed.contract !== 'string' || !embed.contract.trim()) {
        continue;
      }
      if (
        typeof embed.collectionId !== 'string' ||
        !embed.collectionId.trim()
      ) {
        continue;
      }
      const tokenId =
        typeof embed.tokenId === 'string' && embed.tokenId.trim()
          ? embed.tokenId.trim()
          : undefined;
      return {
        kind: 'collection',
        chain: embed.chain.trim(),
        contract: embed.contract.trim(),
        collectionId: embed.collectionId.trim(),
        ...(tokenId ? { tokenId } : {}),
      };
    }
  } catch {
    return null;
  }

  return null;
}

/** Token embed for post-minted / non-collection resale announces. */
export interface PostTokenEmbed {
  kind: 'token';
  chain: string;
  contract: string;
  tokenId: string;
}

export function parsePostTokenEmbed(value: string): PostTokenEmbed | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as { embeds?: unknown };
    if (!Array.isArray(parsed.embeds)) return null;

    for (const entry of parsed.embeds) {
      if (!entry || typeof entry !== 'object') continue;
      const embed = entry as Record<string, unknown>;
      if (embed.kind !== 'token') continue;
      if (typeof embed.chain !== 'string' || !embed.chain.trim()) continue;
      if (typeof embed.contract !== 'string' || !embed.contract.trim()) {
        continue;
      }
      if (typeof embed.tokenId !== 'string' || !embed.tokenId.trim()) continue;
      return {
        kind: 'token',
        chain: embed.chain.trim(),
        contract: embed.contract.trim(),
        tokenId: embed.tokenId.trim(),
      };
    }
  } catch {
    return null;
  }

  return null;
}

/** Optional first-paint snapshot under `x.onsocial.drop`. */
export interface DropPaintSnapshot {
  /** Present for Drop announces; omitted for token-only (`s:`) resales. */
  collectionId?: string;
  tokenId?: string;
  title?: string;
  mediaUrl?: string;
  mediumKind?: string;
  /** Card ask, so the Drop link can paint before the catalog round trip. */
  priceNear?: string;
  /** Original mint post path for See original. */
  sourcePostPath?: string;
}

export function parseDropPaintSnapshot(
  value: string
): DropPaintSnapshot | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as {
      x?: { onsocial?: { drop?: unknown } };
    };
    const drop = parsed.x?.onsocial?.drop;
    if (!drop || typeof drop !== 'object' || Array.isArray(drop)) return null;
    const record = drop as Record<string, unknown>;
    const collectionId =
      typeof record.collectionId === 'string' && record.collectionId.trim()
        ? record.collectionId.trim()
        : undefined;
    const tokenId =
      typeof record.tokenId === 'string' && record.tokenId.trim()
        ? record.tokenId.trim()
        : undefined;
    if (!collectionId && !tokenId) return null;
    const title =
      typeof record.title === 'string' && record.title.trim()
        ? record.title.trim()
        : undefined;
    const mediaUrl =
      typeof record.mediaUrl === 'string' && record.mediaUrl.trim()
        ? record.mediaUrl.trim()
        : typeof record.mediaCid === 'string' && record.mediaCid.trim()
          ? record.mediaCid.trim()
          : undefined;
    const mediumKind =
      typeof record.mediumKind === 'string' && record.mediumKind.trim()
        ? record.mediumKind.trim().toLowerCase()
        : undefined;
    const priceNear =
      typeof record.priceNear === 'string' && record.priceNear.trim()
        ? record.priceNear.trim()
        : undefined;
    const sourcePostPath =
      typeof record.sourcePostPath === 'string' && record.sourcePostPath.trim()
        ? record.sourcePostPath.trim()
        : undefined;
    return {
      ...(collectionId ? { collectionId } : {}),
      ...(tokenId ? { tokenId } : {}),
      ...(title ? { title } : {}),
      ...(mediaUrl ? { mediaUrl } : {}),
      ...(mediumKind ? { mediumKind } : {}),
      ...(priceNear ? { priceNear } : {}),
      ...(sourcePostPath ? { sourcePostPath } : {}),
    };
  } catch {
    return null;
  }
}

/** Fixed locale so SSR and the browser never disagree on month/day order. */
const POST_TIMESTAMP_LOCALE = 'en-US';

/** Hover and machine time for a short stamp. Empty when the instant is missing. */
export function socialTimeProps(
  timestamp: number | string | null | undefined
): { dateTime?: string; title?: string } {
  if (timestamp == null || timestamp === '' || timestamp === 0) return {};
  const dateTime = postTimestampIso(timestamp);
  const title = formatPostTimestamp(timestamp);
  if (!dateTime || title === 'Unknown time') return {};
  return { dateTime, title };
}

export function formatPostTimestamp(blockTimestamp: number | string): string {
  const date = resolvePostDate(blockTimestamp);
  if (!date) return 'Unknown time';

  // Always include the year — clearer on thread roots than “Jul 15, 4:12 PM”.
  return new Intl.DateTimeFormat(POST_TIMESTAMP_LOCALE, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function resolvePostDate(blockTimestamp: number | string): Date | null {
  // GraphQL bigint timestamps can exceed Number.MAX_SAFE_INTEGER (ns). Parse
  // via BigInt so nanosecond strings do not round before the unit scale.
  let ms: number;
  if (typeof blockTimestamp === 'string') {
    const trimmed = blockTimestamp.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    try {
      const value = BigInt(trimmed);
      if (value <= 0n) return null;
      const asMs =
        value > 100_000_000_000_000_000n
          ? value / 1_000_000n
          : value > 100_000_000_000_000n
            ? value / 1_000n
            : value > 100_000_000_000n
              ? value
              : value * 1000n;
      ms = Number(asMs);
    } catch {
      return null;
    }
  } else {
    if (!Number.isFinite(blockTimestamp) || blockTimestamp <= 0) {
      return null;
    }
    ms =
      blockTimestamp > 100_000_000_000_000_000
        ? blockTimestamp / 1_000_000
        : blockTimestamp > 100_000_000_000_000
          ? blockTimestamp / 1_000
          : blockTimestamp > 100_000_000_000
            ? blockTimestamp
            : blockTimestamp * 1000;
  }
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function postTimestampIso(
  blockTimestamp: number | string
): string | undefined {
  return resolvePostDate(blockTimestamp)?.toISOString();
}

/**
 * Compact feed stamp: `now`, `5m`, `2h`, `3d`, then `Mar 12` or `Mar 12 '24`.
 * Pair with the absolute time (title/dateTime) for precision on demand.
 */
export function formatRelativePostTimestamp(
  blockTimestamp: number | string,
  now: Date = new Date()
): string {
  const date = resolvePostDate(blockTimestamp);
  if (!date) return 'Unknown time';
  return (
    formatSocialRelativeTime(date.getTime(), now.getTime()) || 'Unknown time'
  );
}

export type SocialPeekStamp = {
  label: string;
  /** Relative phrase (`5m ago`) or calendar title for hover / SR. */
  title: string;
  dateTime: string;
};

/**
 * Peek / chip stamp — same short label as the feed, social title + ISO for
 * `<time dateTime>`. Pass a shared `now` so a screen clock can tick together.
 */
export function formatSocialPeekStamp(
  blockTimestamp: number | string | null | undefined,
  now: Date = new Date()
): SocialPeekStamp | null {
  if (blockTimestamp == null || blockTimestamp === '' || blockTimestamp === 0) {
    return null;
  }
  const date = resolvePostDate(blockTimestamp);
  if (!date) return null;
  const calendar = formatSocialCalendarTime(date.getTime(), now.getTime());
  if (!calendar?.label) return null;
  return {
    label: calendar.label,
    title: calendar.title,
    dateTime: date.toISOString(),
  };
}

/** Writing shelf meta — full calendar date (always includes year). */
export function formatWritingShelfTimestamp(
  blockTimestamp: number | string,
  _now: Date = new Date()
): string {
  const date = resolvePostDate(blockTimestamp);
  if (!date) return 'Unknown time';

  return new Intl.DateTimeFormat(POST_TIMESTAMP_LOCALE, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function postKey(post: PostRow): string {
  return `${post.accountId}:${post.postId}`;
}

export function postFeedPreviewLimit(hasMedia: boolean): number {
  return hasMedia
    ? POST_FEED_PREVIEW_CHARS_WITH_MEDIA
    : POST_FEED_PREVIEW_CHARS;
}

/** Collapse whitespace runs for preview measurement (quotes / feed). */
export function normalizePostPreviewText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Truncate for preview surfaces. Returns original when it already fits;
 * otherwise ends with an ellipsis character.
 */
export function truncatePostPreview(text: string, maxChars: number): string {
  const normalized = normalizePostPreviewText(text);
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars).trimEnd()}…`;
}

function readStoredArticleTitle(value: string): string {
  try {
    const parsed = JSON.parse(value) as {
      x?: { onsocial?: { article?: { title?: unknown } } };
    };
    const title = parsed.x?.onsocial?.article?.title;
    return typeof title === 'string' ? title.trim() : '';
  } catch {
    return '';
  }
}

function firstMeaningfulLine(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/**
 * Work title for Amplify chrome. Empty when the post has no named work —
 * omit the line; never invent Photo / Video / Drop.
 */
export function amplifyWorkTitle(
  value: string,
  fallbackTitle?: string | null
): string {
  const articleTitle = readStoredArticleTitle(value);
  if (articleTitle) return articleTitle;

  const question = parsePostPollEmbed(value)?.question.trim() ?? '';
  if (question) return question;

  const dropTitle = parseDropPaintSnapshot(value)?.title?.trim() ?? '';
  if (dropTitle) return dropTitle;

  const fallback = fallbackTitle?.trim() ?? '';
  if (fallback) return fallback;

  return firstMeaningfulLine(parsePostText(value));
}

/**
 * One-line launcher peek copy — text first, then poll question / drop title,
 * then kind-aware fallbacks. Safe mode replaces labeled bodies with the gate
 * label (same helper as write-dock previews).
 */
export function formatPostPeekExcerpt(
  value: string,
  options?: { kind?: string | null; postId?: string; safeMode?: boolean }
): string {
  if (options?.safeMode) {
    const labels = parsePostContentLabels(value);
    if (postHasContentLabels(labels)) {
      return truncatePostPreview(
        sensitiveGateLabel(labels),
        POST_PEEK_EXCERPT_CHARS
      );
    }
  }

  const articleTitle = readStoredArticleTitle(value);
  if (articleTitle) {
    return truncatePostPreview(articleTitle, POST_PEEK_EXCERPT_CHARS);
  }

  const text = parsePostText(value).trim();
  if (text) {
    return truncatePostPreview(text, POST_PEEK_EXCERPT_CHARS);
  }

  const poll = parsePostPollEmbed(value);
  if (poll) {
    return truncatePostPreview(poll.question, POST_PEEK_EXCERPT_CHARS);
  }

  const drop = parseDropPaintSnapshot(value);
  if (drop?.title) {
    return truncatePostPreview(drop.title, POST_PEEK_EXCERPT_CHARS);
  }

  if (parsePostCollectionEmbed(value)) {
    return 'Drop';
  }

  if (parsePostTokenEmbed(value)) {
    return 'Token';
  }

  const kind = options?.kind?.trim().toLowerCase() ?? '';
  if (kind && POST_KIND_PEEK_LABELS[kind]) {
    return POST_KIND_PEEK_LABELS[kind]!;
  }
  if (kind) {
    return `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
  }

  const postId = options?.postId?.trim();
  if (postId) return `Post ${postId}`;
  return 'Post';
}

export function postPreviewNeedsExpand(
  text: string,
  maxChars: number
): boolean {
  return normalizePostPreviewText(text).length > maxChars;
}

/** Closed feed body line budget — media peeks at 3; text at 6. */
export function postFeedClosedLines(hasMedia: boolean): number {
  return hasMedia ? 3 : 6;
}

/**
 * Feed body will not fit the closed line cap. Character length is the same
 * check as an article Read control. Extra hard breaks count too, because a
 * short line still takes a row.
 */
export function postFeedBodyOverflows(
  text: string,
  hasMedia: boolean
): boolean {
  const closedLines = postFeedClosedLines(hasMedia);
  if (text.split(/\r?\n/).length > closedLines) return true;
  return postPreviewNeedsExpand(text, postFeedPreviewLimit(hasMedia));
}
