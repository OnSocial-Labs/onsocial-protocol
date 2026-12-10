import type { ThreadSummaryResult } from './thread-summary.js';

/** Enough for open threads during a session, then the oldest entry drops. */
const DEFAULT_LIMIT = 128;
/** Reopen within this window reuses the summary for the same reply count. */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

interface CacheEntry {
  result: ThreadSummaryResult;
  expiresAt: number;
}

/**
 * In-process summary cache. Keyed by scope (thread vs piece), partition
 * (public vs member:viewer), author, post, and reply count so a new reply
 * misses on thread and the same ask reopens without another model call.
 * Piece and thread never share a hit. Members hits never share with public.
 */
export class ThreadSummaryCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(
    private readonly limit = DEFAULT_LIMIT,
    private readonly ttlMs = DEFAULT_TTL_MS
  ) {}

  static key(
    author: string,
    postId: string,
    replyCount: number,
    partition = 'public',
    scope = 'thread'
  ): string {
    return `${scope}\0${partition}\0${author}\0${postId}\0${replyCount}`;
  }

  get(
    author: string,
    postId: string,
    replyCount: number,
    partition = 'public',
    scope = 'thread'
  ): ThreadSummaryResult | null {
    const key = ThreadSummaryCache.key(
      author,
      postId,
      replyCount,
      partition,
      scope
    );
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.result;
  }

  set(
    author: string,
    postId: string,
    replyCount: number,
    result: ThreadSummaryResult,
    partition = 'public',
    scope = 'thread'
  ): void {
    // Cache hits only. Empty / errors must not sticky-block a later good ask.
    if (result.outcome !== 'ok') return;
    const key = ThreadSummaryCache.key(
      author,
      postId,
      replyCount,
      partition,
      scope
    );
    this.entries.delete(key);
    this.entries.set(key, {
      result,
      expiresAt: Date.now() + this.ttlMs,
    });
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest == null) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

export const threadSummaryCache = new ThreadSummaryCache();

export function clearThreadSummaryCache(): void {
  threadSummaryCache.clear();
}
