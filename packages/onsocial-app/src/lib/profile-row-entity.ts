import type {
  PageMoodId,
  ProfileKind,
  ResolvedProfileMedia,
} from '@onsocial/sdk';
import {
  isProfileEntityPinned,
  peekPostAuthorProfile,
  seedPostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { peekViewerCommittedMoodId } from '@/hooks/use-viewer-wallet-mood-vars';
import type { PageAvatarMode, PageHeroSource } from '@/lib/page-data';
import { seedPublicProfileFaces } from '@/lib/public-profile-face-seed';

/*
 * List rows keep their own copy of a person's name and avatar. The shared
 * profile entity (`use-post-author-profiles`) is the fresher one: a fetched
 * list writes its rows into it, and every read lays it back over the rows,
 * so a saved edit shows in every list. Rows that did not change keep their
 * identity, so memoized list rows skip re-rendering.
 */

/** Name and avatar: what every profile list row carries. */
export interface ProfileFaceRow {
  accountId: string;
  name: string | null;
  avatarUrl: string | null;
}

/** A profile list row: Discover, standing and fans rows. */
export interface ProfileRow extends ProfileFaceRow {
  bio?: string | null;
  kind?: ProfileKind | null;
  industry?: string | null;
  moodId?: PageMoodId;
  bannerUrl?: string | null;
  avatarMedia?: ResolvedProfileMedia | null;
  bannerMedia?: ResolvedProfileMedia | null;
  avatarMode?: PageAvatarMode | null;
  heroSource?: PageHeroSource | null;
  linkNotes?: Record<string, string> | null;
  linkLines?: Record<string, string> | null;
  linkImages?: Record<string, string> | null;
  songId?: string | null;
  songStart?: number | null;
  bookId?: string | null;
  pinsKnown?: boolean;
  standingCount?: number;
  standingWithCount?: number;
  mutualStandingCount?: number;
  endorsementsReceivedCount?: number;
  endorsementsGivenCount?: number;
  reputation?: number | null;
  postCount?: number;
}

/** Name and avatar only. Use for rows whose `kind` is not a profile kind. */
export function seedProfileEntityFaces(rows: readonly ProfileFaceRow[]): void {
  seedPostAuthorProfiles(
    rows.map((row) => ({
      accountId: row.accountId,
      displayName: row.name ?? '',
      avatarUrl: row.avatarUrl,
    })),
    { notify: true }
  );
  seedPublicProfileFaces(
    rows.map((row) => ({
      accountId: row.accountId,
      displayName: row.name,
      avatarUrl: row.avatarUrl,
    })),
    { notify: true }
  );
}

export function seedProfileEntityRows(rows: readonly ProfileRow[]): void {
  seedPostAuthorProfiles(
    rows.map((row) => ({
      accountId: row.accountId,
      displayName: row.name ?? '',
      avatarUrl: row.avatarUrl,
      kind: row.kind ?? null,
      bio: row.bio ?? null,
      industry: row.industry ?? null,
    })),
    { notify: true }
  );
  seedPublicProfileFaces(
    rows.map((row) => ({
      accountId: row.accountId,
      displayName: row.name,
      avatarUrl: row.avatarUrl,
      bannerUrl: row.bannerUrl,
      avatarMedia: row.avatarMedia,
      bannerMedia: row.bannerMedia,
      avatarMode: row.avatarMode,
      heroSource: row.heroSource,
      linkNotes: row.linkNotes,
      linkLines: row.linkLines,
      linkImages: row.linkImages,
      songId: row.songId,
      songStart: row.songStart,
      bookId: row.bookId,
      pinsKnown: row.pinsKnown,
      bio: row.bio,
      kind: row.kind,
      moodId: row.moodId ?? null,
      industry: row.industry,
      standingCount: row.standingCount,
      standingWithCount: row.standingWithCount,
      mutualStandingCount: row.mutualStandingCount,
      endorsementsReceivedCount: row.endorsementsReceivedCount,
      endorsementsGivenCount: row.endorsementsGivenCount,
      reputation: row.reputation,
      postCount: row.postCount,
    })),
    { notify: true }
  );
}

/*
 * A pinned entity is the owner's save: its empty fields are cleared fields.
 * Otherwise an empty entity field means "not known", and the row keeps its own.
 */
function entityFace(row: ProfileFaceRow) {
  const entity = peekPostAuthorProfile(row.accountId);
  if (!entity) return null;
  const pinned = isProfileEntityPinned(entity);
  return {
    entity,
    pinned,
    name: pinned ? entity.displayName || null : entity.displayName || row.name,
    avatarUrl: pinned ? entity.avatarUrl : entity.avatarUrl || row.avatarUrl,
  };
}

export function withProfileEntityFace<T extends ProfileFaceRow>(row: T): T {
  const face = entityFace(row);
  if (!face) return row;
  if (face.name === row.name && face.avatarUrl === row.avatarUrl) return row;
  return { ...row, name: face.name, avatarUrl: face.avatarUrl };
}

/** Also bio, kind and industry, and the viewer's committed mood on their own row. */
export function withProfileEntityRow<T extends ProfileRow>(row: T): T {
  const face = entityFace(row);
  const moodId =
    row.moodId === undefined
      ? undefined
      : (peekViewerCommittedMoodId(row.accountId) ?? row.moodId);
  if (!face) {
    return moodId === row.moodId ? row : { ...row, moodId };
  }
  const { entity, pinned } = face;
  const bio = pinned ? (entity.bio ?? null) : entity.bio || row.bio || null;
  const hasIndustry = 'industry' in row;
  const industry = !hasIndustry
    ? null
    : pinned
      ? (entity.industry ?? null)
      : entity.industry || row.industry || null;
  const kind = entity.kind ?? row.kind ?? null;
  if (
    face.name === row.name &&
    face.avatarUrl === row.avatarUrl &&
    bio === (row.bio ?? null) &&
    industry === (row.industry ?? null) &&
    kind === (row.kind ?? null) &&
    moodId === row.moodId
  ) {
    return row;
  }
  return {
    ...row,
    name: face.name,
    avatarUrl: face.avatarUrl,
    bio,
    kind,
    ...(hasIndustry ? { industry } : {}),
    ...(moodId === undefined ? {} : { moodId }),
  };
}

/** The same array when no row changed. */
export function withProfileEntityRows<T>(
  rows: readonly T[],
  overlay: (row: T) => T
): T[] {
  let changed = false;
  const next = rows.map((row) => {
    const out = overlay(row);
    if (out !== row) changed = true;
    return out;
  });
  return changed ? next : (rows as T[]);
}
