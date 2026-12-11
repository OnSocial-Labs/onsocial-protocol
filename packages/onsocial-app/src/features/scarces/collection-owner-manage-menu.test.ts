import { describe, expect, it } from 'vitest';
import {
  collectionOwnerAllowlistInManage,
  collectionOwnerManageTrigger,
} from './collection-owner-manage-gates';

describe('collectionOwnerManageTrigger', () => {
  it('labels Manage for owners and overflow for visitors', () => {
    expect(collectionOwnerManageTrigger(true)).toBe('manage');
    expect(collectionOwnerManageTrigger(false)).toBe('more');
  });
});

describe('collectionOwnerAllowlistInManage', () => {
  it('opens only for owners while the drop is upcoming', () => {
    expect(
      collectionOwnerAllowlistInManage({ owner: true, status: 'upcoming' })
    ).toBe(true);
    expect(
      collectionOwnerAllowlistInManage({ owner: true, status: 'live' })
    ).toBe(false);
    expect(
      collectionOwnerAllowlistInManage({ owner: false, status: 'upcoming' })
    ).toBe(false);
  });
});
