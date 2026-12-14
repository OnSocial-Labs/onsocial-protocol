import type { AppView } from '@/features/scarces/apps-data';
import { accountIdsEqual } from '@/lib/account-match';
import {
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';
import {
  readLauncherMineSession,
  writeLauncherMineSession,
} from '@/lib/launcher-mine-session';

/** Mine rail + Latest hub set share this cap. */
export const HUB_LAUNCHER_MINE_LIMIT = 24;
/** Drop peeks fetched for Hubs Home Latest. */
export const HUB_LAUNCHER_PEEK_FETCH_LIMIT = 24;

type OptimisticHubMineHint = {
  accountId: string;
  hub: AppView;
  labeledAt: number;
};

const OPTIMISTIC_HUB_MINE_MAX = 40;
const optimisticHubMine: OptimisticHubMineHint[] = [];

function appKey(appId: string): string {
  return appId.trim().toLowerCase();
}

function readOptimisticFor(accountId: string): AppView[] {
  return optimisticHubMine
    .filter((row) => accountIdsEqual(row.accountId, accountId))
    .map((row) => row.hub);
}

function writeOptimisticFor(accountId: string, hubs: AppView[]): void {
  const kept = optimisticHubMine.filter(
    (row) => !accountIdsEqual(row.accountId, accountId)
  );
  const labeledAt = Date.now();
  for (const hub of hubs.slice(0, OPTIMISTIC_HUB_MINE_MAX)) {
    const appId = hub.appId.trim();
    if (!appId) continue;
    kept.push({ accountId, hub: { ...hub, appId }, labeledAt });
  }
  optimisticHubMine.length = 0;
  optimisticHubMine.push(...kept.slice(0, OPTIMISTIC_HUB_MINE_MAX));
}

function unionHubMine(
  primary: readonly AppView[],
  hints: readonly AppView[]
): AppView[] {
  const byId = new Map<string, AppView>();
  for (const row of hints) {
    const key = appKey(row.appId);
    if (!key) continue;
    byId.set(key, row);
  }
  for (const row of primary) {
    const key = appKey(row.appId);
    if (!key) continue;
    byId.set(key, row);
  }
  return [...byId.values()];
}

/** Session + outstanding create hints (does not clear hints). */
export function readMergedLauncherHubMine(
  accountId: string | null
): AppView[] | null {
  const id = accountId?.trim();
  if (!id) return null;
  const restored = readLauncherMineSession<AppView>('hubs', id);
  const hints = readOptimisticFor(id);
  if (restored == null && hints.length === 0) return null;
  return unionHubMine(restored ?? [], hints);
}

/**
 * Merge API publishable hubs with create hints.
 * Clears a hint only when the indexer returns that hub.
 */
export function mergeLauncherHubMine(
  apiRows: readonly AppView[],
  accountId: string | null
): AppView[] {
  const id = accountId?.trim();
  if (!id) return [...apiRows];

  const apiKeys = new Set(
    apiRows.map((row) => appKey(row.appId)).filter(Boolean)
  );
  const remainingHints = readOptimisticFor(id).filter(
    (hint) => !apiKeys.has(appKey(hint.appId))
  );
  writeOptimisticFor(id, remainingHints);

  const merged = unionHubMine(apiRows, remainingHints);
  writeLauncherMineSession({
    kind: 'hubs',
    accountId: id,
    items: merged,
  });
  return merged;
}

/** Prepend / refresh a hub on the Hubs Home mine rail. */
export function upsertLauncherHubMine(input: {
  accountId: string | null;
  hub: AppView;
}): void {
  const accountId = input.accountId?.trim();
  const appId = input.hub.appId.trim();
  if (!accountId || !appId) return;

  const hub: AppView = { ...input.hub, appId };
  const hints = [
    hub,
    ...readOptimisticFor(accountId).filter(
      (row) => appKey(row.appId) !== appKey(appId)
    ),
  ];
  writeOptimisticFor(accountId, hints);

  const restored =
    readLauncherMineSession<AppView>('hubs', accountId) ?? [];
  const next = unionHubMine(
    restored.filter((row) => appKey(row.appId) !== appKey(appId)),
    [hub]
  );
  writeLauncherMineSession({
    kind: 'hubs',
    accountId,
    items: next,
  });
}

/** Drop a hub from Hubs Home after leave/transfer (mine + latest peeks). */
export function removeLauncherHubMine(input: {
  accountId: string | null;
  appId: string;
}): void {
  const accountId = input.accountId?.trim();
  const appId = input.appId.trim();
  if (!accountId || !appId) return;
  const key = appKey(appId);

  writeOptimisticFor(
    accountId,
    readOptimisticFor(accountId).filter((row) => appKey(row.appId) !== key)
  );

  const restored = readLauncherMineSession<AppView>('hubs', accountId);
  if (restored != null) {
    writeLauncherMineSession({
      kind: 'hubs',
      accountId,
      items: restored.filter((row) => appKey(row.appId) !== key),
    });
  }

  const peeks = readLauncherLatestSession<{ appId?: string }>(
    'hubs',
    accountId
  );
  if (peeks != null) {
    writeLauncherLatestSession({
      kind: 'hubs',
      accountId,
      items: peeks.filter((row) => appKey(row.appId ?? '') !== key),
    });
  }
}

export function clearOptimisticLauncherHubMineForTests(): void {
  optimisticHubMine.length = 0;
}

export function readOptimisticLauncherHubMineForTests(
  accountId: string
): AppView[] {
  return readOptimisticFor(accountId);
}
