'use client';

import { useCallback, useEffect, useState } from 'react';
import { FireFillIcon, GiftFillIcon } from '@onsocial/ui';
import { GestureSlotHold } from '@/components/portfolio/portfolio-gesture-slot-hold';
import { PortfolioSupportCollectInfoSheet } from '@/components/portfolio/portfolio-support-collect-info-sheet';
import { BOOST_CLAIM_DUST_YOCTO } from '@/features/boost/boost-position';
import { useBoostPosition } from '@/features/boost/use-boost-position';
import {
  DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT,
  requestDaoBoostOpen,
  requestDaoClaimConfirm,
  type DaoClaimableSupportInvalidateDetail,
} from '@/features/protocol/dao-council-face-actions';
import { formatSocialCompact } from '@/lib/format-social-balance';
import { daoBoostProposeAllowed } from '@/lib/portfolio-dao-entity';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';

/**
 * DAO council face — Gift · Boost in the same payout-mark chrome as a person
 * owner. Gift opens support history (Propose claim); Boost opens the DAO
 * Boost drawer hosted by org chrome. Boost is hidden on Governance / Treasury.
 */
export function PortfolioDaoCouncilMarks({
  daoAccountId,
}: {
  daoAccountId: string;
}) {
  const allowBoost = daoBoostProposeAllowed(daoAccountId);
  const [claimableYocto, setClaimableYocto] = useState<bigint | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const boost = useBoostPosition(daoAccountId);

  const refreshSupport = useCallback(
    async (options: { fresh?: boolean } = {}) => {
      try {
        const next = await fetchProfileSupportBalanceYocto(
          daoAccountId,
          options
        );
        setClaimableYocto(next);
      } catch {
        setClaimableYocto(0n);
      }
    },
    [daoAccountId]
  );

  useEffect(() => {
    setClaimableYocto(null);
    void refreshSupport({ fresh: true });
  }, [refreshSupport]);

  useEffect(() => {
    const onInvalidate = (event: Event) => {
      const detail = (event as CustomEvent<DaoClaimableSupportInvalidateDetail>)
        .detail;
      if (
        detail?.daoAccountId?.trim().toLowerCase() !==
        daoAccountId.trim().toLowerCase()
      ) {
        return;
      }
      void refreshSupport({ fresh: true });
    };
    window.addEventListener(DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT, onInvalidate);
    return () => {
      window.removeEventListener(
        DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT,
        onInvalidate
      );
    };
  }, [daoAccountId, refreshSupport]);

  const showSupport = claimableYocto != null && claimableYocto > 0n;
  const marksReady =
    claimableYocto != null && (!allowBoost || boost.loaded);
  const supportLabel = showSupport
    ? formatSocialCompact(claimableYocto!.toString())
    : '';
  const boostLabel =
    allowBoost && boost.hasPosition
      ? formatSocialCompact(boost.lockedYocto)
      : '';
  const boostActionable =
    allowBoost &&
    boost.hasPosition &&
    (boost.canUnlock || boost.claimableYocto >= BOOST_CLAIM_DUST_YOCTO);

  if (marksReady && !showSupport && !allowBoost) {
    return null;
  }

  return (
    <>
      <div className="portfolio-identity-gestures">
        {!marksReady ? (
          <GestureSlotHold bare label="Loading payouts" />
        ) : (
          <div
            className="portfolio-identity-gesture-row"
            role="group"
            aria-label={
              allowBoost ? 'DAO support and Boost' : 'DAO support'
            }
          >
            {showSupport ? (
              <button
                type="button"
                className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
                onClick={() => setSupportOpen(true)}
                aria-label={`${supportLabel} SOCIAL unclaimed support`}
              >
                <span
                  className="signal-group signal-group-reputation"
                  aria-hidden
                >
                  <span className="portfolio-payout-mark-icon portfolio-payout-mark-icon--nudge">
                    <GiftFillIcon className="portfolio-payout-mark-svg" />
                  </span>
                </span>
                <span className="portfolio-payout-mark-amount">
                  {supportLabel}
                </span>
              </button>
            ) : null}

            {showSupport && allowBoost ? (
              <span className="portfolio-identity-gesture-sep" aria-hidden>
                ·
              </span>
            ) : null}

            {allowBoost ? (
              <button
                type="button"
                className="portfolio-identity-gesture os-disabled-ink portfolio-identity-gesture--payout group"
                onClick={() => requestDaoBoostOpen(daoAccountId)}
                aria-label={
                  boost.status === 'error'
                    ? 'Boost'
                    : boost.hasPosition
                      ? `${boostLabel} SOCIAL boosting — manage`
                      : 'Boost — lock treasury SOCIAL'
                }
              >
                <span className="signal-group signal-group-standing" aria-hidden>
                  <span
                    className={`portfolio-payout-mark-icon portfolio-payout-mark-icon--boost${
                      boostActionable
                        ? ' portfolio-payout-mark-icon--nudge'
                        : ''
                    }`}
                  >
                    <FireFillIcon className="portfolio-payout-mark-svg" />
                  </span>
                </span>
                {boostLabel ? (
                  <span className="portfolio-payout-mark-amount">
                    {boostLabel}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        )}
      </div>

      {showSupport ? (
        <PortfolioSupportCollectInfoSheet
          open={supportOpen}
          accountId={daoAccountId}
          claimableLabel={supportLabel}
          collectLabel="Propose claim"
          collectPendingLabel="Opening…"
          onCollect={() => {
            setSupportOpen(false);
            requestDaoClaimConfirm(daoAccountId, claimableYocto ?? undefined);
          }}
          onOpenChange={setSupportOpen}
        />
      ) : null}
    </>
  );
}
