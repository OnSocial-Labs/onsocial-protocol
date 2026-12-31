'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import {
  IpfsBlurPreview,
  IpfsImg,
  ipfsImgSrcSet,
  ipfsImgVariantUrl,
} from '@onsocial/ui';
import { PortfolioDaoKindSwitch } from '@/components/portfolio/portfolio-dao-kind-switch';
import { PortfolioIdentityGestures } from '@/components/portfolio/portfolio-identity-gestures';
import { PortfolioDepthLinks } from '@/components/portfolio/portfolio-depth-links';
import { PortfolioFaceBio } from '@/components/portfolio/portfolio-face-bio';
import { PortfolioOffersLine } from '@/components/portfolio/portfolio-offers-line';
import { PortfolioOrgMetaLine } from '@/components/portfolio/portfolio-org-meta-line';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import { usePortfolioProfileSaveCommitForFace } from '@/contexts/portfolio-profile-save-commit-context';
import { ProtocolNameTrailing } from '@/features/protocol/protocol-name-trailing';
import { rememberDaoStandingTarget } from '@/lib/dao-standing-account';
import { isProtocolFacePairDao } from '@/lib/portfolio-dao-entity';
import {
  profileKindFaceLabel,
  profileKindShowsCrafts,
  resolveDisplayProfileKind,
  type JobSearchRow,
  type OfferRecord,
  type ProfileKind,
} from '@onsocial/sdk';
import {
  displayName,
  initials,
  portfolioHandleForMood,
} from '@/lib/profile-display';
import { profileAboutHasMoreThanFace } from '@/lib/profile-bio-face';
import { profileIdentityTopics } from '@/lib/profile-identity-topics';
import type { ResolvedMood } from '@/lib/moods/types';
import {
  peekPublicProfileFace,
  publicProfileFaceCache,
} from '@/lib/public-profile-face-seed';

function portraitKey(url: string | null | undefined): string | null {
  if (!url) return null;
  const cid = /\/ipfs\/([A-Za-z0-9]+)/.exec(url)?.[1];
  return cid ?? url;
}

interface PortfolioIdentityProps {
  accountId: string;
  profileName?: string | null;
  location?: string | null;
  /** User-curated org line next to the building mark. */
  industry?: string | null;
  bio?: string | null;
  /** About essay (`profile/about`) — opens About when set. */
  aboutBio?: string | null;
  /** Full DAO purpose — overflowing face bio opens a hug. */
  fullBio?: string | null;
  /** Quiet About lead (`profile/lead`) — opens About when set. */
  lead?: string | null;
  /** Curated identity topics (`profile/tags`) — person About only. */
  tags?: string[] | null;
  /** About gallery count — opens About even when the face bio is short. */
  photoCount?: number;
  avatarUrl?: string | null;
  mood: ResolvedMood;
  /** DAO org face — square crest + quiet kind chrome. */
  isDao?: boolean;
  /** Optional `profile/kind`. Omit / person is an individual. */
  profileKind?: ProfileKind | null;
  kindLabel?: string | null;
  incomingStandingCount?: number;
  openJobs?: JobSearchRow[];
  /** Standing offers already known with the shell. */
  initialOffers?: OfferRecord[];
  /** Server read succeeded — skip the immediate client refetch. */
  offersKnown?: boolean;
  /** First Writing window. Null when that read failed. */
  articlePresence?: boolean | null;
  /** Protocol pair URL face — SSR both switches to the same kind. */
  pairActiveAccountId?: string | null;
  /** Cookie wallet hint for first HTML — not auth. */
  walletHintAccountId?: string | null;
  /** List already painted this avatar — skip the blur stand-in. */
  reusePaintedAvatar?: boolean;
}

