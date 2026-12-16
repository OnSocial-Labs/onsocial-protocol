import {
  adoptAppLenisScroll,
  getAppLenis,
  readAppScrollTop,
} from '@/lib/app-lenis-registry';

export type ThreadLoadState = 'loading' | 'ready' | 'missing' | 'error';

/**
 * After the first under-header land, ancestor hops + quote/media soft-fill
 * can still grow above the opened post. Timed re-seats absorb that without
 * a lasting observer. Shared with `useThreadLandAppear`.
 */
export const THREAD_LAND_SEAT_GUARD_MS = [48, 160, 360, 720, 1200] as const;

/**
 * Show “End of thread.” on the land spacer once it is tall enough to read
 * as empty black, not a hairline pad.
 */
export const THREAD_LAND_SPACER_LABEL_MIN_PX = 160;

/**
 * Gap between a focused reply bottom and the write dock when revealing /
 * compose-landing above the dock. Shared with keyboard reply reveal.
 */
export const REPLY_REVEAL_MARGIN_PX = 12;

/**
 * Cover lifts when the root is ready (or the load ended without a root).
 *
 * Permalink / SSR opens still wait for the first reply page so OP + directs
 * paint together. A feed-row open already showed the OP on the list — lift
 * with that seed. Directs that were coalesced under the OP on the list must
 * be seeded too (`feedVisibleThreadSeedReplies`); only unseen directs soft-fill.
 */
export function threadCoverReady(input: {
  loadState: ThreadLoadState;
  hasRoot: boolean;
  /** False while the first reply page is still in flight. */
  repliesResolved?: boolean;
  /** Feed-row seed — OP is already on screen. */
  rootFromFeed?: boolean;
}): boolean {
  if (input.loadState === 'missing' || input.loadState === 'error') return true;
  if (!(input.loadState === 'ready' && input.hasRoot)) return false;
  if (input.rootFromFeed) return true;
  return input.repliesResolved !== false;
}

/**
 * The replies/quotes control stays in the row either way, so the seat does
 * not move. Reveal uses the shared appear; hold keeps the box and hides it.
 */
export function threadControlPresenceClass(visible: boolean): string {
  return visible ? 'thread-controls-reveal' : 'thread-controls-hold';
}

/**
 * A painted thread reloads behind the card. A thread that is not on screen
 * yet stays covered until its root is in hand. Replies fill in underneath.
 */
export function planThreadLoad(
  paintedKey: string | null,
  key: string
): { background: boolean; paintedKey: string } {
  return {
    background: paintedKey === key,
    paintedKey: key,
  };
}

function threadScroller(post: HTMLElement): HTMLElement | null {
  const node: unknown = post.closest('.os-app-screen-body');
  if (!node || typeof node !== 'object') return null;
  const scroller = node as HTMLElement;
  if (typeof scroller.scrollTop !== 'number') return null;
  if (typeof scroller.getBoundingClientRect !== 'function') return null;
  return scroller;
}

function parsedPad(value: string): number {
  const pad = Number.parseFloat(value);
  return Number.isFinite(pad) ? pad : 0;
}

/** Content origin at scroll 0 (chrome + page pad). */
export function threadContentInset(
  scroller: HTMLElement,
  post: HTMLElement
): number {
  if (typeof getComputedStyle !== 'function') {
    return 0;
  }
  const page =
    typeof post.closest === 'function'
      ? post.closest('.os-app-chrome-page')
      : null;
  if (
    page &&
    typeof page === 'object' &&
    typeof (page as HTMLElement).getBoundingClientRect === 'function'
  ) {
    const box = page as HTMLElement;
    return (
      box.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      readAppScrollTop(scroller) +
      parsedPad(getComputedStyle(box).paddingTop)
    );
  }
  return parsedPad(getComputedStyle(scroller).paddingTop);
}

/** Pin scroll + Lenis (stop → resize → immediate scrollTo → start). */
export function pinThreadScroll(scroller: HTMLElement, top: number): void {
  scroller.scrollTop = top;
  if (!getAppLenis(scroller)) return;
  adoptAppLenisScroll(scroller);
}

/**
 * How far the focused post top sits below (positive) or above the under-header
 * seat. Landmark is the post block — same optical top for root, reply, repost.
 */
export function openedPostPinDeficit(
  post: HTMLElement,
  scroller: HTMLElement
): number {
  const goal =
    scroller.getBoundingClientRect().top + threadContentInset(scroller, post);
  return post.getBoundingClientRect().top - goal;
}

