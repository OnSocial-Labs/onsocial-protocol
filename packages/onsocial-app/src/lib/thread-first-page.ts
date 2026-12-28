import {
  compareHasuraInt,
  postContentPath,
  type PostRow,
  type ThreadNode,
} from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { boundWriteDockViewer } from '@/lib/os-write-dock';
import { invalidateQuotesSession } from '@/lib/quotes-session-cache';
import { leafThreadNode } from '@/lib/thread-display';
import { loadThreadPage, type LoadedThreadPage } from '@/lib/thread-page';
import {
  invalidateThreadSession,
  THREAD_SESSION_STALE_MS,
  threadSessionIsFresh,
} from '@/lib/thread-session-cache';

/** Settled first pages kept this session. */
const THREAD_FIRST_PAGE_LIMIT = 15;

/**
 * Soft refresh must not replace quotes/reposters after load-more — a slow
 * first-page fetch would wipe appended rows. Foreground reload may replace.
 */
export function shouldReplacePaginatedList(input: {
  background: boolean;
  paginated: boolean;
}): boolean {
  if (input.paginated && input.background) return false;
  return true;
}

export function directRepliesToTree(replies: PostRow[]): ThreadNode[] {
  return replies.map((post) => leafThreadNode(post, postContentPath(post)));
}

export function threadContentPath(input: {
  accountId: string;
  postId: string;
  groupId?: string | null;
}): string {
  if (input.groupId) {
    return `${input.accountId}/groups/${input.groupId}/content/post/${input.postId}`;
  }
  return `${input.accountId}/post/${input.postId}`;
}

/**
 * Descending quotes load-more — older than the last painted composite tip.
 */
export function quoteLoadMoreCursor(quotes: readonly PostRow[]): {
  beforeBlockHeight?: number;
  beforeAccountId?: string;
  beforePostId?: string;
  offset?: number;
} {
  for (let index = quotes.length - 1; index >= 0; index -= 1) {
    const row = quotes[index];
    const height = row?.blockHeight;
    if (
      typeof height === 'number' &&
      height > 0 &&
      row.accountId &&
      row.postId
    ) {
      return {
        beforeBlockHeight: height,
        beforeAccountId: row.accountId,
        beforePostId: row.postId,
      };
    }
  }
  return { offset: quotes.length };
}

/**
 * Descending reposters load-more — older than the last painted timestamp.
 */
export function reposterLoadMoreCursor(
  reposters: ReadonlyArray<{ blockTimestamp?: string | number | null }>
): {
  beforeBlockTimestamp?: string | number;
  offset?: number;
} {
  for (let index = reposters.length - 1; index >= 0; index -= 1) {
    const stamp = reposters[index]?.blockTimestamp;
    if (stamp != null && compareHasuraInt(stamp, 0) > 0) {
      return { beforeBlockTimestamp: stamp };
    }
  }
  return { offset: reposters.length };
}

const firstPages = createAppCache<LoadedThreadPage>({
  name: 'thread-first-page',
  max: THREAD_FIRST_PAGE_LIMIT,
  ttlMs: THREAD_SESSION_STALE_MS,
  viewer: true,
});

/**
 * The first reply page for this thread. Repeat calls share the in-flight
 * request, and a finished page is reused while it is fresh.
 */
export function startThreadFirstPage(
  rootPath: string,
  viewer: string | null = boundWriteDockViewer()
): Promise<LoadedThreadPage> {
  const path = rootPath.trim();
  const cached = firstPages.get(path);
  if (cached) return Promise.resolve(cached);
  return firstPages.load(path, () =>
    loadThreadPage(createReadOnlyOnSocialClient(), path, { viewer })
  );
}

type ThreadPanelChunks = {
  personal: typeof import('@/features/home/live-personal-post-panel').LivePersonalPostPanel;
  guild: typeof import('@/features/guilds/live-guild-post-panel').LiveGuildPostPanel;
  quotes: typeof import('@/features/home/post-quotes-panel').PostQuotesPanel;
  drop: typeof import('@/features/scarces/collection-page-panel').CollectionPagePanel;
};

const loadedThreadPanels: Partial<ThreadPanelChunks> = {};

/** A sheet component already loaded in this tab, ready to render this frame. */
export function loadedThreadPanel<K extends keyof ThreadPanelChunks>(
  kind: K
): ThreadPanelChunks[K] | null {
  return loadedThreadPanels[kind] ?? null;
}

