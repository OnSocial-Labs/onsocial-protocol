'use client';

import { useLayoutEffect, useRef } from 'react';
import Link from 'next/link';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import { daoPath } from '@/lib/app-routes';
import {
  isProtocolGovernanceFace,
  type ProtocolFaceDaoKind,
} from '@/lib/portfolio-dao-entity';
import {
  useProtocolFacePairActiveAccount,
  useProtocolFacePairRegisterTrack,
  useProtocolFacePairSelect,
} from '@/components/portfolio/protocol-face-pair';

/**
 * Kind-line Governance ↔ Treasury switch — same identity stack as avatar
 * and name. One Link markup for SSR + hydrate (RSC children of the pair do
 * not see select context on the server). Soft-slide when the pair provides
 * select; otherwise the Link navigates.
 */
export function PortfolioDaoKindSwitch({
  accountId,
  /** URL face on first paint — keeps both switches hydrated to the same kind. */
  pairActiveAccountId = null,
}: {
  accountId: string;
  pairActiveAccountId?: string | null;
}) {
  const selectKind = useProtocolFacePairSelect();
  const activePairAccount = useProtocolFacePairActiveAccount();
  const registerTrack = useProtocolFacePairRegisterTrack();
  const trackRef = useRef<HTMLParagraphElement | null>(null);
  const settledGovernance = isProtocolGovernanceFace(
    activePairAccount ?? pairActiveAccountId ?? accountId
  );

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || !registerTrack) return;
    return registerTrack(track);
  }, [registerTrack]);

  const softSelect = (kind: ProtocolFaceDaoKind) => {
    if (!selectKind) return false;
    selectKind(kind);
    return true;
  };

  return (
    <p
      ref={trackRef}
      className="portfolio-entity-kind portfolio-entity-kind-switch protocol-face-pair-switch"
      role="tablist"
      aria-label="Protocol DAO"
      onKeyDown={(event) => {
        if (!selectKind) return;
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
          return;
        }
        event.preventDefault();
        selectKind(event.key === 'ArrowRight' ? 'treasury' : 'governance');
      }}
    >
      <span className="protocol-face-pair-thumb" aria-hidden />
      <Link
        href={daoPath(GOVERNANCE_DAO_ACCOUNT)}
        role="tab"
        data-kind="governance"
        aria-selected={settledGovernance}
        aria-controls="protocol-face-governance"
        tabIndex={settledGovernance ? 0 : -1}
        className={`portfolio-entity-kind-option${settledGovernance ? ' is-active' : ''}`}
        scroll={false}
        onClick={(event) => {
          if (softSelect('governance')) event.preventDefault();
        }}
      >
        Governance
      </Link>
      <Link
        href={daoPath(TREASURY_DAO_ACCOUNT)}
        role="tab"
        data-kind="treasury"
        aria-selected={!settledGovernance}
        aria-controls="protocol-face-treasury"
        tabIndex={!settledGovernance ? 0 : -1}
        className={`portfolio-entity-kind-option${!settledGovernance ? ' is-active' : ''}`}
        scroll={false}
        onClick={(event) => {
          if (softSelect('treasury')) event.preventDefault();
        }}
      >
        Treasury
      </Link>
    </p>
  );
}
