import { describe, expect, it } from 'vitest';
import {
  collectionOwnerAllowlistInManage,
  collectionOwnerManageTrigger,
} from './collection-owner-manage-gates';

describe('collectionOwnerManageTrigger', () => {
  it('uses gear for owners and info→facts for visitors', () => {
    expect(collectionOwnerManageTrigger(true)).toBe('settings');
    expect(collectionOwnerManageTrigger(false)).toBe('facts');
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
