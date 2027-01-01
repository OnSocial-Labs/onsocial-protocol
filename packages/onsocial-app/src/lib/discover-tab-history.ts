/**
 * Discover tab changes push a native history entry. Next's router does not
 * adopt that query, so dock Back must step native history while a tab entry
 * sits above the current Discover open.
 *
 * Depth is stamped onto `window.history.state` so reloads, browser
 * forward/back, and Launcher jumps never drift out of sync with the actual
 * history entry. Falls back to an in-memory counter outside browser runtimes.
 */
const DISCOVER_TAB_DEPTH_KEY = '__osDiscoverTabDepth';

let memoryTabSteps = 0;

function readHistoryTabDepth(): number | null {
  if (typeof window === 'undefined') return null;
  const state = window.history.state;
  if (state && typeof state === 'object') {
    const raw = (state as Record<string, unknown>)[DISCOVER_TAB_DEPTH_KEY];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return raw;
    }
  }
  return 0;
}

function writeHistoryTabDepth(depth: number): void {
  if (typeof window === 'undefined') return;
  try {
    const state = window.history.state;
    const base =
      state && typeof state === 'object'
        ? (state as Record<string, unknown>)
        : {};
    window.history.replaceState(
      { ...base, [DISCOVER_TAB_DEPTH_KEY]: Math.max(0, depth) },
      '',
      window.location.href
    );
  } catch {
    /* opaque origin / restricted history */
  }
}

export function noteDiscoverTabPush(): void {
  const current = readHistoryTabDepth();
  if (current !== null) {
    const next = current + 1;
    memoryTabSteps = next;
    writeHistoryTabDepth(next);
    return;
  }
  memoryTabSteps += 1;
}

export function noteDiscoverTabPop(): void {
  const current = readHistoryTabDepth();
  if (current !== null) {
    memoryTabSteps = current;
    return;
  }
  memoryTabSteps = Math.max(0, memoryTabSteps - 1);
}

export function discoverTabHistoryCanPop(): boolean {
  const current = readHistoryTabDepth();
  if (current !== null) return current > 0;
  return memoryTabSteps > 0;
}

export function resetDiscoverTabHistory(): void {
  memoryTabSteps = 0;
  if (typeof window !== 'undefined') {
    const current = readHistoryTabDepth();
    if (current !== null && current > 0) {
      writeHistoryTabDepth(0);
    }
  }
}
