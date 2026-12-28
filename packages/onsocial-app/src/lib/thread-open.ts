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
export const THREAD_LAND_SEAT_GUARD_MS = [160, 1200] as const;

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

/** Seat the controls row only when a control shows or known counts expect one. */
export function threadControlsRowSeated(input: {
  hasReplies: boolean;
  hasShares: boolean;
  /** Known reply counts, most trusted first. */
  replyCounts: ReadonlyArray<number | string | null | undefined>;
  /** The reply read settled, so known counts no longer hold an empty seat. */
  repliesSettled?: boolean;
}): boolean {
  if (input.hasReplies || input.hasShares) return true;
  if (input.repliesSettled) return false;
  const known = input.replyCounts.find(
    (count) => count != null && count !== '' && Number.isFinite(Number(count))
  );
  return Number(known ?? 0) > 0;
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

function writeDock(): HTMLElement | null {
  return typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>(
        '.portfolio-summon-dock:has(.os-write-dock)'
      )
    : null;
}

/** Lowest Y a post can reach before the write dock covers it. */
function threadFloor(scroller: HTMLElement, marginPx: number): number {
  const bottom = scroller.getBoundingClientRect().bottom;
  const dock = writeDock();
  const dockTop = dock ? dock.getBoundingClientRect().top : bottom;
  return Math.min(bottom, dockTop > 0 ? dockTop : bottom) - marginPx;
}

/**
 * Scroll top that seats a focused reply. The post it answers stays above it
 * when both fit on screen; otherwise the reply takes the under-header seat.
 * Never scrolls past the end of the thread.
 */
export function focusReplyScrollTop(
  reply: HTMLElement,
  answered: HTMLElement | null,
  scroller: HTMLElement
): number {
  const liveTop = readAppScrollTop(scroller);
  const seat =
    scroller.getBoundingClientRect().top + threadContentInset(scroller, reply);
  const box = reply.getBoundingClientRect();
  let top = box.top;
  if (answered && answered !== reply) {
    const above = answered.getBoundingClientRect().top;
    const room = threadFloor(scroller, REPLY_REVEAL_MARGIN_PX) - seat;
    if (above < box.top && box.bottom - above <= room) top = above;
  }
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  return Math.min(max, Math.max(0, liveTop + top - seat));
}

function postScroller(post: HTMLElement): HTMLElement | null {
  const node: unknown = post.closest('.os-app-screen-body, .glass-sheet-body');
  if (!node || typeof node !== 'object') return null;
  const scroller = node as HTMLElement;
  if (typeof scroller.scrollTop !== 'number') return null;
  if (typeof scroller.getBoundingClientRect !== 'function') return null;
  return scroller;
}

const dockLifts = new WeakMap<Element, number>();

/** True when this scroll is the dock lifting a post into view. */
export function isDockLiftScroll(scroller: Element, top: number): boolean {
  const lifted = dockLifts.get(scroller);
  return lifted != null && Math.abs(lifted - top) <= 1;
}

/**
 * Keep a post in view above the write dock. A post that sits above the
 * screen comes down under the header.
 */
export function scrollOpenedPostAboveWriteDock(
  post: HTMLElement,
  marginPx = REPLY_REVEAL_MARGIN_PX
): boolean {
  const dock = writeDock();
  if (!dock) return false;
  const scroller = postScroller(post);
  if (!scroller) return false;
  const box = post.getBoundingClientRect();
  const seat =
    scroller.getBoundingClientRect().top + threadContentInset(scroller, post);
  const above = box.top - seat;
  const overlap = box.bottom + marginPx - dock.getBoundingClientRect().top;
  const hidden = box.top + box.height / 2 < seat;
  const shift = hidden
    ? above
    : Math.min(Math.max(0, overlap), Math.max(0, above));
  if (Math.abs(shift) <= 1) return true;
  pinThreadScroll(scroller, Math.max(0, readAppScrollTop(scroller) + shift));
  dockLifts.set(scroller, scroller.scrollTop);
  return true;
}

/** Focus reply or opened OP node for dock / keyboard reveal. */
export function queryThreadFocusOrOpenedPost(
  postId: string,
  scope: ParentNode | null | undefined
): HTMLElement | null {
  const id = postId.trim();
  if (!id || !scope) return null;
  const escaped = CSS.escape(id);
  return scope.querySelector<HTMLElement>(
    `[data-thread-focus-reply="${escaped}"], [data-thread-opened-post="${escaped}"]`
  );
}

let pressedCard: WeakRef<HTMLElement> | null = null;

/** The same post can show twice, so the pressed card wins. */
export function rememberPressedPostCard(from: HTMLElement): void {
  const card = from.closest<HTMLElement>('[data-post-card]');
  pressedCard =
    card && typeof WeakRef === 'function' ? new WeakRef(card) : null;
}

/** The card for this post on the screen in front. */
export function queryPostCard(
  key: string,
  scope?: ParentNode | null
): HTMLElement | null {
  const pressed = pressedCard?.deref();
  if (
    pressed?.isConnected &&
    pressed.dataset.postCard === key &&
    (!scope || scope.contains(pressed))
  ) {
    return pressed;
  }
  const selector = `[data-post-card="${CSS.escape(key)}"]`;
  if (scope) return scope.querySelector<HTMLElement>(selector);
  const cards = document.querySelectorAll<HTMLElement>(selector);
  for (let index = cards.length - 1; index >= 0; index -= 1) {
    const card = cards[index]!;
    if (card.closest('.post-thread-sheet-parked, [hidden], [inert]')) continue;
    if (card.getClientRects().length > 0) return card;
  }
  return null;
}

const DOCK_SETTLE_MAX_MS = 800;
const DOCK_STILL_FRAMES = 3;
let cancelDockLand: (() => void) | null = null;

/** One dock land for the answered post once the reply box has settled. */
export function scheduleOpenedPostAboveWriteDock(
  key: string,
  scope?: ParentNode | null
): void {
  if (typeof window === 'undefined' || !key) return;
  cancelDockLand?.();
  const started = performance.now();
  let last = Number.NaN;
  let still = 0;
  let frame = 0;
  const cancel = () => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener('wheel', cancel, true);
    window.removeEventListener('touchmove', cancel, true);
    if (cancelDockLand === cancel) cancelDockLand = null;
  };
  const tick = () => {
    const dock = writeDock();
    const top = dock ? dock.getBoundingClientRect().top : Number.NaN;
    still = Math.abs(top - last) < 0.5 ? still + 1 : 0;
    last = top;
    if (
      still < DOCK_STILL_FRAMES &&
      performance.now() - started < DOCK_SETTLE_MAX_MS
    ) {
      frame = window.requestAnimationFrame(tick);
      return;
    }
    cancel();
    const node = queryPostCard(key, scope);
    if (node) scrollOpenedPostAboveWriteDock(node);
  };
  window.addEventListener('wheel', cancel, { capture: true, passive: true });
  window.addEventListener('touchmove', cancel, {
    capture: true,
    passive: true,
  });
  cancelDockLand = cancel;
  frame = window.requestAnimationFrame(tick);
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
