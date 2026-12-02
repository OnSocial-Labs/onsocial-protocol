import type { ProtocolGovernanceEligibility } from '@/features/protocol/protocol-eligibility';
import { accountIdsEqual } from '@/lib/account-match';
import { isHeuristicDaoAccountId } from '@/lib/enrich-standing-with-dao';

/** Propose context when the hub owner is a DAO the viewer can Call on. */
export type HubDaoOwnerPropose = {
  daoAccountId: string;
  eligibility: ProtocolGovernanceEligibility | null;
  eligibilityLoading: boolean;
};

/** Owner account looks like a Sputnik / protocol DAO face. */
export function hubOwnerIsDaoAccount(ownerId: string): boolean {
  return isHeuristicDaoAccountId(ownerId);
}

/**
 * Council Call path for DAO-owned hubs — not the wallet owner path.
 * Wallet owner (`viewer === ownerId`) keeps immediate scarces sign.
 */
export function viewerCanProposeAsHubDaoOwner(opts: {
  ownerId: string;
  viewerAccountId: string | null | undefined;
  canProposeCall: boolean;
}): boolean {
  if (!opts.canProposeCall) return false;
  const viewer = opts.viewerAccountId?.trim();
  if (!viewer) return false;
  if (accountIdsEqual(viewer, opts.ownerId)) return false;
  return hubOwnerIsDaoAccount(opts.ownerId);
}
