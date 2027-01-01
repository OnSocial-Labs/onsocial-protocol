'use client';

import { useMemo } from 'react';
import {
  profileKindShowsCrafts,
  resolveDisplayProfileKind,
  type ProfileKind,
} from '@onsocial/sdk';
import { PortfolioAboutLink } from '@/components/portfolio/portfolio-about-link';
import { PortfolioWritingAnchor } from '@/components/portfolio/portfolio-writing-link';
import { usePortfolioProfileSaveCommitForFace } from '@/contexts/portfolio-profile-save-commit-context';
import { writingArticlesAttr } from '@/lib/article-post-payload';
import { profileAboutHasMoreThanFace } from '@/lib/profile-bio-face';
import { profileIdentityTopics } from '@/lib/profile-identity-topics';

/**
 * Face depth doors — one quiet line: About · Writing.
 * Positioned below signals and links so optional presence never shifts
 * identity, gestures, or counts, and renders nothing when both doors are absent.
 */
export function PortfolioDepthLinks({
  accountId,
  showAbout: showAboutProp,
  aboutBio = null,
  lead = null,
  tags = null,
  photoCount = 0,
  profileKind = null,
  isDao = false,
  articlePresence,
  aboutKnown = true,
}: {
  accountId: string;
  /** Direct override when the caller already computed About presence. */
  showAbout?: boolean;
  aboutBio?: string | null;
  lead?: string | null;
  tags?: string[] | null;
  photoCount?: number;
  profileKind?: ProfileKind | null;
  isDao?: boolean;
  /** Server window. Null while the article read is unknown. */
  articlePresence: boolean | null;
  aboutKnown?: boolean;
}) {
  const ssrFace = useMemo(
    () => ({
      kind: profileKind,
      about: aboutBio,
      lead,
      photoCount,
      tags,
    }),
    [aboutBio, lead, photoCount, profileKind, tags]
  );
  const face = usePortfolioProfileSaveCommitForFace(accountId, ssrFace);
  const displayKind = resolveDisplayProfileKind(
    face.kind ?? profileKind,
    isDao
  );
  const tagCount = profileKindShowsCrafts(displayKind)
    ? profileIdentityTopics(face.tags).length
    : 0;
  const showAbout =
    showAboutProp !== undefined
      ? showAboutProp
      : aboutKnown &&
        profileAboutHasMoreThanFace({
          aboutText: face.about,
          leadText: face.lead,
          photoCount: face.photoCount ?? photoCount,
          tagCount,
        });

  const articles = writingArticlesAttr(articlePresence);
  const showWriting = articles === 'true';

  if (!showAbout && !showWriting) return null;

  return (
    <nav
      className="portfolio-depth-links"
      data-articles={articles}
      aria-label="More"
    >
      {showAbout ? <PortfolioAboutLink accountId={accountId} /> : null}
      {showAbout && showWriting ? <DepthSep /> : null}
      {showWriting ? <PortfolioWritingAnchor accountId={accountId} /> : null}
    </nav>
  );
}

function DepthSep() {
  return (
    <span className="portfolio-depth-sep" aria-hidden>
      ·
    </span>
  );
}
