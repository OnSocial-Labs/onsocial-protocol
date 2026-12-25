import { collectionIdFromTokenId } from '@/features/market/market-listings';
import { invalidateOwnedVaultCache } from '@/features/market/owned-vault-cache';
import {
  hideOwnedTokens,
  revealOwnedTokens,
} from '@/features/market/owned-token-hide';
import {
  clearOwnedCollectionHold,
  clearOwnedCollectionHoldsForTokens,
  peekOwnedCollectionHold,
} from '@/features/scarces/owned-collection-hold-cache';
import { forgetCollectiblesPlace } from '@/lib/catalog-trade';

export type OwnedHoldingsRefresh = {
  /** Copies that left this wallet — transfer or burn. */
  goneTokenIds?: readonly string[];
  /** Drops those copies belonged to, when the token id has no collection prefix. */
  collectionIds?: readonly string[];
  /** Copies that just arrived — buy or mint. */
  arrivedTokenIds?: readonly string[];
};

function uniqueIds(ids: readonly string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function collectionIdsForGone(
  goneTokenIds: readonly string[],
  collectionIds: readonly string[] | undefined
): string[] {
  const ids = uniqueIds(collectionIds);
  const seen = new Set(ids);
  for (const tokenId of goneTokenIds) {
    const collectionId = collectionIdFromTokenId(tokenId);
    if (!collectionId || seen.has(collectionId)) continue;
    seen.add(collectionId);
    ids.push(collectionId);
  }
  return ids;
}

/**
 * One owned-holdings refresh for every send, burn, list, and buy home.
 * Drops Collectibles place memory, the vault first page, and a drop-face
 * hold that still names a copy that left.
 */
export function refreshOwnedHoldings(
  accountId: string,
  opts: OwnedHoldingsRefresh = {}
): void {
  const account = accountId.trim();
  if (!account) return;
  const goneTokenIds = uniqueIds(opts.goneTokenIds);
  const arrivedTokenIds = uniqueIds(opts.arrivedTokenIds);
  if (arrivedTokenIds.length > 0) {
    revealOwnedTokens(account, arrivedTokenIds);
  }
  if (goneTokenIds.length > 0) {
    hideOwnedTokens(account, goneTokenIds);
  }
  invalidateOwnedVaultCache(account);
  forgetCollectiblesPlace(account);
  const gone = new Set(goneTokenIds);
  clearOwnedCollectionHoldsForTokens(account, goneTokenIds);
  for (const collectionId of collectionIdsForGone(
    goneTokenIds,
    opts.collectionIds
  )) {
    const held = peekOwnedCollectionHold(account, collectionId);
    if (held === undefined) {
      clearOwnedCollectionHold(account, collectionId);
      continue;
    }
    if (typeof held === 'string' && gone.has(held)) {
      clearOwnedCollectionHold(account, collectionId);
    }
  }
}

export function sentTransferTokenIds(detail: {
  tokenId: string;
  sent?: ReadonlyArray<{ tokenId: string }>;
}): string[] {
  if (detail.sent && detail.sent.length > 0) {
    return uniqueIds(detail.sent.map((row) => row.tokenId));
  }
  return uniqueIds([detail.tokenId]);
}
