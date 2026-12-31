'use client';

import { useRouter } from 'next/navigation';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import type { HubDaoOwnerPropose } from '@/features/scarces/hub-dao-owner';
import { daoPortfolioPath } from '@/lib/app-routes';
import { openProfilePlace } from '@/lib/profile-place-open';

/**
 * Hug confirm before a DAO Call that mutates a DAO-owned hub — same bond /
 * stake chrome as create hub / mood / Boost.
 */
export function HubDaoProposeConfirmSheet({
  open,
  title,
  body,
  daoPropose,
  pending = false,
  onDiscard,
  onPropose,
}: {
  open: boolean;
  title: string;
  body: string;
  daoPropose: HubDaoOwnerPropose;
  pending?: boolean;
  onDiscard: () => void;
  onPropose: () => void;
}) {
  const router = useRouter();
  return (
    <DaoProposeConfirmSheet
      open={open}
      title={title}
      body={body}
      eligibility={daoPropose.eligibility}
      eligibilityLoading={daoPropose.eligibilityLoading}
      pending={pending}
      proposeLabel="Propose"
      onDiscard={onDiscard}
      onPropose={onPropose}
      onStake={() => {
        onDiscard();
        openProfilePlace(router, daoPortfolioPath(daoPropose.daoAccountId));
      }}
    />
  );
}

export function landHubDaoProposed(
  router: { push: (href: string) => void },
  daoAccountId: string,
  proposalId: number | null
) {
  openProfilePlace(
    router,
    daoPortfolioPath(daoAccountId, {
      proposal: proposalId,
    })
  );
}