/** True after that sheet chunk has finished loading in this tab. */
export function postPanelChunkReady(
  surface: 'personal' | 'guild' = 'personal'
): boolean {
  return loadedThreadPanels[surface] != null;
}

/** Personal / guild post sheet chunks (dynamic, ssr: false). */
export function ensurePostPanelChunk(
  surface: 'personal' | 'guild' = 'personal'
): Promise<unknown> {
  if (surface === 'guild') {
    return import('@/features/guilds/live-guild-post-panel').then((mod) => {
      loadedThreadPanels.guild = mod.LiveGuildPostPanel;
      return mod;
    });
  }
  return import('@/features/home/live-personal-post-panel').then((mod) => {
    loadedThreadPanels.personal = mod.LivePersonalPostPanel;
    return mod;
  });
}

/**
 * Prefetch post + quotes sheets while a feed is on screen so a tap paints the
 * seeded OP instead of waiting on the download. Does not join the feed
 * bundle — idle / mount callers only. Returns the imports so open can await.
 */
export function warmPostPanels(): Promise<unknown> {
  return Promise.all([
    ensurePostPanelChunk('personal'),
    ensurePostPanelChunk('guild'),
    warmQuotesOpen(),
  ]);
}

/**
 * Drop place panel is its own chunk (dynamic, ssr: false). Warm it on Discover /
 * Market / layer mount so Just sold and list rows paint the seeded jacket on
 * first tap. Returns the import so open can await a cold chunk (no blank sheet).
 */
export function warmDropPanel(): Promise<unknown> {
  return import('@/features/scarces/collection-page-panel').then((mod) => {
    loadedThreadPanels.drop = mod.CollectionPagePanel;
    return mod;
  });
}

/**
 * Start post + drop sheet downloads as soon as a feed has rows (or the layer
 * mounts). Open still awaits — when this won the race, await is a microtask
 * and the sheet appears with the seeded row. Idle-only warm delayed first tap.
 */
export function warmFeedOpenChunks(): void {
  // A failed warm is retried by the open that needs the chunk.
  warmPostPanels().catch(() => undefined);
  warmDropPanel().catch(() => undefined);
}

/** Start the first reply page and the thread panel chunk on the tap. */
export function warmThreadOpen(
  rootPath: string,
  surface: 'personal' | 'guild' = 'personal'
): Promise<unknown> {
  const path = rootPath.trim();
  if (!path) return Promise.resolve();
  if (!threadSessionIsFresh(path)) {
    startThreadFirstPage(path).catch(() => undefined);
  }
  return ensurePostPanelChunk(surface).catch(() => undefined);
}

/** Prefetch the quotes panel chunk on View quotes intent. */
export function warmQuotesOpen(): Promise<unknown> {
  return import('@/features/home/post-quotes-panel').then((mod) => {
    loadedThreadPanels.quotes = mod.PostQuotesPanel;
    return mod;
  });
}

/**
 * Run heavy thread enrich (tree walk) after first paint. Idle when available;
 * timeout keeps enrich moving on busy main threads.
 */
export function scheduleThreadIdle(
  run: () => void,
  timeoutMs = 1500
): () => void {
  if (typeof window === 'undefined') {
    run();
    return () => {};
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(() => run(), { timeout: timeoutMs });
    return () => window.cancelIdleCallback(id);
  }
  const timer = window.setTimeout(run, Math.min(timeoutMs, 200));
  return () => window.clearTimeout(timer);
}

/** Drop a settled first page so the next open refetches after a local write. */
export function invalidateThreadFirstPage(rootPath: string): void {
  const path = rootPath.trim();
  if (!path) return;
  firstPages.delete(path);
}

/**
 * Local reply / quote / delete confirmed — drop SPA caches for this root so
 * the next open refetches instead of painting a pre-write first page.
 */
export function invalidateThreadOpenCaches(rootPath: string): void {
  const path = rootPath.trim();
  if (!path) return;
  invalidateThreadFirstPage(path);
  invalidateThreadSession(path);
  invalidateQuotesSession(path);
}

/** Test hook — module state must not leak between specs. */
export function clearThreadFirstPageCache(): void {
  firstPages.clear();
}
