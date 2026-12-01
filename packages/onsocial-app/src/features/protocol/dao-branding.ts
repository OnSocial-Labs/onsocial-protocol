/**
 * DAO portfolio branding — cover + crest like user profiles.
 *
 * Read order:
 * 1. OnSocial `{dao}/profile/*` when present (true social profile)
 * 2. Sputnik `get_config.metadata` OnSocial JSON (`onsocial` blob)
 * 3. Sputnik name / purpose only
 *
 * Write path: ChangeConfig / factory create with `metadata` as Sputnik
 * `Base64VecU8` (base64 of UTF-8 JSON). Empty string = no metadata.
 * After approval, branding is public for every surface.
 */

import type { ResolvedPageHero } from '@/lib/page-data';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import type { AppProfileShell } from '@/lib/profile-shell';
import type { ProfileAboutAlign } from '@onsocial/sdk';
import type { ProfileAboutPhoto } from '@/lib/profile-about-photos';
import {
  clampProfileBioFace,
  isLegacyDaoPurposeRemainder,
  partitionDaoPurposeFaceAbout,
} from '@/lib/profile-bio-face';
import {
  resolveKnownBoardForDaoAccount,
  resolveProtocolDaoBoard,
} from '@/features/protocol/dao-accounts';
import type { ProtocolDaoBoard } from '@/lib/app-routes';

export const DAO_BRANDING_METADATA_KEY = 'onsocial';
export const DAO_BRANDING_VERSION = 1;

export type DaoEntityKind = ProtocolDaoBoard;

export interface DaoBranding {
  daoAccountId: string;
  kind: DaoEntityKind;
  name: string;
  /** Face excerpt — clamped from purpose / profile bio. */
  description: string | null;
  /** About More essay (`profile/about`). Never purpose remainder. */
  about: string | null;
  /** Full Sputnik purpose / metadata description — face drawer source. */
  purpose: string | null;
  /** About lead (`profile/lead`). */
  lead: string | null;
  aboutAlign: ProfileAboutAlign;
  photos: ProfileAboutPhoto[];
  industry: string | null;
  /** Raw ipfs / https ref for round-trip. */
  avatar: string | null;
  banner: string | null;
  /** Normalized profile links from metadata (when present). */
  links: Record<string, string> | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  /** Hero media for the face — profile first, then Sputnik metadata. */
  avatarMedia: ResolvedPageHero | null;
  bannerMedia: ResolvedPageHero | null;
  source: 'profile' | 'metadata' | 'config';
}

