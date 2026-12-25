'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';

/** Guild chips seen in feeds and Activity this session. */
const GUILD_NAME_LIMIT = 500;
/*
 * Same external-store contract as the author-profile cache: the version is
 * the useSyncExternalStore snapshot, and seed writes only notify when the
 * caller passes `{ notify: true }` (effects / async hydrate — never render).
 */
const nameCache = createAppCache<string>({ max: GUILD_NAME_LIMIT });

export const subscribeGuildDisplayNames = nameCache.subscribe;

function readCachedNames(groupIds: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const groupId of groupIds) {
    const cached = nameCache.peek(groupId);
    if (cached !== undefined) out[groupId] = cached;
  }
  return out;
}

export function seedGuildDisplayNames(
  entries: Record<string, string>,
  options?: { notify?: boolean }
): void {
  const changed: Array<[string, string]> = [];
  for (const [groupId, name] of Object.entries(entries)) {
    if (!groupId) continue;
    const trimmed = name.trim();
    if (!trimmed) continue;
    const label = guildDisplayName(trimmed, groupId);
    if (nameCache.peek(groupId) !== label) changed.push([groupId, label]);
  }
  changed.forEach(([groupId, label], index) => {
    const last = index === changed.length - 1;
    nameCache.set(groupId, label, { notify: last && options?.notify === true });
  });
}

export function seedGuildDisplayNamesFromFeed(
  posts: Array<{ groupId?: string; groupName?: string | null }>,
  options?: { notify?: boolean }
): void {
  const entries: Record<string, string> = {};
  for (const post of posts) {
    const groupId = post.groupId?.trim();
    const groupName = post.groupName?.trim();
    if (!groupId || !groupName) continue;
    entries[groupId] = groupName;
  }
  seedGuildDisplayNames(entries, options);
}

/** Live label from the feed name cache — no fetch. */
export function peekGuildDisplayName(groupId: string): string | undefined {
  const id = groupId.trim();
  if (!id) return undefined;
  return nameCache.peek(id);
}

/**
 * Guild chip label for a feed-row thread open. Prefer the row's `groupName`,
 * then the display-name cache the feed already filled — never start null and
 * flash a raw group id while config loads.
 */
export function guildNameForThreadSeed(root: {
  groupId?: string | null;
  groupName?: string | null;
}): string | null {
  const groupId = root.groupId?.trim();
  if (!groupId) return null;
  const fromRow = root.groupName?.trim();
  if (fromRow) return guildDisplayName(fromRow, groupId);
  return peekGuildDisplayName(groupId) ?? null;
}

async function fetchGuildDisplayNamesBatch(
  groupIds: string[]
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0) return {};

  return nameCache.loadMany(uniqueIds, async (missing) => {
    const next: Record<string, string> = {};
    try {
      const client = createReadOnlyOnSocialClient();
      const rows = await client.query.groups.byIds(missing);
      const byId = new Map(rows.map((row) => [row.groupId, row] as const));
      for (const id of missing) {
        next[id] = guildDisplayName(byId.get(id)?.groupName, id);
      }
    } catch {
      for (const id of missing) next[id] = guildDisplayName(null, id);
    }
    return next;
  });
}

/** Display label keyed by groupId for mixed-feed guild chips. */
export function useGuildDisplayNames(
  groupIds: string[]
): Record<string, string> {
  const groupIdsKey = Array.from(new Set(groupIds.filter(Boolean)))
    .sort()
    .join('\n');
  const ids = groupIdsKey ? groupIdsKey.split('\n') : [];
  // Version snapshot: same-render seeds are read in this pass, effect seeds
  // notify and re-render before paint, an untouched cache keeps identity.
  const version = useSyncExternalStore(
    subscribeGuildDisplayNames,
    () => nameCache.version,
    () => nameCache.version
  );
  const [fetched, setFetched] = useState<Record<string, string>>({});
  const [fetchedKey, setFetchedKey] = useState('');

  useEffect(() => {
    if (!groupIdsKey) return;

    let cancelled = false;

    void fetchGuildDisplayNamesBatch(groupIdsKey.split('\n')).then((next) => {
      if (cancelled) return;
      setFetched(next);
      setFetchedKey(groupIdsKey);
    });

    return () => {
      cancelled = true;
    };
  }, [groupIdsKey]);

  return useMemo(() => {
    const fromCache = readCachedNames(ids);
    const activeFetched = fetchedKey === groupIdsKey ? fetched : {};
    return { ...fromCache, ...activeFetched };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIdsKey, version, fetched, fetchedKey]);
}