/** Put the opened post's top on the shared under-header seat. */
export function scrollOpenedPostUnderHeader(post: HTMLElement): boolean {
  const scroller = threadScroller(post);
  if (!scroller) return false;
  const liveTop = readAppScrollTop(scroller);
  const top = openedPostPinDeficit(post, scroller) + liveTop;
  if (Math.abs(liveTop - top) <= 1) return true;
  pinThreadScroll(scroller, top);
  return true;
}

/** True when the post top already sits on the under-header seat (no re-pin). */
export function openedPostInUnderHeaderBand(
  post: HTMLElement,
  tolerancePx = 8
): boolean {
  const scroller = threadScroller(post);
  if (!scroller) return false;
  return Math.abs(openedPostPinDeficit(post, scroller)) <= tolerancePx;
}

/**
 * Compose confirm — keep the new reply in view above the write dock.
 * Deep-link / cite land still uses under-header pin.
 */
export function scrollOpenedPostAboveWriteDock(
  post: HTMLElement,
  marginPx = REPLY_REVEAL_MARGIN_PX
): boolean {
  const dock =
    typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>(
          '.portfolio-summon-dock:has(.os-write-dock)'
        )
      : null;
  if (!dock) return false;
  const overlap =
    post.getBoundingClientRect().bottom +
    marginPx -
    dock.getBoundingClientRect().top;
  if (overlap <= 0) return true;
  const scroller = threadScroller(post);
  if (!scroller) return false;
  pinThreadScroll(scroller, readAppScrollTop(scroller) + overlap);
  return true;
}

/** Focus reply or opened OP node for dock / keyboard reveal. */
export function queryThreadFocusOrOpenedPost(
  postId: string
): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const id = postId.trim();
  if (!id) return null;
  const escaped = CSS.escape(id);
  return document.querySelector<HTMLElement>(
    `[data-thread-focus-reply="${escaped}"], [data-thread-opened-post="${escaped}"]`
  );
}

/**
 * Next frame: one dock land for the answered post (keyboard reply tap).
 * Same helper as compose confirm — no parallel margin math.
 */
export function scheduleOpenedPostAboveWriteDock(postId: string): void {
  if (typeof window === 'undefined') return;
  const id = postId.trim();
  if (!id) return;
  window.requestAnimationFrame(() => {
    const node = queryThreadFocusOrOpenedPost(id);
    if (node) scrollOpenedPostAboveWriteDock(node);
  });
}

/** Document Y of the focused post top inside the thread scroller. */
export function openedPostDocumentTop(
  post: HTMLElement,
  scroller: HTMLElement
): number {
  return (
    post.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    readAppScrollTop(scroller)
  );
}

/**
 * A background refresh that will not paint the reply page (empty root read,
 * or a thrown root read). Drop the reply skeleton. Whisper when the reply
 * page or the root read failed. An empty indexed read is Deleted, so a
 * reply page that succeeded settles quietly.
 */
export function backgroundRefreshReplySeat(input: {
  replyPageFailed: boolean;
  rootThrew: boolean;
}): {
  repliesResolved: true;
  shareTailReady: true;
  whisper: boolean;
} {
  return {
    repliesResolved: true,
    shareTailReady: true,
    whisper: input.replyPageFailed || input.rootThrew,
  };
}

/**
 * Reply-skeleton rows while the first page loads.
 * One reply reserves one row. Two or more reserve two.
 * Zero, or a count that has not arrived, returns 0 so the More from seat stays.
 */
export function threadTailReplySkeletonRows(
  repliesResolved: boolean,
  replyCount: number | string | null | undefined
): number {
  if (repliesResolved) return 0;
  const count =
    typeof replyCount === 'number' ? replyCount : Number(replyCount);
  if (!Number.isFinite(count) || count <= 0) return 0;
  return count === 1 ? 1 : 2;
}

/** One catch-up pair. A newer reply replaces timers that have not fired. */
export function armThreadReconcile(
  timers: number[],
  delaysMs: readonly number[],
  run: () => void
): void {
  for (const timer of timers) window.clearTimeout(timer);
  timers.length = 0;
  for (const delay of delaysMs) {
    timers.push(window.setTimeout(run, delay));
  }
}

/** Keep the focused post still when content above grows — delta scroll, not re-pin. */
export function compensateOpenedPostAboveShift(
  post: HTMLElement,
  scroller: HTMLElement,
  previousDocumentTop: number
): number {
  const next = openedPostDocumentTop(post, scroller);
  const delta = next - previousDocumentTop;
  if (Math.abs(delta) < 0.5) return next;
  pinThreadScroll(scroller, readAppScrollTop(scroller) + delta);
  return openedPostDocumentTop(post, scroller);
}
