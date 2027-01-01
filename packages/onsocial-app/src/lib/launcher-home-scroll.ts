import { createAppCache } from '@/lib/app-cache';
import type { LauncherMineKind } from '@/lib/launcher-mine-session';

/** In-tab scroll lines for launcher Homes — hard refresh starts at top. */
const scrollCache = createAppCache<number>({
  name: 'launcher-home-scroll',
  max: 8,
  idleMs: null,
});

export function readLauncherHomeScroll(kind: LauncherMineKind): number {
  const value = scrollCache.peek(kind);
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

export function writeLauncherHomeScroll(
  kind: LauncherMineKind,
  scrollTop: number
): void {
  if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
  scrollCache.set(kind, scrollTop, { notify: false });
}

export function clearLauncherHomeScrollForTests(
  kind?: LauncherMineKind
): void {
  if (kind) {
    scrollCache.delete(kind);
    return;
  }
  scrollCache.clear();
}
