import { historyOwner } from './history-owner';

type Listener = () => void;

export type BrowserHistoryAction = 'initial' | 'push' | 'replace' | 'pop';

const listeners = new Set<Listener>();
let patched = false;
let lastHref = '';
let lastAction: BrowserHistoryAction = 'initial';
let lastActionHref = '';
let emitQueued = false;

function currentBrowserHref(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function canonicalBrowserHref(href: string): string {
  const hash = href.indexOf('#');
  const noHash = hash === -1 ? href : href.slice(0, hash);
  const q = noHash.indexOf('?');
  if (q === -1) return noHash;
  const path = noHash.slice(0, q);
  const qs = new URLSearchParams(noHash.slice(q + 1)).toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * Notify after the current stack. Next App Router can call replaceState from
 * useInsertionEffect; sync useSyncExternalStore updates there are illegal.
 */
function flushListeners(): void {
  emitQueued = false;
  for (const listener of listeners) listener();
}

function emit(action: Exclude<BrowserHistoryAction, 'initial'>): void {
  if (typeof window === 'undefined') return;
  const next = currentBrowserHref();
  if (next === lastHref) return;
  lastHref = next;
  lastAction = action;
  lastActionHref = next;
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(flushListeners);
}

/** Install the shared History push/replace/pop tracker once per tab. */
export function ensureBrowserHistoryPatch(): void {
  if (patched || typeof window === 'undefined') return;
  patched = true;
  lastHref = currentBrowserHref();
  const { pushState, replaceState } = window.history;
  window.history.pushState = function patchedPushState(
    ...args: Parameters<History['pushState']>
  ) {
    const result = pushState.apply(this, args);
    emit('push');
    return result;
  };
  window.history.replaceState = function patchedReplaceState(
    ...args: Parameters<History['replaceState']>
  ) {
    const result = replaceState.apply(this, args);
    emit('replace');
    return result;
  };
  historyOwner.listenPop(() => emit('pop'));
}

/**
 * Last URL-changing history operation that landed on `href`, or `'initial'`
 * when `href` was not produced by a tracked push/replace/pop in this tab.
 */
export function getBrowserHistoryAction(href: string): BrowserHistoryAction {
  ensureBrowserHistoryPatch();
  if (!lastActionHref) return 'initial';
  if (href === lastActionHref) return lastAction;
  if (canonicalBrowserHref(href) === canonicalBrowserHref(lastActionHref)) {
    return lastAction;
  }
  return 'initial';
}

/** Subscribe to `window.location` path+search (App Router push/replace/pop). */
export function subscribeBrowserPath(listener: Listener): () => void {
  ensureBrowserHistoryPatch();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBrowserPath(): string {
  if (typeof window === 'undefined') return '';
  return window.location.pathname;
}

export function getBrowserPathServerSnapshot(): string {
  return '';
}
