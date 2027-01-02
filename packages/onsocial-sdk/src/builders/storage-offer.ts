/** Pure payload builders for shared-storage offer actions. */

export function buildAcceptSharedStorageData(poolId: string): Record<
  string,
  { pool_id: string }
> {
  return { 'storage/accept_shared_storage': { pool_id: poolId } };
}

export function buildDeclineSharedStorageData(poolId: string): Record<
  string,
  { pool_id: string }
> {
  return { 'storage/decline_shared_storage': { pool_id: poolId } };
}

export function buildWithdrawSharedStorageOfferData(targetId: string): Record<
  string,
  { target_id: string }
> {
  return {
    'storage/withdraw_shared_storage_offer': { target_id: targetId },
  };
}

export type SponsorPolicy = {
  enabled: boolean;
  dailyRefillBytes: number;
  allowanceMaxBytes: number;
};

function assertSponsorPolicy(args: SponsorPolicy): void {
  if (typeof args.enabled !== 'boolean') {
    throw new Error('enabled must be a boolean');
  }
  if (
    !Number.isSafeInteger(args.dailyRefillBytes) ||
    args.dailyRefillBytes < 0
  ) {
    throw new Error('dailyRefillBytes must be a non-negative safe integer');
  }
  if (
    !Number.isSafeInteger(args.allowanceMaxBytes) ||
    args.allowanceMaxBytes < 0
  ) {
    throw new Error('allowanceMaxBytes must be a non-negative safe integer');
  }
  if (args.enabled && args.allowanceMaxBytes === 0) {
    throw new Error('allowanceMaxBytes must be greater than zero when enabled');
  }
}

export function buildGroupSponsorQuotaSetProposal(
  targetId: string,
  args: SponsorPolicy
): Record<string, unknown> {
  if (!targetId.trim()) {
    throw new Error('targetId is required');
  }
  assertSponsorPolicy(args);
  return {
    update_type: 'group_sponsor_quota_set',
    target_id: targetId,
    enabled: args.enabled,
    daily_refill_bytes: args.dailyRefillBytes,
    allowance_max_bytes: args.allowanceMaxBytes,
  };
}

export function buildGroupSponsorDefaultSetProposal(
  args: SponsorPolicy
): Record<string, unknown> {
  assertSponsorPolicy(args);
  return {
    update_type: 'group_sponsor_default_set',
    enabled: args.enabled,
    daily_refill_bytes: args.dailyRefillBytes,
    allowance_max_bytes: args.allowanceMaxBytes,
  };
}
