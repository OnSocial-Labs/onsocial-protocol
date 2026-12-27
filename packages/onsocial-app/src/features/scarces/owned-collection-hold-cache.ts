/**
 * Last-good owned edition for a drop face — vault page TTL is only 30s, so
 * Show pass / #edition / hold must not wait on a cold vault peek every open.
 *
 * `undefined` = unknown; `null` = settled not held; string = token id.
 * Also mirrors into an SSR hint cookie so hard refresh keeps use-first /
 * Show pass on frame 1 (in-memory cache is empty after reload).
 */

import { createAppCache } from '@/lib/app-cache';
import {
  clearDropHoldHintCookie,
  forgetDropHoldHint,
  rememberDropHoldHint,
} from '@/lib/drop-hold-hint';

const HOLD_CACHE_MAX = 64;

const holds = createAppCache<string | null>({
  name: 'owned-collection-holds',
  max: HOLD_CACHE_MAX,
  viewer: true,
});

function holdKey(accountId: string, collectionId: string): string {
  return `${accountId.trim().toLowerCase()}\0${collectionId.trim()}`;
}

function accountHoldKeys(accountId: string): string[] {
  const prefix = `${accountId.toLowerCase()}\0`;
  return holds.keys().filter((key) => key.startsWith(prefix));
}

export function peekOwnedCollectionHold(
  accountId: string | null | undefined,
  collectionId: string
): string | null | undefined {
  const account = accountId?.trim();
  const id = collectionId.trim();
  if (!account || !id) return undefined;
  return holds.peek(holdKey(account, id));
}

export function rememberOwnedCollectionHold(
  accountId: string,
  collectionId: string,
  tokenId: string | null
): void {
  const account = accountId.trim();
  const id = collectionId.trim();
  if (!account || !id) return;
  const key = holdKey(account, id);
  const held = tokenId?.trim() || null;
  holds.set(key, held);
  rememberDropHoldHint(account, id, held);
}

/** Drop any remembered hold whose copy just left this wallet. */
export function clearOwnedCollectionHoldsForTokens(
  accountId: string,
  tokenIds: readonly string[]
): void {
  const account = accountId.trim();
  if (!account) return;
  const gone = new Set(
    tokenIds.map((id) => id.trim()).filter((id) => id.length > 0)
  );
  if (gone.size === 0) return;
  const prefix = `${account.toLowerCase()}\0`;
  for (const key of accountHoldKeys(account)) {
    const held = holds.peek(key);
    if (typeof held === 'string' && gone.has(held)) {
      clearOwnedCollectionHold(account, key.slice(prefix.length));
    }
  }
}

export function clearOwnedCollectionHold(
  accountId?: string | null,
  collectionId?: string | null
): void {
  const account = accountId?.trim();
  const id = collectionId?.trim();
  if (!account) {
    holds.clear();
    clearDropHoldHintCookie();
    return;
  }
  if (id) {
    holds.delete(holdKey(account, id));
    forgetDropHoldHint(account, id);
    return;
  }
  for (const key of accountHoldKeys(account)) holds.delete(key);
  forgetDropHoldHint(account);
}

/** Pointerdown / open — settle hold before the place paints when possible. */
export function warmOwnedCollectionHold(
  accountId: string | null | undefined,
  collectionId: string,
  fetchToken: (
    collectionId: string,
    accountId: string
  ) => Promise<string | null>
): void {
  const account = accountId?.trim();
  const id = collectionId.trim();
  if (!account || !id) return;
  const key = holdKey(account, id);
  if (holds.has(key)) return;
  void holds
    .load(key, () => fetchToken(id, account))
    .then((tokenId) => {
      if (holds.peek(key) === tokenId) {
        rememberOwnedCollectionHold(account, id, tokenId);
      }
    });
}
