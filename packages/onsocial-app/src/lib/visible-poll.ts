/** Background refresh runs while the tab is visible. */
export function shouldRefreshWhileVisible(hidden: boolean): boolean {
  return !hidden;
}
