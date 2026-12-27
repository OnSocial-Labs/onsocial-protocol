import type { OnSocial } from '@onsocial/sdk';
import { formatNearAccountDisplayName } from '@onsocial/ui';
import { fallbackLabel, resolveProfileMediaUrl } from '@/lib/profile-display';
import {
  seedProfileEntityFaces,
  withProfileEntityFace,
} from '@/lib/profile-row-entity';

/** Creator chrome for drop / player — indexer profile + stats. */
export type CollectionCreatorFace = {
  avatarUrl: string | null;
  displayName: string | null;
};

/** The shared profile store is a client module — skip it during SSR. */
function canUseProfileEntityStore(): boolean {
  return typeof window !== 'undefined';
}

/** Faces carry name and avatar only — `kind` on a face is not a profile kind. */
export function withCollectionCreatorEntityFace(
  creatorId: string,
  face: CollectionCreatorFace
): CollectionCreatorFace {
  if (!canUseProfileEntityStore()) return face;
  const row = withProfileEntityFace({
    accountId: creatorId,
    name: face.displayName,
    avatarUrl: face.avatarUrl,
  });
  if (row.name === face.displayName && row.avatarUrl === face.avatarUrl) {
    return face;
  }
  return { displayName: row.name, avatarUrl: row.avatarUrl };
}

function seedCollectionCreatorEntityFaces(
  faces: ReadonlyArray<{ creatorId: string; face: CollectionCreatorFace }>
): void {
  if (!canUseProfileEntityStore()) return;
  seedProfileEntityFaces(
    faces.map(({ creatorId, face }) => ({
      accountId: creatorId,
      name: face.displayName,
      avatarUrl: face.avatarUrl,
    }))
  );
}

/**
 * List/feed → place creator seed when name or avatar is already painted.
 * Omit when neither is known so the panel may shimmer until profile lands.
 */
export function collectionCreatorFaceSeed(input: {
  displayName?: string | null;
  avatarUrl?: string | null;
}): CollectionCreatorFace | null {
  const displayName = input.displayName?.trim() || null;
  const avatarUrl = input.avatarUrl?.trim() || null;
  if (!displayName && !avatarUrl) return null;
  return { displayName, avatarUrl };
}

/** Shared display-name / avatar rules for drop + player creator chrome. */
export function resolveCollectionCreatorFace(
  creatorId: string,
  opts: {
    profileName?: string | null;
    profileAvatarUrl?: string | null;
    statsName?: string | null;
    statsAvatar?: string | null;
  }
): CollectionCreatorFace {
  const id = creatorId.trim();
  const avatarUrl =
    opts.profileAvatarUrl?.trim() ||
    (opts.statsAvatar ? resolveProfileMediaUrl(opts.statsAvatar) : null) ||
    null;
  const handle = fallbackLabel(id);
  const rawName = opts.profileName?.trim() || opts.statsName?.trim() || null;
  const hasDisplayName =
    Boolean(rawName) &&
    rawName!.toLowerCase() !== handle.toLowerCase() &&
    rawName!.toLowerCase() !== id.toLowerCase();
  return {
    avatarUrl,
    displayName: hasDisplayName ? rawName : null,
  };
}

/**
 * Face nested on a catalog row (`sellerProfile` / `creatorProfile`).
 * Null when that account has no name or avatar on the row, so stats can
 * still fill the face.
 */
export function catalogProfileFace(
  accountId: string,
  profile: { name?: string | null; avatar?: string | null } | null | undefined
): {
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
} | null {
  if (!profile) return null;
  const face = resolveCollectionCreatorFace(accountId, {
    profileName: profile.name ?? null,
    profileAvatarUrl: resolveProfileMediaUrl(profile.avatar),
  });
  if (!face.displayName && !face.avatarUrl) return null;
  const overlaid = withCollectionCreatorEntityFace(accountId, face);
  if (!overlaid.displayName && !overlaid.avatarUrl) return null;
  return {
    creatorDisplayName: overlaid.displayName,
    creatorAvatarUrl: overlaid.avatarUrl,
  };
}

/**
 * Commerce identity name — chosen name, else DAO-style local-part title.
 * Used by drop / player, DiscoveryPartyStack, Collectibles headings,
 * Hub facts/creators, Series / Market shop StandingIdentity, shop titles.
 * Handle stays the full account id (`@alice.near`).
 */
export function collectionCreatorNameLine(
  creatorId: string,
  displayName?: string | null
): string {
  return formatNearAccountDisplayName(creatorId, displayName);
}

/**
 * Commerce face: spoken name + full @id. Unset profile name still fills
 * the name slot from the account local part (`Alice` / `@alice.near`).
 */
export function commercePartyLines(
  accountId: string,
  displayName?: string | null
): { name: string; handle: string } {
  const id = accountId.trim();
  return {
    name: collectionCreatorNameLine(id, displayName),
    handle: fallbackLabel(id),
  };
}

/** Fetch creator face via any OnSocial client (server key or browser). */
export async function fetchCollectionCreatorFace(
  client: OnSocial,
  creatorId: string
): Promise<CollectionCreatorFace> {
  const map = await fetchCollectionCreatorFaces(client, [creatorId]);
  return map.get(creatorId.trim()) ?? { avatarUrl: null, displayName: null };
}

/** Batch creator faces for list rows (getMany + stats). Soft-fails per account. */
export async function fetchCollectionCreatorFaces(
  client: OnSocial,
  creatorIds: ReadonlyArray<string>
): Promise<Map<string, CollectionCreatorFace>> {
  const ids = [...new Set(creatorIds.map((id) => id.trim()).filter(Boolean))];
  const out = new Map<string, CollectionCreatorFace>();
  if (ids.length === 0) return out;
  try {
    const [profiles, statsRows] = await Promise.all([
      client.profiles.getMany(ids),
      client.query.profiles.statsForAccounts(ids),
    ]);
    const statsById = new Map(
      statsRows.map((row) => [row.accountId.trim(), row] as const)
    );
    for (const id of ids) {
      const profile = profiles[id];
      const media = profile ? client.profiles.avatarMedia(profile) : null;
      const faceFromProfile =
        media?.kind === 'image'
          ? media.url
          : (media?.poster ??
            (profile ? client.profiles.avatarUrl(profile) : null) ??
            null);
      const stats = statsById.get(id);
      out.set(
        id,
        resolveCollectionCreatorFace(id, {
          profileName: profile?.name ?? null,
          profileAvatarUrl: faceFromProfile,
          statsName: stats?.name ?? null,
          statsAvatar: stats?.avatar ?? null,
        })
      );
    }
    seedCollectionCreatorEntityFaces(
      ids.map((id) => ({
        creatorId: id,
        face: out.get(id) ?? { avatarUrl: null, displayName: null },
      }))
    );
  } catch {
    for (const id of ids) {
      if (!out.has(id)) out.set(id, { avatarUrl: null, displayName: null });
    }
  }
  for (const id of ids) {
    const face = out.get(id);
    if (face) out.set(id, withCollectionCreatorEntityFace(id, face));
  }
  return out;
}
