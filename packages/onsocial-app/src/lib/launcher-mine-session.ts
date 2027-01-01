import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';

/** In-tab memory only — hard refresh starts cold. */
export const LAUNCHER_MINE_SESSION_TTL_MS = 30 * 60 * 1000;

export type LauncherMineKind = 'guilds' | 'hubs' | 'daos';

type LauncherMineSlot = {
  accountId: string;
  items: unknown[];
  savedAt: number;
};

const mineCache = createAppCache<LauncherMineSlot>({
  name: 'launcher-mine-session',
  max: 6,
  ttlMs: LAUNCHER_MINE_SESSION_TTL_MS,
  idleMs: LAUNCHER_MINE_SESSION_TTL_MS,
  viewer: true,
});

export function clearLauncherMineSession(kind?: LauncherMineKind): void {
  if (kind) {
    mineCache.delete(kind);
    return;
  }
  mineCache.clear();
}

export function writeLauncherMineSession<T>(input: {
  kind: LauncherMineKind;
  accountId: string | null;
  items: readonly T[] | null;
  now?: number;
}): void {
  const accountId = input.accountId?.trim();
  if (!accountId || input.items == null) return;
  mineCache.set(input.kind, {
    accountId,
    items: [...input.items],
    savedAt: input.now ?? Date.now(),
  });
}

export function peekLauncherMineSession<T>(
  kind: LauncherMineKind,
  now: number = Date.now()
): { accountId: string; items: T[] } | null {
  const slot = mineCache.peek(kind);
  if (!slot) return null;
  if (now - slot.savedAt > LAUNCHER_MINE_SESSION_TTL_MS) {
    mineCache.delete(kind);
    return null;
  }
  return {
    accountId: slot.accountId,
    items: [...slot.items] as T[],
  };
}

export function readLauncherMineSession<T>(
  kind: LauncherMineKind,
  accountId: string | null,
  now: number = Date.now()
): T[] | null {
  if (!accountId?.trim()) return null;
  const peeked = peekLauncherMineSession<T>(kind, now);
  if (!peeked || !accountIdsEqual(peeked.accountId, accountId)) return null;
  return peeked.items;
}

/**
 * Latest peeks under Guilds / Hubs / DAOs Home.
 * Skip when mine is painted empty. Cold mine (no session): mount Latest only after
 * fetch proves memberships. Warm non-empty paint: reserve Latest while refreshing.
 */
export function launcherHomeShowLatestSection(input: {
  accountId: string | null;
  mineReady: boolean;
  hasMineItems: boolean;
  /** `readMergedLauncher*Mine` / `seedMyDaos` — null cold, [] painted empty. */
  paintedMine: readonly unknown[] | null;
}): boolean {
  if (!input.accountId) return false;
  const knownEmpty =
    input.paintedMine !== null && input.paintedMine.length === 0;
  if (knownEmpty) return false;
  if (input.paintedMine === null) {
    return input.mineReady && input.hasMineItems;
  }
  return !input.mineReady || input.hasMineItems;
}
