import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';

/** In-tab memory only — hard refresh starts cold. */
export const LAUNCHER_LATEST_SESSION_TTL_MS = 30 * 60 * 1000;

export type LauncherLatestKind = 'guilds' | 'hubs' | 'daos';

type LauncherLatestSlot = {
  accountId: string;
  items: unknown[];
  savedAt: number;
};

const latestCache = createAppCache<LauncherLatestSlot>({
  name: 'launcher-latest-session',
  max: 6,
  ttlMs: LAUNCHER_LATEST_SESSION_TTL_MS,
  idleMs: LAUNCHER_LATEST_SESSION_TTL_MS,
  viewer: true,
});

export function clearLauncherLatestSession(kind?: LauncherLatestKind): void {
  if (kind) {
    latestCache.delete(kind);
    return;
  }
  latestCache.clear();
}

export function writeLauncherLatestSession<T>(input: {
  kind: LauncherLatestKind;
  accountId: string | null;
  items: readonly T[] | null;
  now?: number;
}): void {
  const accountId = input.accountId?.trim();
  if (!accountId || input.items == null) return;
  latestCache.set(input.kind, {
    accountId,
    items: [...input.items],
    savedAt: input.now ?? Date.now(),
  });
}

export function peekLauncherLatestSession<T>(
  kind: LauncherLatestKind,
  now: number = Date.now()
): { accountId: string; items: T[] } | null {
  const slot = latestCache.peek(kind);
  if (!slot) return null;
  if (now - slot.savedAt > LAUNCHER_LATEST_SESSION_TTL_MS) {
    latestCache.delete(kind);
    return null;
  }
  return {
    accountId: slot.accountId,
    items: [...slot.items] as T[],
  };
}

export function readLauncherLatestSession<T>(
  kind: LauncherLatestKind,
  accountId: string | null,
  now: number = Date.now()
): T[] | null {
  if (!accountId?.trim()) return null;
  const peeked = peekLauncherLatestSession<T>(kind, now);
  if (!peeked || !accountIdsEqual(peeked.accountId, accountId)) return null;
  return peeked.items;
}
