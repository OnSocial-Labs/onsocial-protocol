function paintZ(el: HTMLElement): number {
  const z = Number.parseFloat(el.style.zIndex || getComputedStyle(el).zIndex);
  return Number.isFinite(z) ? z : 0;
}

/** The menu or drawer on top of every other sheet, if one is open. */
export function topOpenDrawer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let top: HTMLElement | null = null;
  let topZ = Number.NEGATIVE_INFINITY;
  const sheets = document.querySelectorAll<HTMLElement>(
    '.glass-sheet-root:not([data-sheet-leaving]):not(.post-thread-sheet-parked)'
  );
  for (const sheet of sheets) {
    // A sheet that already started closing is inert. Escape would miss it
    // and dismiss the page sheet underneath.
    if (sheet.inert || sheet.getAttribute('aria-hidden') === 'true') continue;
    const z = paintZ(sheet);
    if (z >= topZ) {
      top = sheet;
      topZ = z;
    }
  }
  if (!top || top.dataset.sizing !== 'hug' || top.dataset.surface === 'page') {
    return null;
  }
  const faces = document.querySelectorAll<HTMLElement>(
    '[data-os-slide-over="true"]:not(.is-closing):not(.is-yielded)'
  );
  for (const face of faces) {
    const style = getComputedStyle(face);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    if (paintZ(face) > topZ) return null;
  }
  return top;
}

/** Close the top drawer the way Escape does. False when none closed. */
export function closeTopDrawer(): boolean {
  if (!topOpenDrawer()) return false;
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
