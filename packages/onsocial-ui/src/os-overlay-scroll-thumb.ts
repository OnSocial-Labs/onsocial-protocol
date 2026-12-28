/**
 * Stable text scroller. The native bar takes no width, so a line does not
 * move when overflow starts or stops. On a fine pointer the thumb is painted
 * over the padding.
 *
 * New text columns add `os-stable-scroll`. The selectors below are the
 * surfaces that already scroll a column of lines.
 */
export const OS_STABLE_SCROLL_SELECTOR = [
  '.os-stable-scroll',
  '.os-app-screen-body',
  '.glass-sheet-body',
  '.os-app-chrome-scroller',
  '.portfolio-page',
  '.gate-scroll',
  '.drop-time-drum-list',
  '.protocol-on-chain-raw',
  '.app-storage-grants-list',
  '.account-editor-form-main',
  '.home-saved-feed-sheet-list',
  '.feed-photo-thread-body',
  '.os-reveal-inner.is-capped',
  '.post-quotes-page-scroll',
  '.post-quotes-screen:not(:has(.post-quotes-pager))',
  '.leaderboard-pager-scroll',
  '.scarce-clip-listen:has(.scarce-clip-listen-footer)',
].join(', ');

/** Scroll position after dragging the overlay thumb by `deltaY` pixels. */
export function overlayThumbDragScroll(
  startScroll: number,
  deltaY: number,
  thumbTravel: number,
  scrollRange: number
): number {
  if (thumbTravel <= 0 || scrollRange <= 0) return Math.max(0, startScroll);
  const next = startScroll + (deltaY * scrollRange) / thumbTravel;
  return Math.max(0, Math.min(scrollRange, next));
}

function applyThumbScroll(scroller: HTMLElement, top: number) {
  const event = new CustomEvent('os-thumb-scroll', {
    detail: top,
    cancelable: true,
  });
  if (scroller.dispatchEvent(event)) scroller.scrollTop = top;
}

/** `right` for a fixed thumb sitting just inside the scroller's right edge. */
export function resolveOverlayScrollThumbRight(
  viewportWidth: number,
  scrollerRight: number,
  inset = 2
): number {
  if (viewportWidth <= 0) return inset;
  return Math.max(0, viewportWidth - scrollerRight + inset);
}

/**
 * A pager page can sit inside the desktop window and still be outside the
 * column. The thumb belongs to the visible page only.
 */
export function overlayScrollThumbInFrame(
  left: number,
  top: number,
  right: number,
  bottom: number,
  frameLeft: number,
  frameTop: number,
  frameRight: number,
  frameBottom: number
): boolean {
  const width = right - left;
  const height = bottom - top;
  const frameWidth = frameRight - frameLeft;
  const frameHeight = frameBottom - frameTop;
  if (width < 1 || height < 1 || frameWidth <= 0 || frameHeight <= 0) {
    return false;
  }
  const visibleWidth = Math.min(right, frameRight) - Math.max(left, frameLeft);
  const visibleHeight = Math.min(bottom, frameBottom) - Math.max(top, frameTop);
  return visibleWidth >= width * 0.6 && visibleHeight >= height * 0.6;
}

/** Off-screen pager pages must not pin a thumb to the viewport edge. */
export function overlayScrollThumbIsVisible(
  left: number,
  top: number,
  right: number,
  bottom: number,
  viewportWidth: number,
  viewportHeight: number
): boolean {
  return overlayScrollThumbInFrame(
    left,
    top,
    right,
    bottom,
    0,
    0,
    viewportWidth,
    viewportHeight
  );
}

function clipsOverflow(value: string): boolean {
  return (
    value === 'hidden' ||
    value === 'clip' ||
    value === 'auto' ||
    value === 'scroll'
  );
}

