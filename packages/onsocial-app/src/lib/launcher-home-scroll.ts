import type { LauncherMineKind } from '@/lib/launcher-mine-session';

/** In-tab scroll lines for launcher Homes — hard refresh starts at top. */
const tops: Record<LauncherMineKind, number> = {
  guilds: 0,
  hubs: 0,
  daos: 0,
};

export function readLauncherHomeScroll(kind: LauncherMineKind): number {
  const value = tops[kind];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

export function writeLauncherHomeScroll(
  kind: LauncherMineKind,
  scrollTop: number
): void {
  if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
  tops[kind] = scrollTop;
}

export function clearLauncherHomeScrollForTests(
  kind?: LauncherMineKind
): void {
  if (kind) {
    tops[kind] = 0;
    return;
  }
  tops.guilds = 0;
  tops.hubs = 0;
  tops.daos = 0;
}
