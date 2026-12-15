import type { GuildSummaryCardModel } from '@/features/guilds/guild-summary-card';
import { accountIdsEqual } from '@/lib/account-match';
import {
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';
import {
  readLauncherMineSession,
  writeLauncherMineSession,
} from '@/lib/launcher-mine-session';

/** Mine rail + Latest group set share this cap (membershipsBy and feedFromGroups). */
export const GUILD_LAUNCHER_MINE_LIMIT = 50;
/** Post peeks fetched for Guilds Home Latest. */
export const GUILD_LAUNCHER_PEEK_FETCH_LIMIT = 24;

/** Tab-only hints until membershipsBy catches create/join. */
type OptimisticGuildMineHint = {
  accountId: string;
  card: GuildSummaryCardModel;
  labeledAt: number;
};

const OPTIMISTIC_GUILD_MINE_MAX = 40;
const optimisticGuildMine: OptimisticGuildMineHint[] = [];

function groupKey(groupId: string): string {
  return groupId.trim().toLowerCase();
}

function readOptimisticFor(accountId: string): GuildSummaryCardModel[] {
  return optimisticGuildMine
    .filter((row) => accountIdsEqual(row.accountId, accountId))
    .map((row) => row.card);
}

function writeOptimisticFor(
  accountId: string,
  cards: GuildSummaryCardModel[]
): void {
  const kept = optimisticGuildMine.filter(
    (row) => !accountIdsEqual(row.accountId, accountId)
  );
  const labeledAt = Date.now();
  for (const card of cards.slice(0, OPTIMISTIC_GUILD_MINE_MAX)) {
    const groupId = card.groupId.trim();
    if (!groupId) continue;
    kept.push({ accountId, card: { ...card, groupId }, labeledAt });
  }
  optimisticGuildMine.length = 0;
  optimisticGuildMine.push(...kept.slice(0, OPTIMISTIC_GUILD_MINE_MAX));
}

function unionGuildMine(
  primary: readonly GuildSummaryCardModel[],
  hints: readonly GuildSummaryCardModel[]
): GuildSummaryCardModel[] {
  const byId = new Map<string, GuildSummaryCardModel>();
  // Hints first so create/join land at the front of the rail.
  for (const row of hints) {
    const key = groupKey(row.groupId);
    if (!key) continue;
    byId.set(key, row);
  }
  for (const row of primary) {
    const key = groupKey(row.groupId);
    if (!key) continue;
    byId.set(key, row);
  }
  return [...byId.values()];
}

/** Session + outstanding create/join hints (does not clear hints). */
export function readMergedLauncherGuildMine(
  accountId: string | null
): GuildSummaryCardModel[] | null {
  const id = accountId?.trim();
  if (!id) return null;
  const restored = readLauncherMineSession<GuildSummaryCardModel>('guilds', id);
  const hints = readOptimisticFor(id);
  if (restored == null && hints.length === 0) return null;
  return unionGuildMine(restored ?? [], hints);
}

/**
 * Merge API memberships with create/join hints.
 * Clears a hint only when the indexer returns that guild.
 */
export function mergeLauncherGuildMine(
  apiRows: readonly GuildSummaryCardModel[],
  accountId: string | null
): GuildSummaryCardModel[] {
  const id = accountId?.trim();
  if (!id) return [...apiRows];

  const apiKeys = new Set(
    apiRows.map((row) => groupKey(row.groupId)).filter(Boolean)
  );
  const remainingHints = readOptimisticFor(id).filter(
    (hint) => !apiKeys.has(groupKey(hint.groupId))
  );
  writeOptimisticFor(id, remainingHints);

  const merged = unionGuildMine(apiRows, remainingHints);
  writeLauncherMineSession({
    kind: 'guilds',
    accountId: id,
    items: merged,
  });
  return merged;
}

/** Prepend / refresh a guild on the Guilds Home mine rail. */
export function upsertLauncherGuildMine(input: {
  accountId: string | null;
  card: GuildSummaryCardModel;
}): void {
  const accountId = input.accountId?.trim();
  const groupId = input.card.groupId.trim();
  if (!accountId || !groupId) return;

  const card: GuildSummaryCardModel = { ...input.card, groupId };
  const hints = [
    card,
    ...readOptimisticFor(accountId).filter(
      (row) => groupKey(row.groupId) !== groupKey(groupId)
    ),
  ];
  writeOptimisticFor(accountId, hints);

  const restored =
    readLauncherMineSession<GuildSummaryCardModel>('guilds', accountId) ?? [];
  const next = unionGuildMine(
    restored.filter((row) => groupKey(row.groupId) !== groupKey(groupId)),
    [card]
  );
  writeLauncherMineSession({
    kind: 'guilds',
    accountId,
    items: next,
  });
}

/** Drop a guild from Guilds Home after leave (mine + latest peeks). */
export function removeLauncherGuildMine(input: {
  accountId: string | null;
  groupId: string;
}): void {
  const accountId = input.accountId?.trim();
  const groupId = input.groupId.trim();
  if (!accountId || !groupId) return;
  const key = groupKey(groupId);

  writeOptimisticFor(
    accountId,
    readOptimisticFor(accountId).filter(
      (row) => groupKey(row.groupId) !== key
    )
  );

  const restored = readLauncherMineSession<GuildSummaryCardModel>(
    'guilds',
    accountId
  );
  if (restored != null) {
    writeLauncherMineSession({
      kind: 'guilds',
      accountId,
      items: restored.filter((row) => groupKey(row.groupId) !== key),
    });
  }

  const peeks = readLauncherLatestSession<{ groupId?: string }>(
    'guilds',
    accountId
  );
  if (peeks != null) {
    writeLauncherLatestSession({
      kind: 'guilds',
      accountId,
      items: peeks.filter((row) => groupKey(row.groupId ?? '') !== key),
    });
  }
}

export function clearOptimisticLauncherGuildMineForTests(): void {
  optimisticGuildMine.length = 0;
}

export function readOptimisticLauncherGuildMineForTests(
  accountId: string
): GuildSummaryCardModel[] {
  return readOptimisticFor(accountId);
}
