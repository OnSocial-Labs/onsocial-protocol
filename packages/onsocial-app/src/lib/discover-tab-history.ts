/**
 * Discover tab changes push a native history entry. Next's router does not
 * adopt that query, so dock Back must step the native history while a tab
 * step is still under the current Discover URL.
 */
let tabSteps = 0;

export function noteDiscoverTabPush(): void {
  tabSteps += 1;
}

export function noteDiscoverTabPop(): void {
  tabSteps = Math.max(0, tabSteps - 1);
}

export function discoverTabHistoryCanPop(): boolean {
  return tabSteps > 0;
}

export function resetDiscoverTabHistory(): void {
  tabSteps = 0;
}