/** Visible window: the viewport, cut by every ancestor that actually clips. */
function scrollClipFrame(scroller: HTMLElement): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const viewport = scroller.ownerDocument.documentElement;
  let left = 0;
  let top = 0;
  let right = viewport.clientWidth;
  let bottom = viewport.clientHeight;
  let node = scroller.parentElement;
  while (node && node !== scroller.ownerDocument.body) {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    if (clipsOverflow(style.overflowX)) {
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
    if (clipsOverflow(style.overflowY)) {
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
    node = node.parentElement;
  }
  return { left, top, right, bottom };
}

export function resolveOverlayScrollThumb(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  offsetTop: number
): { top: number; height: number } | null {
  const overflow = scrollHeight - clientHeight;
  if (overflow <= 1 || clientHeight <= 0 || scrollHeight <= 0) {
    return null;
  }
  const height = Math.min(
    clientHeight,
    Math.max(28, (clientHeight / scrollHeight) * clientHeight)
  );
  const travel = Math.max(0, clientHeight - height);
  const top = offsetTop + (scrollTop / overflow) * travel;
  return { top, height };
}

/** Fine pointer only. Touch sheets keep a native overlay with no rail. */
export function overlayScrollThumbMedia(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

const boundScrollers = new WeakMap<HTMLElement, () => void>();
const scrollerThumbs = new WeakMap<HTMLElement, HTMLElement>();
/** Iterable so a removed scroller can drop its thumb even after the class is gone. */
const liveScrollers = new Set<HTMLElement>();

function releaseDisconnectedScrollers() {
  for (const scroller of liveScrollers) {
    if (!scroller.isConnected) boundScrollers.get(scroller)?.();
  }
}

/** A page thumb stays hidden while a drawer or slide covers that scroller. */
export function scrollThumbCoveredByOverlay(
  hasCoveringOverlay: boolean,
  scrollerInsideOverlay: boolean
): boolean {
  return hasCoveringOverlay && !scrollerInsideOverlay;
}

/** Outer shells hide their bar when an inner list is the one that scrolls. */
export function scrollThumbYieldsToInner(
  hasOverflowingInner: boolean
): boolean {
  return hasOverflowingInner;
}

function topCoveringOverlay(doc: Document): HTMLElement | null {
  const nodes = doc.querySelectorAll<HTMLElement>(
    '.glass-sheet-root.is-visible:not(.post-thread-sheet-parked), [data-os-slide-over="true"]:not(.is-closing)'
  );
  let top: HTMLElement | null = null;
  let topZ = Number.NEGATIVE_INFINITY;
  nodes.forEach((el) => {
    if (getComputedStyle(el).visibility === 'hidden') return;
    const z = Number.parseFloat(el.style.zIndex || getComputedStyle(el).zIndex);
    const zValue = Number.isFinite(z) ? z : 0;
    if (zValue >= topZ) {
      topZ = zValue;
      top = el;
    }
  });
  return top;
}

function hasOverflowingInnerScroller(scroller: HTMLElement): boolean {
  const nodes = scroller.querySelectorAll(OS_STABLE_SCROLL_SELECTOR);
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (!(node instanceof HTMLElement) || node === scroller) continue;
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY !== 'auto' && overflowY !== 'scroll') continue;
    if (node.scrollHeight - node.clientHeight <= 1) continue;
    const rect = node.getBoundingClientRect();
    const frame = scrollClipFrame(node);
    if (
      overlayScrollThumbInFrame(
        rect.left,
        rect.top,
        rect.right,
        rect.bottom,
        frame.left,
        frame.top,
        frame.right,
        frame.bottom
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Page bars stay off buried feeds and parked threads. */
function scrollerThumbSurface(
  scroller: HTMLElement
): 'buried' | 'overlay' | 'page' {
  if (
    scroller.closest('.post-thread-sheet-parked, [data-feed-session="covered"]')
  ) {
    return 'buried';
  }
  const host = scroller.closest(
    '.glass-sheet-root.is-visible, [data-os-slide-over="true"]'
  );
  if (
    host instanceof HTMLElement &&
    !host.classList.contains('is-closing') &&
    !host.classList.contains('post-thread-sheet-parked')
  ) {
    return 'overlay';
  }
  return 'page';
}

type OverlayScrollThumbPlacement =
  | { surface: ThumbSurface; shown: false }
  | {
      surface: ThumbSurface;
      shown: true;
      zIndex: number;
      top: number;
      right: number;
      height: number;
    };

type ThumbSurface = 'buried' | 'overlay' | 'page';

/** Reads only. `overlay` is the top covering surface, found once per frame. */
function measureOverlayScrollThumb(
  scroller: HTMLElement,
  overlay: HTMLElement | null
): OverlayScrollThumbPlacement {
  const surface = scrollerThumbSurface(scroller);
  const hidden = { surface, shown: false } as const;
  if (surface === 'buried') return hidden;
  if (
    scrollThumbCoveredByOverlay(
      overlay != null,
      overlay ? overlay.contains(scroller) : false
    )
  ) {
    return hidden;
  }
  const overflowY = getComputedStyle(scroller).overflowY;
  if (
    scroller.closest('.glass-sheet-panel--enter') ||
    (overflowY !== 'auto' && overflowY !== 'scroll')
  ) {
    return hidden;
  }
  const rect = scroller.getBoundingClientRect();
  const frame = scrollClipFrame(scroller);
  if (
    rect.width < 1 ||
    rect.height < 1 ||
    !overlayScrollThumbInFrame(
      rect.left,
      rect.top,
      rect.right,
      rect.bottom,
      frame.left,
      frame.top,
      frame.right,
      frame.bottom
    )
  ) {
    return hidden;
  }
  const local = resolveOverlayScrollThumb(
    scroller.scrollTop,
    scroller.scrollHeight,
    scroller.clientHeight,
    rect.top
  );
  if (!local) return hidden;
  if (scrollThumbYieldsToInner(hasOverflowingInnerScroller(scroller))) {
    return hidden;
  }
  const sheet = scroller.closest('.glass-sheet-root');
  const sheetZ = sheet
    ? Number.parseInt(getComputedStyle(sheet).zIndex, 10)
    : 0;
  const viewportWidth = scroller.ownerDocument.documentElement.clientWidth;
  return {
    surface,
    shown: true,
    zIndex: Number.isFinite(sheetZ) && sheetZ > 0 ? sheetZ + 1 : 4,
    top: local.top,
    right: resolveOverlayScrollThumbRight(
      viewportWidth,
      Math.min(rect.right, frame.right)
    ),
    height: local.height,
  };
}

/** Inline values for a placement. Equal output means no write. */
function overlayScrollThumbStyle(placement: OverlayScrollThumbPlacement): {
  overflow: boolean;
  zIndex: string;
  top: string;
  right: string;
  height: string;
} {
  if (!placement.shown) {
    return { overflow: false, zIndex: '', top: '', right: '', height: '0px' };
  }
  return {
    overflow: true,
    zIndex: String(placement.zIndex),
    top: `${placement.top}px`,
    right: `${placement.right}px`,
    height: `${placement.height}px`,
  };
}

/** Writes only, and only what changed since the last frame. */
function applyOverlayScrollThumb(
  thumb: HTMLElement,
  placement: OverlayScrollThumbPlacement
) {
  if (thumb.dataset.osThumbFor !== placement.surface) {
    thumb.dataset.osThumbFor = placement.surface;
  }
  const next = overlayScrollThumbStyle(placement);
  if (thumb.classList.contains('is-overflow') !== next.overflow) {
    thumb.classList.toggle('is-overflow', next.overflow);
  }
  const style = thumb.style;
  if (next.zIndex && style.zIndex !== next.zIndex) style.zIndex = next.zIndex;
  if (next.top && style.top !== next.top) style.top = next.top;
  if (next.right && style.right !== next.right) style.right = next.right;
  if (style.height !== next.height) style.height = next.height;
}

/*
 * One frame for every thumb: measure all, then write all. A write between
 * two measurements forces a style recalculation per scroller, every frame.
 */
const pendingScrollers = new Set<HTMLElement>();
/** A scrolled element or the document: its bound scrollers move together. */
const pendingRoots = new Set<Document | HTMLElement>();
let thumbFrame = 0;

function collectRootScrollers(root: Document | HTMLElement) {
  if (root instanceof HTMLElement && scrollerThumbs.has(root)) {
    pendingScrollers.add(root);
  }
  const found = root.querySelectorAll<HTMLElement>(OS_STABLE_SCROLL_SELECTOR);
  for (let index = 0; index < found.length; index += 1) {
    const node = found[index];
    if (scrollerThumbs.has(node)) pendingScrollers.add(node);
  }
}

function flushOverlayScrollThumbs() {
  thumbFrame = 0;
  for (const root of pendingRoots) collectRootScrollers(root);
  pendingRoots.clear();
  const scrollers = [...pendingScrollers];
  pendingScrollers.clear();
  const overlays = new Map<Document, HTMLElement | null>();
  const placements: Array<[HTMLElement, OverlayScrollThumbPlacement]> = [];
  releaseDisconnectedScrollers();
  for (const scroller of scrollers) {
    const thumb = scrollerThumbs.get(scroller);
    if (!thumb || !scroller.isConnected) continue;
    const doc = scroller.ownerDocument;
    if (!overlays.has(doc)) overlays.set(doc, topCoveringOverlay(doc));
    placements.push([
      thumb,
      measureOverlayScrollThumb(scroller, overlays.get(doc) ?? null),
    ]);
  }
  for (const [thumb, placement] of placements) {
    applyOverlayScrollThumb(thumb, placement);
  }
}

function requestThumbFrame() {
  if (thumbFrame === 0) {
    thumbFrame = window.requestAnimationFrame(flushOverlayScrollThumbs);
  }
}

function queueOverlayScrollThumb(scroller: HTMLElement) {
  if (!scrollerThumbs.has(scroller)) return;
  pendingScrollers.add(scroller);
  requestThumbFrame();
}

function queueOverlayScrollRoot(root: Document | HTMLElement) {
  pendingRoots.add(root);
  requestThumbFrame();
}

/** Paint one thumb for a text scroller. No-op when that scroller is already bound. */
export function bindOverlayScrollThumb(scroller: HTMLElement): () => void {
  const existing = boundScrollers.get(scroller);
  if (existing) return existing;

  const host = scroller.ownerDocument.body;
  const thumb = scroller.ownerDocument.createElement('div');
  thumb.className = 'os-stable-scroll-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  thumb.style.left = 'auto';
  thumb.style.transform = 'none';
  host.appendChild(thumb);
  scrollerThumbs.set(scroller, thumb);
  liveScrollers.add(scroller);
  const nestedHost = scroller.parentElement?.closest(
    '.glass-sheet-body, .os-app-screen-body, .os-app-chrome-scroller, .portfolio-page, .gate-scroll'
  );
  if (nestedHost && nestedHost !== scroller) {
    scroller.setAttribute('data-lenis-prevent-wheel', '');
  }

  let scrollingTimer = 0;

  const schedule = () => queueOverlayScrollThumb(scroller);
  const onScroll = () => {
    if (!thumb.classList.contains('is-active')) {
      thumb.classList.add('is-active');
    }
    window.clearTimeout(scrollingTimer);
    scrollingTimer = window.setTimeout(() => {
      thumb.classList.remove('is-active');
    }, 700);
    schedule();
  };
  const onEnter = () => {
    thumb.classList.add('is-hot');
    schedule();
  };
  const onLeave = () => thumb.classList.remove('is-hot');

  const ro = new ResizeObserver(schedule);
  const observe = () => {
    ro.observe(scroller);
    const children = scroller.children;
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (child instanceof HTMLElement) ro.observe(child);
    }
  };
  observe();
  const mo = new MutationObserver(() => {
    observe();
    schedule();
  });
  mo.observe(scroller, { childList: true });
  const panel = scroller.closest('.glass-sheet-panel');
  const panelObserver = panel ? new MutationObserver(schedule) : null;
  if (panel) {
    panelObserver?.observe(panel, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('pointerenter', onEnter);
  scroller.addEventListener('pointerleave', onLeave);

  let drag: {
    pointerId: number;
    startY: number;
    startScroll: number;
    travel: number;
    range: number;
  } | null = null;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const range = scroller.scrollHeight - scroller.clientHeight;
    const travel = scroller.clientHeight - thumb.offsetHeight;
    if (range <= 0 || travel <= 0) return;
    drag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScroll: scroller.scrollTop,
      travel,
      range,
    };
    thumb.classList.add('is-dragging');
    thumb.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    applyThumbScroll(
      scroller,
      overlayThumbDragScroll(
        drag.startScroll,
        event.clientY - drag.startY,
        drag.travel,
        drag.range
      )
    );
  };
  const endDrag = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    thumb.classList.remove('is-dragging');
    if (thumb.hasPointerCapture(event.pointerId)) {
      thumb.releasePointerCapture(event.pointerId);
    }
  };
  thumb.addEventListener('pointerdown', onPointerDown);
  thumb.addEventListener('pointermove', onPointerMove);
  thumb.addEventListener('pointerup', endDrag);
  thumb.addEventListener('pointercancel', endDrag);
  schedule();

  const stop = () => {
    if (boundScrollers.get(scroller) !== stop) return;
    boundScrollers.delete(scroller);
    scrollerThumbs.delete(scroller);
    liveScrollers.delete(scroller);
    pendingScrollers.delete(scroller);
    window.clearTimeout(scrollingTimer);
    ro.disconnect();
    mo.disconnect();
    panelObserver?.disconnect();
    scroller.removeEventListener('scroll', onScroll);
    scroller.removeEventListener('pointerenter', onEnter);
    scroller.removeEventListener('pointerleave', onLeave);
    thumb.removeEventListener('pointerdown', onPointerDown);
    thumb.removeEventListener('pointermove', onPointerMove);
    thumb.removeEventListener('pointerup', endDrag);
    thumb.removeEventListener('pointercancel', endDrag);
    thumb.remove();
  };
  boundScrollers.set(scroller, stop);
  return stop;
}

function isStableScroller(node: HTMLElement): boolean {
  return node.matches(OS_STABLE_SCROLL_SELECTOR);
}

/** Watch the document and keep a thumb on every stable text scroller. */
export function startOsStableScroll(doc: Document = document): () => void {
  if (!overlayScrollThumbMedia()) return () => {};

  const scheduleAll = () => queueOverlayScrollRoot(doc);
  const onScroll = (event: Event) => {
    const target = event.target;
    queueOverlayScrollRoot(target instanceof HTMLElement ? target : doc);
  };

  const bind = (scroller: HTMLElement) => {
    scroller.classList.add('os-stable-scroll');
    bindOverlayScrollThumb(scroller);
  };

  const scan = (root: ParentNode) => {
    if (root instanceof HTMLElement && isStableScroller(root)) bind(root);
    const found = root.querySelectorAll?.(OS_STABLE_SCROLL_SELECTOR);
    if (!found) return;
    for (let index = 0; index < found.length; index += 1) {
      const node = found[index];
      if (node instanceof HTMLElement) bind(node);
    }
  };

  const release = (root: ParentNode) => {
    if (root instanceof HTMLElement) boundScrollers.get(root)?.();
    const found = root.querySelectorAll?.('.os-stable-scroll');
    if (found) {
      for (let index = 0; index < found.length; index += 1) {
        const node = found[index];
        if (node instanceof HTMLElement) boundScrollers.get(node)?.();
      }
    }
    // React can reset className before the parent leaves, so the class
    // query misses. The live set still knows the disconnected scroller.
    releaseDisconnectedScrollers();
  };

  scan(doc);
  const mo = new MutationObserver((records) => {
    let refresh = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target;
        if (
          target instanceof HTMLElement &&
          (target.classList.contains('glass-sheet-root') ||
            target.hasAttribute('data-os-slide-over'))
        ) {
          refresh = true;
        }
        continue;
      }
      refresh = true;
      record.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement) scan(node);
      });
      record.removedNodes.forEach((node) => {
        if (node instanceof HTMLElement) release(node);
      });
    }
    if (refresh) {
      releaseDisconnectedScrollers();
      scheduleAll();
    }
  });
  mo.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  doc.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', scheduleAll);

  return () => {
    mo.disconnect();
    doc.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', scheduleAll);
    pendingRoots.delete(doc);
    for (const scroller of [...liveScrollers]) {
      boundScrollers.get(scroller)?.();
    }
  };
}
