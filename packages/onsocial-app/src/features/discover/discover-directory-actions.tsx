'use client';

import { useEffect, useRef, useState } from 'react';
import type { JobSearchRow, OfferRecord } from '@onsocial/sdk';
import {
  OsSheetAction,
  OsSheetActions,
  standingIdentityLabel,
} from '@onsocial/ui';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import {
  fetchAccountJobs,
  JOBS_CHANGED_EVENT,
  openJobsFrom,
} from '@/lib/profile-jobs';
import { fetchAccountOffers, OFFERS_CHANGED_EVENT } from '@/lib/profile-offers';
import { osRowActionClassName } from '@/lib/os-row-action';
import { discoverDirectoryActionVisibility } from '@/features/discover/discover-directory-action-visibility';
import { DiscoverDirectoryDrawers } from '@/features/discover/discover-directory-drawers';

/**
 * See offers on the Offers face, See hiring on the Hiring face.
 * Open the drawer on press (no row dots). Prefetch warms cache; the sheet
 * shows a list skeleton until rows arrive.
 */
export function DiscoverDirectoryActions({
  account,
  face,
}: {
  account: ProfileListAccount;
  face: 'offers' | 'hiring';
}) {
  const { accountId: viewerId, isConnected } = useAppWallet();
  const visibility = discoverDirectoryActionVisibility(account, face);
  const profileName = standingIdentityLabel(
    account.accountId,
    account.name
  ).label;
  const isOwner =
    isConnected &&
    Boolean(viewerId) &&
    accountIdsEqual(viewerId!, account.accountId);
  const alive = useRef(true);
  const offersFetchedRef = useRef(false);
  const jobsFetchedRef = useRef(false);
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [jobs, setJobs] = useState<JobSearchRow[]>([]);
  const [offersOpen, setOffersOpen] = useState(false);
  const [hiringOpen, setHiringOpen] = useState(false);
  const [offersBodyLoading, setOffersBodyLoading] = useState(false);
  const [jobsBodyLoading, setJobsBodyLoading] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    offersFetchedRef.current = false;
    jobsFetchedRef.current = false;
    setOffers([]);
    setJobs([]);
  }, [account.accountId]);

  useEffect(() => {
    if (!visibility.offers) return;
    const controller = new AbortController();
    void fetchAccountOffers(account.accountId, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setOffers(next);
          offersFetchedRef.current = true;
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [account.accountId, visibility.offers]);

  useEffect(() => {
    if (!visibility.hiring) return;
    const controller = new AbortController();
    void fetchAccountJobs(account.accountId, {
      includeClosed: isOwner,
      signal: controller.signal,
    })
      .then((rows) => {
        if (!controller.signal.aborted) {
          setJobs(openJobsFrom(rows));
          jobsFetchedRef.current = true;
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [account.accountId, isOwner, visibility.hiring]);

  useEffect(() => {
    const onOffers = (event: Event) => {
      const detail = (event as CustomEvent<{ accountId?: string }>).detail;
      if (
        detail?.accountId &&
        !accountIdsEqual(detail.accountId, account.accountId)
      ) {
        return;
      }
      void fetchAccountOffers(account.accountId).then((next) => {
        if (alive.current) {
          setOffers(next);
          offersFetchedRef.current = true;
        }
      });
    };
    const onJobs = (event: Event) => {
      const detail = (event as CustomEvent<{ accountId?: string }>).detail;
      if (
        detail?.accountId &&
        !accountIdsEqual(detail.accountId, account.accountId)
      ) {
        return;
      }
      void fetchAccountJobs(account.accountId, { includeClosed: isOwner }).then(
        (rows) => {
          if (alive.current) {
            setJobs(openJobsFrom(rows));
            jobsFetchedRef.current = true;
          }
        }
      );
    };
    window.addEventListener(OFFERS_CHANGED_EVENT, onOffers);
    window.addEventListener(JOBS_CHANGED_EVENT, onJobs);
    return () => {
      window.removeEventListener(OFFERS_CHANGED_EVENT, onOffers);
      window.removeEventListener(JOBS_CHANGED_EVENT, onJobs);
    };
  }, [account.accountId, isOwner]);

  const openOffers = () => {
    if (offersOpen) return;
    setOffersOpen(true);
    if (offersFetchedRef.current) {
      if (!isOwner && offers.length === 0) setOffersOpen(false);
      return;
    }
    setOffersBodyLoading(true);
    void fetchAccountOffers(account.accountId)
      .then((next) => {
        if (!alive.current) return;
        setOffers(next);
        offersFetchedRef.current = true;
        if (!isOwner && next.length === 0) setOffersOpen(false);
      })
      .catch(() => {
        if (!alive.current) return;
        if (!isOwner) setOffersOpen(false);
      })
      .finally(() => {
        if (alive.current) setOffersBodyLoading(false);
      });
  };

  const openHiring = () => {
    if (hiringOpen) return;
    setHiringOpen(true);
    if (jobsFetchedRef.current) {
      if (!isOwner && jobs.length === 0) setHiringOpen(false);
      return;
    }
    setJobsBodyLoading(true);
    void fetchAccountJobs(account.accountId, { includeClosed: isOwner })
      .then((rows) => {
        const next = openJobsFrom(rows);
        if (!alive.current) return;
        setJobs(next);
        jobsFetchedRef.current = true;
        if (!isOwner && next.length === 0) setHiringOpen(false);
      })
      .catch(() => {
        if (!alive.current) return;
        if (!isOwner) setHiringOpen(false);
      })
      .finally(() => {
        if (alive.current) setJobsBodyLoading(false);
      });
  };

  if (!visibility.offers && !visibility.hiring) return null;

  return (
    <>
      <div className="discover-directory-actions">
        {visibility.offers ? (
          <OsSheetActions
            className={osRowActionClassName}
            layout="row-compact"
            tone="frosted-primary"
            size="sm"
            borderless
          >
            <OsSheetAction
              type="button"
              variant="primary"
              ready
              aria-haspopup="dialog"
              aria-expanded={offersOpen}
              aria-label={`See offers from ${profileName}`}
              onClick={openOffers}
            >
              See offers
            </OsSheetAction>
          </OsSheetActions>
        ) : null}
        {visibility.hiring ? (
          <OsSheetActions
            className={osRowActionClassName}
            layout="row-compact"
            tone="frosted-primary"
            size="sm"
            borderless
          >
            <OsSheetAction
              type="button"
              variant="primary"
              ready
              aria-haspopup="dialog"
              aria-expanded={hiringOpen}
              aria-label={`See hiring at ${profileName}`}
              onClick={openHiring}
            >
              See hiring
            </OsSheetAction>
          </OsSheetActions>
        ) : null}
      </div>
      <DiscoverDirectoryDrawers
        accountId={account.accountId}
        profileName={profileName}
        kind={account.kind ?? null}
        offersOpen={offersOpen}
        hiringOpen={hiringOpen}
        offers={offers}
        jobs={jobs}
        offersBodyLoading={offersBodyLoading}
        jobsBodyLoading={jobsBodyLoading}
        avatarUrl={account.avatarUrl}
        onOffersOpenChange={setOffersOpen}
        onHiringOpenChange={setHiringOpen}
        isOwner={isOwner}
      />
    </>
  );
}