'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  getProtocolGovernanceEligibility,
  type ProtocolGovernanceEligibility,
} from '@/features/protocol/protocol-eligibility';
import {
  hubOwnerIsDaoAccount,
  viewerCanProposeAsHubDaoOwner,
  type HubDaoOwnerPropose,
} from '@/features/scarces/hub-dao-owner';
import { accountIdsEqual } from '@/lib/account-match';

/**
 * Soft eligibility for DAO-owned hub manage — only fetches when the owner
 * looks like a DAO and the viewer is not the wallet owner.
 */
export function useHubDaoOwnerPropose(
  ownerId: string | null | undefined,
  viewerAccountId: string | null | undefined
): {
  canProposeAsOwner: boolean;
  propose: HubDaoOwnerPropose | null;
  loading: boolean;
} {
  const owner = ownerId?.trim() || '';
  const viewer = viewerAccountId?.trim() || '';
  const shouldProbe =
    Boolean(owner) &&
    Boolean(viewer) &&
    hubOwnerIsDaoAccount(owner) &&
    !accountIdsEqual(viewer, owner);

  const [eligibility, setEligibility] =
    useState<ProtocolGovernanceEligibility | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!shouldProbe) {
      queueMicrotask(() => {
        setEligibility(null);
        setLoading(false);
      });
      return;
    }
    let cancelled = false;
    queueMicrotask(() => setLoading(true));
    void getProtocolGovernanceEligibility(viewer, owner)
      .then((next) => {
        if (cancelled) return;
        setEligibility(next);
      })
      .catch(() => {
        if (cancelled) return;
        setEligibility(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [owner, shouldProbe, viewer]);

  const canProposeAsOwner = viewerCanProposeAsHubDaoOwner({
    ownerId: owner,
    viewerAccountId: viewer,
    canProposeCall: Boolean(eligibility?.canProposeCall),
  });

  const propose = useMemo((): HubDaoOwnerPropose | null => {
    if (!canProposeAsOwner || !owner) return null;
    return {
      daoAccountId: owner,
      eligibility,
      eligibilityLoading: loading && !eligibility,
    };
  }, [canProposeAsOwner, eligibility, loading, owner]);

  return { canProposeAsOwner, propose, loading };
}
