import type { OwnedScarcesPage } from '@/features/market/market-listings';
import {
  collectionIdFromTokenId,
  OWNED_PAGE_SIZE,
} from '@/features/market/market-listings';
import type { CollectionCreatorFace } from '@/features/scarces/collection-creator-face';
import { rememberOwnedCollectionHold } from '@/features/scarces/owned-collection-hold-cache';
import { filterHiddenOwnedTokens } from '@/features/market/owned-token-hide';

const TTL_MS = 30_000;

type CacheEntry = {
  at: number;
  page: OwnedScarcesPage;
  faces: Record<string, CollectionCreatorFace>;
};

const pageZeroByOwner = new Map<string, CacheEntry>();

function ownerKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

/** Sync peek of the first owned page — paints Collectibles / Yours without refetch. */
export function peekOwnedVaultPage(accountId: string): OwnedScarcesPage | null {
  const key = ownerKey(accountId);
  if (!key) return null;
  const hit = pageZeroByOwner.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) {
    pageZeroByOwner.delete(key);
    return null;
  }
  return {
    ...hit.page,
    items: filterHiddenOwnedTokens(accountId, hit.page.items),
  };
}

/** Faces stored with the last first-page write — revisit must not letter-morph. */
export function peekOwnedVaultFaces(
  accountId: string
): Map<string, CollectionCreatorFace> {
  const key = ownerKey(accountId);
  if (!key) return new Map();
  const hit = pageZeroByOwner.get(key);
  if (!hit || Date.now() - hit.at > TTL_MS) return new Map();
  return new Map(Object.entries(hit.faces));
}

/** Store first-page owned vault. A discovery walk is not a first page. */
export function putOwnedVaultPage(
  accountId: string,
  page: OwnedScarcesPage,
  faces?: Record<string, CollectionCreatorFace>
): void {
  const key = ownerKey(accountId);
  if (!key) return;
  if (
    page.items.length > OWNED_PAGE_SIZE ||
    page.nextFromEnd > OWNED_PAGE_SIZE
  ) {
    return;
  }
  const prev = pageZeroByOwner.get(key);
  const nextFaces =
    faces && Object.keys(faces).length > 0 ? faces : (prev?.faces ?? {});
  const visible = {
    ...page,
    items: filterHiddenOwnedTokens(accountId, page.items),
  };
  pageZeroByOwner.set(key, { at: Date.now(), page: visible, faces: nextFaces });
  // Drop face hold outlives the 30s vault page TTL.
  for (const item of visible.items) {
    const collectionId =
      item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || '';
    const tokenId = item.tokenId?.trim();
    if (collectionId && tokenId) {
      rememberOwnedCollectionHold(accountId, collectionId, tokenId);
    }
  }
}

export function invalidateOwnedVaultCache(accountId?: string): void {
  if (!accountId?.trim()) {
    pageZeroByOwner.clear();
    return;
  }
  pageZeroByOwner.delete(ownerKey(accountId));
}
