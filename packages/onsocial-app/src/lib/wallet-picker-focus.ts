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

function focusIsInWalletPicker(
  doc: Document,
  active: Element | null
): boolean {
  if (!active) return false;
  for (const node of doc.querySelectorAll('.hot-connector-popup')) {
    const root = asFocusable(node);
    if (root && focusIsInsidePicker(root, active)) return true;
  }
  return false;
}

const CLOSE_ATTR = 'data-onsocial-wallet-close';

function pickerScope(root: HTMLElement): ParentNode {
  return root.shadowRoot ?? root;
}

function nameButton(button: Element | null, label: string): void {
  if (!button || button.getAttribute('aria-label') === label) return;
  button.setAttribute('aria-label', label);
}

function closePicker(doc: Document): void {
  doc.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  );
}

/**
 * The wallet library paints icon buttons with no name, and no close control.
 * Name those buttons and add Close so the picker can be dismissed without a
 * pointer on the backdrop.
 */
export function labelOpenWalletPicker(
  doc: Document | undefined = typeof document === 'undefined'
    ? undefined
    : document
): boolean {
  if (!doc) return false;
  const root = pickerRoot(doc);
  if (!root) return false;
  const scope = pickerScope(root);
  const header = scope.querySelector('.modal-header');
  const title = header?.querySelector('p')?.textContent?.trim() || 'Select wallet';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  nameButton(scope.querySelector('.settings-button'), 'Wallet settings');
  nameButton(scope.querySelector('.back-button'), 'Back');
  const existingClose = scope.querySelector(`[${CLOSE_ATTR}]`);
  // Settings puts Back on the left. Close would sit on top of it.
  if (scope.querySelector('.back-button')) {
    existingClose?.remove();
    return true;
  }
  if (header && !existingClose) {
    const close = doc.createElement('button');
    close.type = 'button';
    close.setAttribute(CLOSE_ATTR, '');
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    close.style.cssText =
      'position:absolute;left:16px;top:16px;width:var(--os-nav-band,2.35rem);height:var(--os-nav-band,2.35rem);border:0;border-radius:12px;background:none;color:rgba(255,255,255,0.5);font-size:22px;line-height:var(--os-nav-band,2.35rem);cursor:pointer;';
    close.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      closePicker(doc);
    });
    header.append(close);
  }
  return true;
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
 * The picker mounts after Connect. Keep naming its controls while it is
 * open, and move focus in once. Caller stops the watch when the picker settles.
 */
export function watchOpenWalletPickerFocus(
  doc: Document | undefined = typeof document === 'undefined'
    ? undefined
    : document,
  openerNode?: HTMLElement | null
): () => void {
  if (!doc?.body || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }
  let stopped = false;
  let focused = false;
  let pickerWasOpen = false;
  const active =
    typeof HTMLElement !== 'undefined' &&
    doc.activeElement instanceof HTMLElement
      ? doc.activeElement
      : null;
  // Connect disables its button before the picker mounts, which drops focus
  // to the body. The caller passes the control that was focused before that.
  const opener =
    openerNode && openerNode !== doc.body
      ? openerNode
      : active && active !== doc.body
        ? active
        : null;
  const restoreOpenerFocus = (attempt = 0) => {
    const active = doc.activeElement;
    // Hide leaves focus on a control inside the picker. Restore then,
    // because removal drops that node and the watch may already have
    // stopped once the sheet style is display:none.
    if (
      !opener ||
      opener === doc.body ||
      !opener.isConnected ||
      pickerRoot(doc) ||
      (active != null &&
        active !== doc.body &&
        active.isConnected &&
        !focusIsInWalletPicker(doc, active))
    ) {
      return;
    }
    // A disabled opener cannot take focus. Connect re-enables after dismiss.
    if (opener.matches(':disabled')) {
      if (attempt < 8) {
        doc.defaultView?.setTimeout(() => restoreOpenerFocus(attempt + 1), 40);
      }
      return;
    }
    opener.focus();
  };
  let stopRequested = false;
  const release = () => {
    if (stopped || pickerRoot(doc)) return;
    stopped = true;
    observer.disconnect();
    for (const id of timers) {
      if (id != null) doc.defaultView?.clearTimeout(id);
    }
    restoreOpenerFocus();
  };
  const tryFocus = () => {
    if (stopped) return;
    // Close dismisses the picker while connect() is still waiting, so
    // restore the opener as soon as the sheet leaves.
    if (labelOpenWalletPicker(doc)) {
      pickerWasOpen = true;
      if (!focused && focusOpenWalletPicker(doc)) focused = true;
      return;
    }
    if (pickerWasOpen) restoreOpenerFocus();
    if (stopRequested) release();
  };
  const observer = new MutationObserver(tryFocus);
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  });
  const timers = [0, 40, 120, 320].map((ms) =>
    doc.defaultView?.setTimeout(tryFocus, ms)
  );
  tryFocus();
  return () => {
    // Connect settles on Close while the picker is still painted, then the
    // sheet hides. Keep watching until it leaves, then return focus.
    stopRequested = true;
    for (const id of timers) {
      if (id != null) doc.defaultView?.clearTimeout(id);
    }
    release();
  };
}
