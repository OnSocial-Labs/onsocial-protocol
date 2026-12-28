import type {
  OwnedListedState,
  OwnedScarceItem,
  OwnedScarcesPage,
} from '@/features/market/market-listings';
import {
  collectionIdFromTokenId,
  OWNED_PAGE_SIZE,
} from '@/features/market/market-listings';
import type { CollectionCreatorFace } from '@/features/scarces/collection-creator-face';
import { rememberOwnedCollectionHold } from '@/features/scarces/owned-collection-hold-cache';
import { filterHiddenOwnedTokens } from '@/features/market/owned-token-hide';
import { createAppCache } from '@/lib/app-cache';

const TTL_MS = 30_000;
/** First pages for the vaults opened in the last half minute. */
const OWNED_VAULT_PAGE_LIMIT = 20;

type CacheEntry = {
  page: OwnedScarcesPage;
  faces: Record<string, CollectionCreatorFace>;
};

const pageZeroByOwner = createAppCache<CacheEntry>({
  name: 'owned-vault-page',
  max: OWNED_VAULT_PAGE_LIMIT,
  ttlMs: TTL_MS,
  viewer: true,
});

function ownerKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

/** Sync peek of the first owned page — paints Collectibles / Yours without refetch. */
export function peekOwnedVaultPage(accountId: string): OwnedScarcesPage | null {
  const key = ownerKey(accountId);
  if (!key) return null;
  const hit = pageZeroByOwner.peek(key);
  if (!hit) return null;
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
  const hit = pageZeroByOwner.peek(key);
  if (!hit) return new Map();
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
  const prev = pageZeroByOwner.peek(key);
  const nextFaces =
    faces && Object.keys(faces).length > 0 ? faces : (prev?.faces ?? {});
  const visible = {
    ...page,
    items: filterHiddenOwnedTokens(accountId, page.items),
  };
  pageZeroByOwner.set(key, { page: visible, faces: nextFaces });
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

const scanPages = createAppCache<OwnedScarcesPage>({
  name: 'owned-scan-page',
  max: 40,
  ttlMs: TTL_MS,
  viewer: true,
});

/** Ownership checks on many posts walk the same holdings pages once. */
export async function sharedOwnedScanPage(
  accountId: string,
  fromEnd: number,
  read: () => Promise<OwnedScarcesPage>
): Promise<OwnedScarcesPage> {
  const key = `${ownerKey(accountId)}\n${fromEnd}`;
  const page = scanPages.get(key) ?? (await scanPages.load(key, read));
  return { ...page, items: filterHiddenOwnedTokens(accountId, page.items) };
}

export const ownedTransferCopies = createAppCache<OwnedScarceItem[]>({
  name: 'scarce-transfer-copies',
  max: 60,
  ttlMs: TTL_MS,
  viewer: true,
});

const listedStates = createAppCache<Map<string, OwnedListedState>>({
  name: 'owner-listed-states',
  max: OWNED_VAULT_PAGE_LIMIT,
  ttlMs: TTL_MS,
  viewer: true,
});

/** One read of an owner's listings for every holdings check in this window. */
export function sharedOwnerListedStates(
  accountId: string,
  read: () => Promise<Map<string, OwnedListedState>>
): Promise<Map<string, OwnedListedState>> {
  if (typeof window === 'undefined') return read();
  const key = ownerKey(accountId);
  const cached = listedStates.get(key);
  return cached ? Promise.resolve(cached) : listedStates.load(key, read);
}

export function forgetOwnerListedStates(accountId: string): void {
  listedStates.delete(ownerKey(accountId));
}

export function invalidateOwnedVaultCache(accountId?: string): void {
  ownedTransferCopies.clear();
  if (!accountId?.trim()) {
    pageZeroByOwner.clear();
    scanPages.clear();
    listedStates.clear();
    return;
  }
  const owner = ownerKey(accountId);
  pageZeroByOwner.delete(owner);
  listedStates.delete(owner);
  for (const key of scanPages.keys()) {
    if (key.startsWith(`${owner}\n`)) scanPages.delete(key);
  }
}
