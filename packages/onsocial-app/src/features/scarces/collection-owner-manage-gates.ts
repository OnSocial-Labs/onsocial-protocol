import type { CollectionStatus } from '@/features/scarces/collections-data';

/** Owner: gear → manage drawer. Visitor: info → Drop facts (no overflow hop). */
export function collectionOwnerManageTrigger(
  owner: boolean
): 'settings' | 'facts' {
  return owner ? 'settings' : 'facts';
}

/** Pre-sale allowlist edits open from owner Manage only. */
export function collectionOwnerAllowlistInManage(input: {
  owner: boolean;
  status: CollectionStatus;
}): boolean {
  return input.owner && input.status === 'upcoming';
}
