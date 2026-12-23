'use client';

import type { PointerEvent } from 'react';

/**
 * Hug-sheet open focus — GlassSheet prefers `[autofocus]` then the first focusable.
 *
 * Use on the **single primary text/number input** when the drawer exists to type
 * one value. Also works on a field that mounts or enables after open, until the
 * person taps or moves focus. Rule: `app-ux-contract.mdc` → Drawer open focus.
 *
 * React `autoFocus` calls `focus()` and can pan the page; this sets HTML autofocus
 * so the trap can `focus({ preventScroll: true })`.
 */
export function markSheetInitialField(node: HTMLElement | null): void {
  node?.setAttribute('autofocus', '');
}

/**
 * A hug drawer is already on the visible screen. Focusing its field with
 * the browser's default scroll pans the page, and undoing that scroll after
 * paint bounces the drawer. preventScroll stops the first jump. A later
 * caret or paste pan is not written back as a top offset.
 */
export function focusFieldStill(event: PointerEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (document.activeElement === input) return;
  if (event.pointerType === 'mouse') event.preventDefault();
  input.focus({ preventScroll: true });
}
