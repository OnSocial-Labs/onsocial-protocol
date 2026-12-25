/**
 * Copies that just left the vault stay hidden while the indexer catches up.
 * Keep-tail refresh and a lagging first page must not paint them again.
 */

const HIDE_LAG_MS = 30_000;

const hiddenByOwner = new Map<string, Map<string, number>>();

function ownerKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function hiddenMap(accountId: string): Map<string, number> | undefined {
  const key = ownerKey(accountId);
  if (!key) return undefined;
  return hiddenByOwner.get(key);
}

export function hideOwnedTokens(
  accountId: string,
  tokenIds: readonly string[],
  now: number = Date.now()
): void {
  const key = ownerKey(accountId);
  if (!key) return;
  let map = hiddenByOwner.get(key);
  if (!map) {
    map = new Map();
    hiddenByOwner.set(key, map);
  }
  for (const raw of tokenIds) {
    const tokenId = raw.trim();
    if (tokenId) map.set(tokenId, now);
  }
}

export function revealOwnedTokens(
  accountId: string,
  tokenIds: readonly string[]
): void {
  const map = hiddenMap(accountId);
  if (!map) return;
  for (const raw of tokenIds) {
    const tokenId = raw.trim();
    if (tokenId) map.delete(tokenId);
  }
  if (map.size === 0) hiddenByOwner.delete(ownerKey(accountId));
}

export function hiddenOwnedTokenIds(
  accountId: string,
  now: number = Date.now()
): Set<string> {
  const map = hiddenMap(accountId);
  const ids = new Set<string>();
  if (!map) return ids;
  for (const [tokenId, at] of map) {
    if (now - at > HIDE_LAG_MS) {
      map.delete(tokenId);
      continue;
    }
    ids.add(tokenId);
  }
  if (map.size === 0) hiddenByOwner.delete(ownerKey(accountId));
  return ids;
}

export function ownedTokenIsHidden(
  accountId: string,
  tokenId: string,
  now: number = Date.now()
): boolean {
  return hiddenOwnedTokenIds(accountId, now).has(tokenId.trim());
}

export function filterHiddenOwnedTokens<T extends { tokenId: string }>(
  accountId: string,
  items: readonly T[],
  now: number = Date.now()
): T[] {
  const hidden = hiddenOwnedTokenIds(accountId, now);
  if (hidden.size === 0) return [...items];
  return items.filter((item) => !hidden.has(item.tokenId));
}

export function clearHiddenOwnedTokens(accountId?: string): void {
  if (!accountId?.trim()) {
    hiddenByOwner.clear();
    return;
  }
  hiddenByOwner.delete(ownerKey(accountId));
}
