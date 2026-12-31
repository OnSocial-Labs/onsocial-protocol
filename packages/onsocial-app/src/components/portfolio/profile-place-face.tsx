'use client';

import { PortfolioIdentity } from '@/components/portfolio/portfolio-identity';
import { PortfolioShellRoot } from '@/components/portfolio/portfolio-shell-root';
import { PortfolioSignalsShell } from '@/components/portfolio/portfolio-signals-shell';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import type { PublicPageConfig, PublicPageStats } from '@/lib/page-data';
import {
  profileSignalsFromFaceSeed,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import { displayName } from '@/lib/profile-display';

const EMPTY_CONFIG: PublicPageConfig = {};

export function ProfilePlaceFace({ seed }: { seed: PublicProfileFaceSeed }) {
  const name = displayName(seed.accountId, seed.displayName || undefined);
  const mood = resolvePortfolioMood(
    seed.moodId ? { mood: { id: seed.moodId } } : EMPTY_CONFIG
  );
  const stats: PublicPageStats = {
    standingCount: seed.standingCount,
    postCount: seed.postCount,
    badgeCount: 0,
    groupCount: 0,
  };
  const drawerMeta: PageDrawerMeta = {
    name,
    joinedAt: null,
    updatedAt: null,
    updatedFields: [],
    postCount: seed.postCount,
    guildCount: 0,
    scarceMintCount: 0,
    daoRoleLabels: [],
    tags: [],
  };
  const signals = profileSignalsFromFaceSeed(seed);

  return (
    <PortfolioShellRoot
      mood={mood}
      pageAccountId={seed.accountId}
      isDao={seed.isDao}
      profileKind={seed.kind}
      committedAvatarMode="standard"
      committedHeroSource="none"
      initialAvatarMode="standard"
      config={EMPTY_CONFIG}
      stats={stats}
      profileName={seed.displayName || null}
      drawerMeta={drawerMeta}
    >
      <PortfolioIdentity
        accountId={seed.accountId}
        profileName={seed.displayName || null}
        bio={seed.bio}
        avatarUrl={seed.avatarUrl}
        mood={mood}
        isDao={seed.isDao}
        profileKind={seed.kind}
        incomingStandingCount={seed.standingCount}
        reusePaintedAvatar
      />
      {seed.isDao ? null : seed.countsKnown ? (
        <PortfolioSignalsShell accountId={seed.accountId} signals={signals} />
      ) : (
        <div
          className="portfolio-signals"
          data-signals-seat="reserved"
          aria-hidden
        />
      )}
    </PortfolioShellRoot>
  );
}
