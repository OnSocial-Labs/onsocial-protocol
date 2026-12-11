import type { CollectionStatus } from '@/features/scarces/collections-data';

/** Owner setup uses labeled Manage; visitors keep overflow for Drop facts. */
export function collectionOwnerManageTrigger(
  owner: boolean
): 'manage' | 'more' {
  return owner ? 'manage' : 'more';
}

/** Pre-sale allowlist edits open from owner Manage only. */
export function collectionOwnerAllowlistInManage(input: {
  owner: boolean;
  status: CollectionStatus;
}): boolean {
  return input.owner && input.status === 'upcoming';
}
