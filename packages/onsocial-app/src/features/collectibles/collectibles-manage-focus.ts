/** Manage button that opened sell, transfer, or history after the menu unmounted. */
let manageFocus: HTMLElement | null = null;

export function rememberCollectiblesManageFocus(
  target: HTMLElement | null
): void {
  manageFocus = target;
}

/** Sell and transfer traps can arm after the replace window and capture BODY. */
export function restoreCollectiblesManageFocus(): void {
  const target = manageFocus;
  if (!target?.isConnected || typeof target.focus !== 'function') return;
  queueMicrotask(() => {
    if (target.isConnected) target.focus();
  });
}