export interface DaoBrandingPayload {
  v: number;
  name?: string;
  /** Full purpose in Sputnik metadata. Face is a clamped excerpt of this. */
  description?: string | null;
  avatar?: string | null;
  banner?: string | null;
  links?: Record<string, string> | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(text, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('utf8');
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Decode Sputnik `Config.metadata` (`Base64VecU8`) to UTF-8 JSON text.
 * Also accepts plain JSON (tests / mistaken legacy writes).
 */
export function decodeDaoConfigMetadata(
  wire: string | null | undefined
): string {
  const raw = wire?.trim() ?? '';
  if (!raw) return '';
  if (raw.startsWith('{') || raw.startsWith('[')) return raw;
  const decoded = base64ToUtf8(raw);
  if (decoded == null) return '';
  return decoded.trim();
}

/**
 * Encode UTF-8 JSON for Sputnik `Config.metadata` (`Base64VecU8`).
 * Empty → `""` (empty vec). Idempotent for already-encoded wire values.
 */
export function encodeDaoConfigMetadata(
  utf8JsonOrWire: string | null | undefined
): string {
  const text = decodeDaoConfigMetadata(utf8JsonOrWire);
  if (!text) return '';
  return utf8ToBase64(text);
}

function readString(
  record: Record<string, unknown>,
  key: string
): string | null {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readLinks(
  record: Record<string, unknown>
): Record<string, string> | null {
  const value = record.links;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const next: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' && entry.trim()) {
      next[key] = entry.trim();
    }
  }
  return Object.keys(next).length > 0 ? next : null;
}

/** Parse OnSocial branding from Sputnik `metadata` (wire or plain JSON). */
export function parseDaoBrandingMetadata(
  metadata: string | null | undefined
): DaoBrandingPayload | null {
  const raw = decodeDaoConfigMetadata(metadata);
  if (!raw) return null;
  const root = asRecord(safeJsonParse(raw));
  if (!root) return null;
  const onsocial = asRecord(root[DAO_BRANDING_METADATA_KEY]) ?? root;
  if (!onsocial) return null;
  const version =
    typeof onsocial.v === 'number' ? onsocial.v : DAO_BRANDING_VERSION;
  if (version < 1) return null;
  return {
    v: version,
    name: readString(onsocial, 'name') ?? undefined,
    description: readString(onsocial, 'description'),
    avatar: readString(onsocial, 'avatar'),
    banner: readString(onsocial, 'banner'),
    links: readLinks(onsocial),
  };
}

/**
 * Merge branding into Sputnik metadata without wiping unknown keys.
 * Returns wire-format `Base64VecU8` (base64 of UTF-8 JSON).
 */
export function buildDaoBrandingMetadata(
  existingMetadata: string | null | undefined,
  branding: {
    name?: string;
    /** Full purpose — OnSocial face is a clamped excerpt on publish. */
    description?: string | null;
    avatar?: string | null;
    banner?: string | null;
    links?: Record<string, string> | null;
  }
): string {
  const raw = decodeDaoConfigMetadata(existingMetadata);
  const root = (raw ? asRecord(safeJsonParse(raw)) : null) ?? {};
  const prev = asRecord(root[DAO_BRANDING_METADATA_KEY]) ?? {};
  const next: Record<string, unknown> = {
    ...prev,
    v: DAO_BRANDING_VERSION,
  };
  if (branding.name !== undefined) {
    const name = branding.name.trim();
    if (name) next.name = name;
    else delete next.name;
  }
  if (branding.description !== undefined) {
    const description = branding.description?.trim() ?? '';
    if (description) next.description = description;
    else delete next.description;
  }
  if (branding.avatar !== undefined) {
    if (branding.avatar) next.avatar = branding.avatar;
    else delete next.avatar;
  }
  if (branding.banner !== undefined) {
    if (branding.banner) next.banner = branding.banner;
    else delete next.banner;
  }
  if (branding.links !== undefined) {
    if (branding.links && Object.keys(branding.links).length > 0) {
      next.links = branding.links;
    } else {
      delete next.links;
    }
  }
  return encodeDaoConfigMetadata(
    JSON.stringify({
      ...root,
      [DAO_BRANDING_METADATA_KEY]: next,
    })
  );
}

export function resolveDaoEntityKind(daoAccountId: string): DaoEntityKind {
  return (
    resolveKnownBoardForDaoAccount(daoAccountId) ??
    resolveProtocolDaoBoard(daoAccountId)
  );
}

export function daoEntityKindLabel(kind: DaoEntityKind): string {
  if (kind === 'governance') return 'Governance DAO';
  if (kind === 'treasury') return 'Treasury DAO';
  return 'Community DAO';
}

function mediaFromUrl(url: string | null): ResolvedPageHero | null {
  return url ? { kind: 'image', url } : null;
}

/** Fields the Edit sheet seeds — mode picks the writable source of truth. */
export interface DaoEditBaseline {
  name: string;
  /** Full Sputnik purpose / metadata description — never clamped to 160. */
  purpose: string;
  /** OnSocial face excerpt (~160). */
  face: string;
  /** OnSocial About More essay. Empty until they write the page. */
  about: string;
  lead: string;
  aboutAlign: ProfileAboutAlign;
  photos: ProfileAboutPhoto[];
  industry: string | null;
  links: Record<string, string> | null;
  avatar: string | null;
  banner: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
}

function daoAboutPageFields(branding: DaoBranding): {
  about: string;
  lead: string;
  aboutAlign: ProfileAboutAlign;
  photos: ProfileAboutPhoto[];
  industry: string | null;
} {
  return {
    about: branding.about?.trim() ?? '',
    lead: branding.lead?.trim() ?? '',
    aboutAlign: branding.aboutAlign,
    photos: branding.photos.map((photo) => ({ ...photo })),
    industry: branding.industry,
  };
}

/**
 * Config Edit seeds Sputnik metadata / purpose — never OnSocial profile bio.
 * Social Edit seeds Face + About page (published keys). Purpose remainder
 * is not About.
 */
export function resolveDaoEditBaseline(opts: {
  mode: 'config' | 'social';
  branding: DaoBranding;
  configName: string;
  configPurpose: string;
  configMetadata: string;
}): DaoEditBaseline {
  const meta = parseDaoBrandingMetadata(opts.configMetadata);
  const configName = opts.configName.trim();
  const configPurpose = opts.configPurpose.trim();
  const purpose = meta?.description?.trim() || configPurpose || '';
  const fromPurpose = partitionDaoPurposeFaceAbout(purpose);
  const aboutPage = daoAboutPageFields(opts.branding);

  if (opts.mode === 'config') {
    const avatar = meta?.avatar ?? null;
    const banner = meta?.banner ?? null;
    return {
      name: meta?.name?.trim() || configName || opts.branding.daoAccountId,
      purpose,
      face: fromPurpose.face,
      ...aboutPage,
      links: meta?.links ?? null,
      avatar,
      banner,
      avatarUrl: resolveProfileMediaUrl(avatar),
      bannerUrl: resolveProfileMediaUrl(banner),
    };
  }

  const hasPublishedFace = Boolean(opts.branding.description?.trim());

  return {
    name: opts.branding.name,
    purpose,
    face: hasPublishedFace
      ? (opts.branding.description ?? '').trim()
      : fromPurpose.face,
    ...aboutPage,
    links: opts.branding.links,
    avatar: opts.branding.avatar,
    banner: opts.branding.banner,
    avatarUrl: opts.branding.avatarUrl,
    bannerUrl: opts.branding.bannerUrl,
  };
}

/** Compose public DAO branding from profile shell + Sputnik config. */
export function composeDaoBranding(opts: {
  daoAccountId: string;
  profile: AppProfileShell | null;
  config: { name: string; purpose: string; metadata: string } | null;
}): DaoBranding {
  const daoAccountId = opts.daoAccountId.trim();
  const kind = resolveDaoEntityKind(daoAccountId);
  const meta = parseDaoBrandingMetadata(opts.config?.metadata);
  const profile = opts.profile;
  const profileName = profile?.name?.trim() || null;
  const profileBio = profile?.bio?.trim() || null;
  const importedPurpose =
    meta?.description?.trim() || opts.config?.purpose?.trim() || '';
  const profileAboutRaw = profile?.about?.trim() || null;
  const profileAbout = isLegacyDaoPurposeRemainder({
    about: profileAboutRaw,
    purpose: importedPurpose,
  })
    ? null
    : profileAboutRaw;

  const metaAvatar = meta?.avatar ?? null;
  const metaBanner = meta?.banner ?? null;
  const metaAvatarUrl = resolveProfileMediaUrl(metaAvatar);
  const metaBannerUrl = resolveProfileMediaUrl(metaBanner);

  const hasProfileMedia = Boolean(profile?.avatarUrl || profile?.bannerUrl);
  const hasMetaMedia = Boolean(metaAvatarUrl || metaBannerUrl);
  const hasProfileCopy = Boolean(profileName || profileBio || profileAbout);
  const hasMetaCopy = Boolean(meta?.name || meta?.description);

  let source: DaoBranding['source'] = 'config';
  if (hasProfileMedia || (hasProfileCopy && !hasMetaMedia && !hasMetaCopy)) {
    source = 'profile';
  } else if (hasMetaMedia || hasMetaCopy) {
    source = 'metadata';
  }

  const name =
    (source === 'profile' ? profileName : null) ||
    meta?.name ||
    profileName ||
    opts.config?.name?.trim() ||
    daoAccountId;

  const publishedFace =
    profileBio && clampProfileBioFace(profileBio) === profileBio
      ? profileBio
      : null;
  const face =
    (source === 'profile' && publishedFace) ||
    clampProfileBioFace(importedPurpose || profileBio || '') ||
    '';

  // Keep metadata IPFS refs for ChangeConfig round-trip even when display
  // prefers a profile shell URL.
  const avatar = metaAvatar;
  const banner = metaBanner;

  const avatarUrl =
    (source === 'metadata' ? metaAvatarUrl : null) ||
    profile?.avatarUrl ||
    metaAvatarUrl;
  const bannerUrl =
    (source === 'metadata' ? metaBannerUrl : null) ||
    profile?.bannerUrl ||
    metaBannerUrl;

  const avatarMedia =
    (source === 'metadata' ? mediaFromUrl(metaAvatarUrl) : null) ||
    profile?.avatarMedia ||
    mediaFromUrl(avatarUrl);

  const bannerMedia =
    (source === 'metadata' ? mediaFromUrl(metaBannerUrl) : null) ||
    profile?.bannerMedia ||
    mediaFromUrl(bannerUrl);

  return {
    daoAccountId,
    kind,
    name,
    description: face.trim() || null,
    about: profileAbout,
    purpose: importedPurpose || null,
    lead: profile?.lead?.trim() || null,
    aboutAlign: profile?.aboutAlign ?? 'left',
    photos: profile?.photos ?? [],
    industry: profile?.industry?.trim() || null,
    avatar,
    banner,
    links:
      meta?.links ??
      (profile?.links && Object.keys(profile.links).length > 0
        ? profile.links
        : null),

    avatarUrl,
    bannerUrl,
    avatarMedia,
    bannerMedia,
    source,
  };
}
