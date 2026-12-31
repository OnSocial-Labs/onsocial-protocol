import type { DmDeviceKeys, OnSocial } from '@onsocial/sdk';

/** Gateway pages deleted ids; a stuck cursor must not hang Messages. */
export const DM_DELETED_ID_PAGE_CAP = 40;

type DeletedIdCache = {
  ids: Set<string>;
  applied: Set<string>;
  complete: boolean;
};

const caches = new Map<string, DeletedIdCache>();

function cacheKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function cacheFor(accountId: string): DeletedIdCache {
  const key = cacheKey(accountId);
  const existing = caches.get(key);
  if (existing) return existing;
  const created: DeletedIdCache = {
    ids: new Set(),
    applied: new Set(),
    complete: false,
  };
  caches.set(key, created);
  return created;
}

export function resetDeletedIdCache(accountId?: string): void {
  if (!accountId) {
    caches.clear();
    return;
  }
  caches.delete(cacheKey(accountId));
}

/** Ids this account has not yet dropped from the live list or restored history. */
export function takeNewDeletedIds(
  accountId: string,
  ids: readonly string[]
): string[] {
  const cache = cacheFor(accountId);
  const fresh: string[] = [];
  for (const id of ids) {
    if (cache.applied.has(id)) continue;
    cache.applied.add(id);
    fresh.push(id);
  }
  return fresh;
}

export async function listAllDeletedIds(
  client: OnSocial,
  input: {
    accountId: string;
    device: DmDeviceKeys;
    firstPage: {
      deletedIds?: string[];
      deletedNextCursor?: string | null;
    };
    isCurrent?: () => boolean;
  }
): Promise<string[]> {
  const cache = cacheFor(input.accountId);
  for (const id of input.firstPage.deletedIds ?? []) cache.ids.add(id);

  let cursor = input.firstPage.deletedNextCursor ?? null;
  if (cache.complete) return [...cache.ids];

  const seen = new Set<string>();
  let pages = 0;
  while (cursor) {
    if (input.isCurrent && !input.isCurrent()) return [...cache.ids];
    if (seen.has(cursor) || pages >= DM_DELETED_ID_PAGE_CAP) break;
    seen.add(cursor);
    pages += 1;
    const page = await client.dm.list({
      accountId: input.accountId,
      device: input.device,
      limit: 1,
      deletedCursor: cursor,
    });
    for (const id of page.deletedIds ?? []) cache.ids.add(id);
    if (input.isCurrent && !input.isCurrent()) return [...cache.ids];
    const next = page.deletedNextCursor ?? null;
    if (next && seen.has(next)) break;
    cursor = next;
  }
  if (!cursor) cache.complete = true;
  return [...cache.ids];
}
