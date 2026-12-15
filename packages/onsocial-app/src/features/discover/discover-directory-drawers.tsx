'use client';

import { useEffect, useState } from 'react';
import type { JobSearchRow, OfferRecord, ProfileKind } from '@onsocial/sdk';
import { ProfileJobsEditor } from '@/components/profile/profile-jobs-editor';
import { ProfileOffersEditor } from '@/components/profile/profile-offers-editor';
import { PortfolioHiringSheet } from '@/components/portfolio/portfolio-hiring-sheet';
import { PortfolioOffersSheet } from '@/components/portfolio/portfolio-offer-sheet';
import { SHEET_Z } from '@/lib/sheet-z';

/**
 * Same drawers as the profile meta line. Visitors get the offer and hiring
 * sheets. The owner gets the editors, with the visitor sheet as preview.
 */
export function DiscoverDirectoryDrawers({
  accountId,
  profileName,
  kind,
  offersOpen,
  hiringOpen,
  offers,
  jobs,
  offersBodyLoading = false,
  jobsBodyLoading = false,
  avatarUrl = null,
  onOffersOpenChange,
  onHiringOpenChange,
  isOwner,
}: {
  accountId: string;
  profileName: string;
  kind: ProfileKind | null;
  offersOpen: boolean;
  hiringOpen: boolean;
  offers: OfferRecord[];
  jobs: JobSearchRow[];
  offersBodyLoading?: boolean;
  jobsBodyLoading?: boolean;
  avatarUrl?: string | null;
  onOffersOpenChange: (open: boolean) => void;
  onHiringOpenChange: (open: boolean) => void;
  isOwner: boolean;
}) {
  const [offersPreview, setOffersPreview] = useState(false);
  const [hiringPreview, setHiringPreview] = useState(false);

  useEffect(() => {
    if (!offersOpen) setOffersPreview(false);
  }, [offersOpen]);
  useEffect(() => {
    if (!hiringOpen) setHiringPreview(false);
  }, [hiringOpen]);

  return (
    <>
      {isOwner ? (
        <>
          <ProfileOffersEditor
            accountId={accountId}
            kind={kind}
            sheetOnly
            open={offersOpen}
            onOpenChange={onOffersOpenChange}
            onPreviewVisitors={
              offersBodyLoading || offers.length > 0
                ? () => setOffersPreview(true)
                : undefined
            }
          />
          <PortfolioOffersSheet
            open={offersPreview}
            onClose={() => setOffersPreview(false)}
            offers={offers}
            bodyLoading={offersBodyLoading}
            profileName={profileName}
            pageAccountId={accountId}
            avatarUrl={avatarUrl}
            zIndex={SHEET_Z.overlayNested}
          />
          <ProfileJobsEditor
            accountId={accountId}
            sheetOnly
            open={hiringOpen}
            onOpenChange={onHiringOpenChange}
            onPreviewVisitors={
              jobsBodyLoading || jobs.length > 0
                ? () => setHiringPreview(true)
                : undefined
            }
          />
          <PortfolioHiringSheet
            open={hiringPreview}
            onClose={() => setHiringPreview(false)}
            orgName={profileName}
            jobs={jobs}
            bodyLoading={jobsBodyLoading}
            zIndex={SHEET_Z.overlayNested}
          />
        </>
      ) : (
        <>
          <PortfolioOffersSheet
            open={offersOpen}
            onClose={() => onOffersOpenChange(false)}
            offers={offers}
            bodyLoading={offersBodyLoading}
            profileName={profileName}
            pageAccountId={accountId}
            avatarUrl={avatarUrl}
          />
          <PortfolioHiringSheet
            open={hiringOpen}
            onClose={() => onHiringOpenChange(false)}
            orgName={profileName}
            jobs={jobs}
            bodyLoading={jobsBodyLoading}
          />
        </>
      )}
    </>
  );
}