export function PortfolioIdentity({
  accountId,
  profileName,
  location,
  industry = null,
  bio,
  aboutBio = null,
  fullBio = null,
  lead = null,
  tags = null,
  photoCount = 0,
  avatarUrl,
  mood: savedMood,
  isDao = false,
  profileKind = null,
  kindLabel = null,
  incomingStandingCount = 0,
  openJobs = [],
  initialOffers = [],
  offersKnown = false,
  articlePresence = null,
  pairActiveAccountId = null,
  walletHintAccountId = null,
  reusePaintedAvatar = false,
}: PortfolioIdentityProps) {
  const ssrFace = useMemo(
    () => ({
      name: profileName,
      location,
      industry,
      kind: profileKind,
      bio,
      about: aboutBio,
      lead,
      avatarUrl,
      photoCount,
      tags,
    }),
    [
      aboutBio,
      avatarUrl,
      bio,
      industry,
      lead,
      location,
      photoCount,
      profileKind,
      profileName,
      tags,
    ]
  );
  const face = usePortfolioProfileSaveCommitForFace(accountId, ssrFace);
  const moodPreview = usePortfolioMoodPreviewOptional();
  const mood = moodPreview?.effectiveMood ?? savedMood;
  const displayKind = resolveDisplayProfileKind(
    face.kind ?? profileKind,
    isDao
  );
  const profileKindLabel = profileKindFaceLabel(displayKind);

  const titleLabel = displayName(accountId, face.name ?? undefined);
  const summary = face.bio?.trim() || '';
  const locationLabel = face.location?.trim() || null;
  const tagCount = profileKindShowsCrafts(displayKind)
    ? profileIdentityTopics(face.tags).length
    : 0;
  const showAbout = profileAboutHasMoreThanFace({
    aboutText: face.about,
    leadText: face.lead,
    photoCount: face.photoCount ?? photoCount,
    tagCount,
  });
  const handleLabel = portfolioHandleForMood(accountId, mood.id);
  const avatarSrcSet = ipfsImgSrcSet(face.avatarUrl, [128, 384]);
  const listAvatarSrc = ipfsImgVariantUrl(face.avatarUrl, 128);
  const faceCacheStamp = useAppCacheKeys(
    publicProfileFaceCache(),
    accountId.trim().toLowerCase()
  );
  const reuseAvatar =
    reusePaintedAvatar ||
    (faceCacheStamp !== '' &&
      Boolean(peekPublicProfileFace(accountId)?.avatarUrl));
  const avatarBlurPreview = !reuseAvatar && Boolean(listAvatarSrc);
  const portrait = portraitKey(face.avatarUrl);
  const [shownPortrait, setShownPortrait] = useState<string | null>(null);
  const avatarReady = portrait != null && shownPortrait === portrait;
  const paintedAvatarSrc =
    reuseAvatar && !avatarReady && listAvatarSrc
      ? listAvatarSrc
      : face.avatarUrl;
  const markAvatarReady = () => {
    if (portrait && shownPortrait !== portrait) setShownPortrait(portrait);
  };

  useEffect(() => {
    if (!isDao) return;
    rememberDaoStandingTarget(accountId);
  }, [accountId, isDao]);

  return (
    <section className="portfolio-identity" data-profile-kind={displayKind}>
      {face.avatarUrl ? (
        <span
          className={
            avatarBlurPreview
              ? 'portfolio-avatar has-blur-preview'
              : 'portfolio-avatar'
          }
        >
          {avatarBlurPreview && !avatarReady ? (
            <IpfsBlurPreview src={face.avatarUrl} />
          ) : null}
          <IpfsImg
            ref={(node) => {
              if (node?.complete && node.naturalWidth > 0) markAvatarReady();
            }}
            alt={titleLabel}
            className={
              avatarReady
                ? 'portfolio-avatar-img is-resolved'
                : 'portfolio-avatar-img'
            }
            src={paintedAvatarSrc ?? face.avatarUrl}
            srcSet={reuseAvatar && !avatarReady ? undefined : avatarSrcSet}
            sizes={avatarSrcSet ? '104px' : undefined}
            decoding="async"
            onLoad={markAvatarReady}
            onError={markAvatarReady}
          />
        </span>
      ) : (
        <div className="portfolio-avatar portfolio-avatar-fallback">
          {initials(titleLabel)}
        </div>
      )}

      <div className="portfolio-identity-copy">
        {displayKind !== 'org' && isDao && isProtocolFacePairDao(accountId) ? (
          <PortfolioDaoKindSwitch
            accountId={accountId}
            pairActiveAccountId={pairActiveAccountId}
          />
        ) : displayKind !== 'org' && isDao && kindLabel ? (
          <p className="portfolio-entity-kind">{kindLabel}</p>
        ) : displayKind === 'dao' && profileKindLabel ? (
          <p className="portfolio-entity-kind">{profileKindLabel}</p>
        ) : null}
        <div className="portfolio-name-row">
          <h1 className="portfolio-name">{titleLabel}</h1>
          {isDao ? (
            <ProtocolNameTrailing accountId={accountId} isDao={isDao} />
          ) : null}
        </div>
        <p className="portfolio-handle-row">
          <span className="portfolio-handle">{handleLabel}</span>
          {!isDao ? (
            <span className="portfolio-handle-marks">
              <ProtocolNameTrailing accountId={accountId} isDao={false} />
            </span>
          ) : null}
        </p>
        {displayKind === 'org' ? (
          <PortfolioOrgMetaLine
            accountId={accountId}
            orgName={titleLabel}
            industry={face.industry}
            location={locationLabel}
            initialJobs={openJobs}
            initialOffers={initialOffers}
            offersKnown={offersKnown}
          />
        ) : displayKind === 'dao' ? (
          <PortfolioOrgMetaLine
            accountId={accountId}
            orgName={titleLabel}
            industry={face.industry}
            location={locationLabel}
            showHiring={false}
            showOffers={false}
            emptyIndustryLabel={null}
            kindLine="dao"
          />
        ) : (
          <PortfolioOffersLine
            accountId={accountId}
            profileName={titleLabel}
            locationLabel={locationLabel}
            kind="person"
            initialOffers={initialOffers}
            offersKnown={offersKnown}
          />
        )}
        {summary ? (
          <PortfolioFaceBio
            text={summary}
            fullText={isDao ? fullBio : null}
            title={titleLabel}
            moodId={mood.id}
          />
        ) : null}
        <PortfolioDepthLinks
          accountId={accountId}
          showAbout={showAbout}
          articlePresence={articlePresence}
        />
        <PortfolioIdentityGestures
          pageAccountId={accountId}
          profileName={face.name ?? profileName}
          bio={bio}
          avatarUrl={avatarUrl}
          mood={mood}
          isDao={isDao}
          incomingStandingCount={incomingStandingCount}
          walletHintAccountId={walletHintAccountId}
        />
      </div>
    </section>
  );
}
