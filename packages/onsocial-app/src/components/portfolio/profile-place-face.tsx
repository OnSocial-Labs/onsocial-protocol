'use client';

import { useEffect, useState } from 'react';
import { PortfolioIdentity } from '@/components/portfolio/portfolio-identity';
import { PortfolioLinks } from '@/components/portfolio/portfolio-links';
import { PortfolioShellRoot } from '@/components/portfolio/portfolio-shell-root';
import { PortfolioSignalsShell } from '@/components/portfolio/portfolio-signals-shell';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import type { PublicPageConfig, PublicPageStats } from '@/lib/page-data';
import { readPageHeroSourceExplicit } from '@/lib/page-face';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import {
  peekPublicProfileFace,
  profileSignalsFromFaceSeed,
  publicProfileFaceCache,
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import { displayName } from '@/lib/profile-display';
import type { ProfileSignals } from '@/lib/profile-signals';

type FaceFill = {
  config: PublicPageConfig;
  signals: ProfileSignals | null;
  settled: boolean;
};

async function fillProfilePlaceFace(accountId: string): Promise<{
  config: PublicPageConfig;
  signals: ProfileSignals | null;
}> {
  const [shellResponse, config] = await Promise.all([
    fetch(
      `/api/profile/shell?accountId=${encodeURIComponent(accountId)}&face=1`,
      { cache: 'no-store' }
    ),
    fetchPageConfigFromBrowserProxy(accountId).catch(() => ({})),
  ]);
  const shell = shellResponse.ok
    ? ((await shellResponse.json().catch(() => null)) as {
        displayName?: string;
        avatarUrl?: string | null;
        bio?: string | null;
        kind?: PublicProfileFaceSeed['kind'];
        bannerUrl?: string | null;
        bannerMedia?: PublicProfileFaceSeed['bannerMedia'];
        avatarMedia?: PublicProfileFaceSeed['avatarMedia'];
        links?: unknown;
        signals?: ProfileSignals | null;
      } | null)
    : null;
  const pageConfig = (config ?? {}) as PublicPageConfig;
  if (shell) {
    seedPublicProfileFace({
      accountId,
      displayName: shell.displayName,
      avatarUrl: shell.avatarUrl,
      bio: shell.bio,
      kind: shell.kind,
      bannerUrl: shell.bannerUrl,
      bannerMedia: shell.bannerMedia ?? null,
      avatarMedia: shell.avatarMedia ?? null,
      links: shell.links,
      linkNotes: pageConfig.linkNotes ?? null,
      linkLines: pageConfig.linkLines ?? null,
      linkImages: pageConfig.linkImages ?? null,
      moodId: pageConfig.mood?.id as PublicProfileFaceSeed['moodId'],
      heroSource: readPageHeroSourceExplicit(pageConfig),
      standingCount: shell.signals?.standingCount,
      standingWithCount: shell.signals?.standingWithCount,
      mutualStandingCount: shell.signals?.mutualStandingCount,
      endorsementsReceivedCount: shell.signals?.endorsementsReceivedCount,
      endorsementsGivenCount: shell.signals?.endorsementsGivenCount,
      postCount: shell.signals?.postCount,
      reputation: shell.signals?.reputation?.reputation ?? null,
    });
  }
  return {
    config: pageConfig,
    signals: shell?.signals ?? null,
  };
}

export function ProfilePlaceFace({ seed }: { seed: PublicProfileFaceSeed }) {
  useAppCacheKeys(publicProfileFaceCache(), seed.accountId);
  const liveSeed = peekPublicProfileFace(seed.accountId) ?? seed;
  const [fill, setFill] = useState<FaceFill>({
    config: {},
    signals: liveSeed.countsKnown
      ? profileSignalsFromFaceSeed(liveSeed)
      : null,
    settled: false,
  });

  useEffect(() => {
    let cancelled = false;
    void fillProfilePlaceFace(seed.accountId)
      .then((next) => {
        if (cancelled) return;
        setFill({
          config: next.config,
          signals: next.signals,
          settled: true,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setFill((current) => ({ ...current, settled: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [seed.accountId]);

  const name = displayName(
    liveSeed.accountId,
    liveSeed.displayName || undefined
  );
  const mood = resolvePortfolioMood(
    liveSeed.moodId
      ? { ...fill.config, mood: { id: liveSeed.moodId } }
      : fill.config
  );
  const stats: PublicPageStats = {
    standingCount: liveSeed.standingCount,
    postCount: liveSeed.postCount,
    badgeCount: 0,
    groupCount: 0,
  };
  const drawerMeta: PageDrawerMeta = {
    name,
    joinedAt: null,
    updatedAt: null,
    updatedFields: [],
    postCount: liveSeed.postCount,
    guildCount: 0,
    scarceMintCount: 0,
    daoRoleLabels: [],
    tags: [],
  };
  const signals =
    fill.signals ??
    (liveSeed.countsKnown ? profileSignalsFromFaceSeed(liveSeed) : null);
  const heroSource =
    liveSeed.heroSource ??
    (Object.keys(fill.config).length > 0
      ? readPageHeroSourceExplicit(fill.config)
      : liveSeed.bannerMedia
        ? 'banner'
        : 'none');

  return (
    <div data-profile-place-settled={fill.settled ? 'true' : 'false'}>
      <PortfolioShellRoot
        mood={mood}
        pageAccountId={liveSeed.accountId}
        isDao={liveSeed.isDao}
        profileKind={liveSeed.kind}
        avatarMedia={liveSeed.avatarMedia}
        bannerMedia={liveSeed.bannerMedia}
        committedAvatarMode="standard"
        committedHeroSource={heroSource}
        initialAvatarMode="standard"
        config={fill.config}
        stats={stats}
        profileName={liveSeed.displayName || null}
        drawerMeta={drawerMeta}
      >
        <PortfolioIdentity
          accountId={liveSeed.accountId}
          profileName={liveSeed.displayName || null}
          bio={liveSeed.bio}
          avatarUrl={liveSeed.avatarUrl}
          mood={mood}
          isDao={liveSeed.isDao}
          profileKind={liveSeed.kind}
          incomingStandingCount={liveSeed.standingCount}
          reusePaintedAvatar
        />
        {liveSeed.isDao ? null : signals ? (
          <PortfolioSignalsShell
            accountId={liveSeed.accountId}
            signals={signals}
          />
        ) : (
          <div className="portfolio-signals" data-signals-seat="reserved" />
        )}
        <PortfolioLinks
          links={liveSeed.links}
          notes={liveSeed.linkNotes ?? fill.config.linkNotes}
          lines={liveSeed.linkLines ?? fill.config.linkLines}
          images={liveSeed.linkImages ?? fill.config.linkImages}
        />
      </PortfolioShellRoot>
    </div>
  );
}
