'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { PortfolioDepthLinks } from '@/components/portfolio/portfolio-depth-links';
import { PortfolioIdentity } from '@/components/portfolio/portfolio-identity';
import { PortfolioLinks } from '@/components/portfolio/portfolio-links';
import { PortfolioShellRoot } from '@/components/portfolio/portfolio-shell-root';
import { PortfolioSignalsShell } from '@/components/portfolio/portfolio-signals-shell';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import type { PublicPageStats } from '@/lib/page-data';
import {
  peekPublicProfileFace,
  profileSignalsFromFaceSeed,
  publicProfileFaceCache,
  publicProfileFaceAboutKnown,
  publicProfileFaceLayoutKnown,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { prefetchProfilePlace } from '@/lib/profile-place-prefetch';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import { displayName } from '@/lib/profile-display';
import { FeedDaoMembershipsProvider } from '@/hooks/use-protocol-dao-memberships';
import {
  peekOwnerPayoutMarks,
  subscribeOwnerPayoutMarks,
} from '@/lib/owner-payout-marks-cache';
import { accountIdsEqual } from '@/lib/account-match';
import { readCollectionView } from '@/features/scarces/collection-view-cache';

export function ProfilePlaceFace({ seed }: { seed: PublicProfileFaceSeed }) {
  useAppCacheKeys(publicProfileFaceCache(), seed.accountId);
  const liveSeed = peekPublicProfileFace(seed.accountId) ?? seed;
  const walletHintAccountId = useKnownWalletAccount();
  const [fillFailed, setFillFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void prefetchProfilePlace(seed.accountId).catch(() => {
      if (!cancelled) setFillFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [seed.accountId]);

  const name = displayName(
    liveSeed.accountId,
    liveSeed.displayName || undefined
  );
  const layoutKnown = publicProfileFaceLayoutKnown(liveSeed);
  const moodKnown = liveSeed.moodId != null;
  const aboutKnown = publicProfileFaceAboutKnown(liveSeed);
  const mood = resolvePortfolioMood(
    moodKnown ? { mood: { id: liveSeed.moodId! } } : {}
  );
  const stats: PublicPageStats = {
    standingCount: liveSeed.standingCount ?? 0,
    postCount: liveSeed.postCount ?? 0,
    badgeCount: 0,
    groupCount: 0,
  };
  const drawerMeta: PageDrawerMeta = {
    name,
    joinedAt: null,
    updatedAt: null,
    updatedFields: [],
    postCount: liveSeed.postCount ?? 0,
    guildCount: 0,
    scarceMintCount: 0,
    daoRoleLabels: [],
    tags: liveSeed.tags ?? [],
  };
  const signals = profileSignalsFromFaceSeed(liveSeed);
  const avatarMode = liveSeed.avatarMode;
  const heroSource = liveSeed.heroSource;
  const ownPage =
    Boolean(walletHintAccountId) &&
    accountIdsEqual(walletHintAccountId!, liveSeed.accountId);
  const subscribeOwnMarks = useCallback(
    (listener: () => void) =>
      ownPage
        ? subscribeOwnerPayoutMarks(liveSeed.accountId, listener)
        : () => {},
    [liveSeed.accountId, ownPage]
  );
  const peekedOwnerPayoutMarks = useSyncExternalStore(
    subscribeOwnMarks,
    () => (ownPage ? (peekOwnerPayoutMarks(liveSeed.accountId) ?? null) : null),
    () => (ownPage ? (peekOwnerPayoutMarks(liveSeed.accountId) ?? null) : null)
  );
  const ownerPayoutMarks = ownPage ? peekedOwnerPayoutMarks : null;
  const layoutFace =
    layoutKnown && avatarMode && heroSource ? { avatarMode, heroSource } : null;
  const pinFace = liveSeed.pinsKnown
    ? {
        ...(liveSeed.songId ? { songId: liveSeed.songId } : {}),
        ...(liveSeed.songStart != null && liveSeed.songStart > 0
          ? { songStart: liveSeed.songStart }
          : {}),
        ...(liveSeed.bookId ? { bookId: liveSeed.bookId } : {}),
      }
    : null;
  const config = {
    ...(moodKnown ? { mood: { id: liveSeed.moodId! } } : {}),
    ...(layoutFace || pinFace
      ? { face: { ...(layoutFace ?? {}), ...(pinFace ?? {}) } }
      : {}),
    linkNotes: liveSeed.linkNotes ?? undefined,
    linkLines: liveSeed.linkLines ?? undefined,
    linkImages: liveSeed.linkImages ?? undefined,
  };

  return (
    <div
      className="profile-place-face"
      data-profile-place-face="true"
      data-profile-place-fill-failed={fillFailed ? 'true' : undefined}
    >
      <FeedDaoMembershipsProvider
        memberships={
          liveSeed.memberships
            ? {
                [liveSeed.accountId.trim().toLowerCase()]: liveSeed.memberships,
              }
            : null
        }
      >
        <PortfolioShellRoot
          mood={mood}
          pageAccountId={liveSeed.accountId}
          isDao={liveSeed.isDao}
          profileKind={liveSeed.kind}
          avatarMedia={liveSeed.avatarMedia}
          bannerMedia={liveSeed.bannerMedia}
          committedAvatarMode={avatarMode ?? 'standard'}
          committedHeroSource={heroSource ?? 'banner'}
          initialAvatarMode={avatarMode ?? 'standard'}
          layoutKnown={layoutKnown}
          moodKnown={moodKnown}
          skipConfigSoftFill
          isCover
          config={config}
          stats={stats}
          profileName={liveSeed.displayName || null}
          drawerMeta={drawerMeta}
          initialSongView={
            liveSeed.songId ? readCollectionView(liveSeed.songId) : null
          }
          initialBookView={
            liveSeed.bookId ? readCollectionView(liveSeed.bookId) : null
          }
          initialSongHoldsCopy={liveSeed.songHoldsCopy}
          initialBookHoldsCopy={liveSeed.bookHoldsCopy}
        >
          <PortfolioIdentity
            accountId={liveSeed.accountId}
            profileName={liveSeed.displayName || null}
            location={liveSeed.location}
            industry={liveSeed.industry}
            bio={liveSeed.bio}
            avatarUrl={liveSeed.avatarUrl}
            mood={mood}
            isDao={liveSeed.isDao}
            profileKind={liveSeed.kind}
            incomingStandingCount={
              liveSeed.countsKnown
                ? (liveSeed.standingCount ?? undefined)
                : undefined
            }
            initialOffers={liveSeed.offers ?? []}
            offersKnown={liveSeed.offersKnown}
            walletHintAccountId={walletHintAccountId}
            ownerPayoutMarks={ownerPayoutMarks}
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
            notes={liveSeed.linkNotes}
            lines={liveSeed.linkLines}
            images={liveSeed.linkImages}
            known={liveSeed.linksKnown}
          />
          <PortfolioDepthLinks
            accountId={liveSeed.accountId}
            aboutBio={liveSeed.about}
            lead={liveSeed.lead}
            tags={liveSeed.tags}
            photoCount={liveSeed.photoCount ?? 0}
            profileKind={liveSeed.kind}
            isDao={liveSeed.isDao}
            aboutKnown={aboutKnown}
            articlePresence={liveSeed.articlePresence}
          />
        </PortfolioShellRoot>
      </FeedDaoMembershipsProvider>
    </div>
  );
}
