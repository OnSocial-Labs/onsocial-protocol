'use client';

import Link from 'next/link';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import { daoPath } from '@/lib/app-routes';
import { isProtocolGovernanceFace } from '@/lib/portfolio-dao-entity';
import {
  useProtocolFacePairActiveAccount,
  useProtocolFacePairSelect,
} from '@/components/portfolio/protocol-face-pair';

/**
 * Kind-line Governance ↔ Treasury switch — same identity stack as avatar
 * and name. Inside the pair, buttons soft-slide faces; alone, links navigate.
 */
export function PortfolioDaoKindSwitch({ accountId }: { accountId: string }) {
  const selectKind = useProtocolFacePairSelect();
  const activePairAccount = useProtocolFacePairActiveAccount();
  const settledGovernance =
    activePairAccount != null
      ? isProtocolGovernanceFace(activePairAccount)
      : isProtocolGovernanceFace(accountId);

  if (selectKind) {
    return (
      <p
        className="portfolio-entity-kind portfolio-entity-kind-switch protocol-face-pair-switch"
        role="tablist"
        aria-label="Protocol DAO"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
            return;
          }
          event.preventDefault();
          selectKind(event.key === 'ArrowRight' ? 'treasury' : 'governance');
        }}
      >
        <span className="protocol-face-pair-thumb" aria-hidden />
        <button
          type="button"
          role="tab"
          data-kind="governance"
          aria-selected={settledGovernance}
          aria-controls="protocol-face-governance"
          tabIndex={settledGovernance ? 0 : -1}
          className={`portfolio-entity-kind-option${settledGovernance ? ' is-active' : ''}`}
          onClick={() => selectKind('governance')}
        >
          Governance
        </button>
        <button
          type="button"
          role="tab"
          data-kind="treasury"
          aria-selected={!settledGovernance}
          aria-controls="protocol-face-treasury"
          tabIndex={!settledGovernance ? 0 : -1}
          className={`portfolio-entity-kind-option${!settledGovernance ? ' is-active' : ''}`}
          onClick={() => selectKind('treasury')}
        >
          Treasury
        </button>
      </p>
    );
  }

  return (
    <p
      className="portfolio-entity-kind portfolio-entity-kind-switch"
      role="tablist"
      aria-label="Protocol DAO"
    >
      <Link
        href={daoPath(GOVERNANCE_DAO_ACCOUNT)}
        role="tab"
        aria-selected={settledGovernance}
        className={`portfolio-entity-kind-option${settledGovernance ? ' is-active' : ''}`}
        scroll={false}
      >
        Governance
      </Link>
      <Link
        href={daoPath(TREASURY_DAO_ACCOUNT)}
        role="tab"
        aria-selected={!settledGovernance}
        className={`portfolio-entity-kind-option${!settledGovernance ? ' is-active' : ''}`}
        scroll={false}
      >
        Treasury
      </Link>
    </p>
  );
}
