import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import { profileFaceAccountId } from '@/lib/profile-place-open';
import {
  decodeProfileFaceAvatar,
  decodeProfileHero,
} from '@/lib/profile-face-decode';
import {
  peekPublicProfileFace,
  publicProfileFaceIsStale,
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { preloadOwnerPayoutMarks } from '@/lib/owner-payout-marks-cache';
import { readPageHeroSourceExplicit } from '@/lib/page-face';
import { resolvePageAvatarMode } from '@/lib/page-data';
import type { PublicPageConfig } from '@/lib/page-data';
import type { ProfileSignals } from '@/lib/profile-signals';
import type { ResolvedPageHero } from '@/lib/page-data';

const inflight = new Map<string, Promise<void>>();

type ShellFacePayload = {
  displayName?: string;
  avatarUrl?: string | null;
  bio?: string | null;
  kind?: PublicProfileFaceSeed['kind'];
  bannerUrl?: string | null;
  bannerMedia?: ResolvedPageHero | null;
  avatarMedia?: ResolvedPageHero | null;
  links?: unknown;
  location?: string | null;
  industry?: string | null;
  about?: string | null;
  lead?: string | null;
  tags?: string[] | null;
  photoCount?: number | null;
  signals?: ProfileSignals | null;
};

function parsePageConfig(value: unknown): PublicPageConfig {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as PublicPageConfig;
      }
    } catch {
      return {};
    }
    return {};
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as PublicPageConfig;
  }
  return {};
}

async function fetchShellFace(
  accountId: string
): Promise<ShellFacePayload | null> {
  const response = await fetch(
    `/api/profile/shell?accountId=${encodeURIComponent(accountId)}&face=1`,
    { cache: 'no-store' }
  );
  if (!response.ok) return null;
  return (await response.json().catch(() => null)) as ShellFacePayload | null;
}

async function fetchPageMain(accountId: string): Promise<PublicPageConfig> {
  const params = new URLSearchParams({ key: 'page/main', accountId });
  const response = await fetch(
    `${BROWSER_GATEWAY_PROXY}/data/get-one?${params}`,
    {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    }
  );
  if (!response.ok) return {};
  const entry = (await response.json().catch(() => null)) as {
    value?: unknown;
  } | null;
  return parsePageConfig(entry?.value);
}

function seedFromFill(
  accountId: string,
  shell: ShellFacePayload | null,
  config: PublicPageConfig
): void {
  if (!shell && Object.keys(config).length === 0) return;
  const avatarMode =
    Object.keys(config).length > 0 ? resolvePageAvatarMode(config, null) : null;
  const heroSource =
    Object.keys(config).length > 0 ? readPageHeroSourceExplicit(config) : null;
  seedPublicProfileFace(
    {
      accountId,
      displayName: shell?.displayName,
      avatarUrl: shell?.avatarUrl,
      bio: shell?.bio,
      kind: shell?.kind,
      bannerUrl: shell?.bannerUrl,
      bannerMedia: shell?.bannerMedia ?? null,
      avatarMedia: shell?.avatarMedia ?? null,
      links: shell ? (shell.links ?? null) : undefined,
      linkNotes: config.linkNotes ?? null,
      linkLines: config.linkLines ?? null,
      linkImages: config.linkImages ?? null,
      moodId: config.mood?.id as PublicProfileFaceSeed['moodId'],
      avatarMode,
      heroSource,
      location: shell?.location,
      industry: shell?.industry,
      about: shell?.about,
      lead: shell?.lead,
      tags: shell?.tags,
      photoCount: shell?.photoCount,
      standingCount: shell?.signals?.standingCount,
      standingWithCount: shell?.signals?.standingWithCount,
      mutualStandingCount: shell?.signals?.mutualStandingCount,
      endorsementsReceivedCount: shell?.signals?.endorsementsReceivedCount,
      endorsementsGivenCount: shell?.signals?.endorsementsGivenCount,
      postCount: shell?.signals?.postCount,
      reputation: shell?.signals?.reputation?.reputation ?? null,
      reputationRank: shell?.signals?.reputation?.rank ?? null,
    },
    { notify: true }
  );
}

async function warmMedia(accountId: string): Promise<void> {
  const seed = peekPublicProfileFace(accountId);
  if (!seed) return;
  preloadOwnerPayoutMarks(accountId);
  const hero =
    seed.heroSource === 'avatar'
      ? seed.avatarMedia
      : seed.heroSource === 'banner'
        ? seed.bannerMedia
        : seed.heroSource === 'none'
          ? null
          : (seed.bannerMedia ?? seed.avatarMedia);
  await Promise.all([
    decodeProfileFaceAvatar(seed.avatarUrl).catch(() => undefined),
    decodeProfileHero(hero).catch(() => undefined),
  ]);
}

/** Warm the public face, page config, and known hero/avatar URLs. */
export function prefetchProfilePlace(accountId: string): Promise<void> {
  const id = accountId.trim().toLowerCase();
  if (!id) return Promise.resolve();
  const existing = inflight.get(id);
  if (existing) return existing;
  const seed = peekPublicProfileFace(id);
  const layoutKnown = Boolean(seed?.avatarMode && seed?.heroSource);
  if (seed && layoutKnown && !publicProfileFaceIsStale(id)) {
    const warm = warmMedia(id).finally(() => {
      inflight.delete(id);
    });
    inflight.set(id, warm);
    return warm;
  }
  const load = Promise.all([
    fetchShellFace(id),
    fetchPageMain(id),
    fetch(`/api/profile/dao-roles?accountId=${encodeURIComponent(id)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const body = (await response.json().catch(() => null)) as {
          memberships?: PublicProfileFaceSeed['memberships'];
        } | null;
        return body?.memberships ?? null;
      })
      .catch(() => null),
  ])
    .then(([shell, config, memberships]) => {
      seedFromFill(id, shell, config);
      if (memberships) {
        seedPublicProfileFace({ accountId: id, memberships }, { notify: true });
      }
      return warmMedia(id);
    })
    .catch(() => undefined)
    .finally(() => {
      inflight.delete(id);
    });
  inflight.set(id, load);
  return load;
}

export function prefetchProfilePlaceHref(href: string): void {
  const accountId = profileFaceAccountId(href);
  if (!accountId) return;
  void prefetchProfilePlace(accountId);
}

export function resetProfilePlacePrefetchForTests(): void {
  inflight.clear();
}
