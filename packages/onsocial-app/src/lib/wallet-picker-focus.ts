const FOCUSABLE =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function asFocusable(node: Element | null): HTMLElement | null {
  if (!node || typeof (node as HTMLElement).focus !== 'function') return null;
  return node as HTMLElement;
}

function pickerRoot(doc: Document): HTMLElement | null {
  return asFocusable(
    doc.querySelector(".hot-connector-popup:not([style*='display: none'])")
  );
}

function firstFocusable(root: HTMLElement): HTMLElement | null {
  const scopes: ParentNode[] = [root];
  if (root.shadowRoot) scopes.unshift(root.shadowRoot);
  for (const scope of scopes) {
    const hit = asFocusable(scope.querySelector(FOCUSABLE));
    if (hit) return hit;
  }
  return null;
}

function focusIsInsidePicker(
  root: HTMLElement,
  active: Element | null
): boolean {
  if (!active) return false;
  if (active === root || root.contains(active)) return true;
  return Boolean(root.shadowRoot?.contains(active));
}

/** Move keyboard focus into the open wallet picker. */
export function focusOpenWalletPicker(
  doc: Document | undefined = typeof document === 'undefined'
    ? undefined
    : document
): boolean {
  if (!doc) return false;
  const root = pickerRoot(doc);
  if (!root) return false;
  const target = firstFocusable(root) ?? root;
  if (!root.hasAttribute('tabindex') && target === root) {
    root.tabIndex = -1;
  }
  target.focus();
  return focusIsInsidePicker(root, doc.activeElement);
}

/**
 * The picker mounts after Connect. Watch until focus lands inside it,
 * then stop. Caller stops the watch when the picker settles.
 */
export function watchOpenWalletPickerFocus(
  doc: Document | undefined = typeof document === 'undefined'
    ? undefined
    : document
): () => void {
  if (!doc?.body || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }
  let stopped = false;
  const tryFocus = () => {
    if (stopped) return;
    if (focusOpenWalletPicker(doc)) stopped = true;
  };
  const observer = new MutationObserver(tryFocus);
  observer.observe(doc.body, { childList: true, subtree: true });
  const timers = [0, 40, 120, 320].map((ms) =>
    doc.defaultView?.setTimeout(tryFocus, ms)
  );
  tryFocus();
  return () => {
    stopped = true;
    observer.disconnect();
    for (const id of timers) {
      if (id != null) doc.defaultView?.clearTimeout(id);
    }
  };
}
