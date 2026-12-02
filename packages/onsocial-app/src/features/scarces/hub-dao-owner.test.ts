import { describe, expect, it } from 'vitest';
import {
  hubOwnerIsDaoAccount,
  viewerCanProposeAsHubDaoOwner,
} from '@/features/scarces/hub-dao-owner';
import { GOVERNANCE_DAO_ACCOUNT } from '@/lib/app-config';

describe('hub DAO owner helpers', () => {
  it('detects sputnik / protocol DAO owners', () => {
    expect(hubOwnerIsDaoAccount(GOVERNANCE_DAO_ACCOUNT)).toBe(true);
    expect(hubOwnerIsDaoAccount('guild.sputnik-dao.testnet')).toBe(true);
    expect(hubOwnerIsDaoAccount('alice.near')).toBe(false);
  });

  it('only opens the Call path for council on a DAO owner', () => {
    expect(
      viewerCanProposeAsHubDaoOwner({
        ownerId: 'guild.sputnik-dao.testnet',
        viewerAccountId: 'alice.near',
        canProposeCall: true,
      })
    ).toBe(true);
    expect(
      viewerCanProposeAsHubDaoOwner({
        ownerId: 'guild.sputnik-dao.testnet',
        viewerAccountId: 'alice.near',
        canProposeCall: false,
      })
    ).toBe(false);
    expect(
      viewerCanProposeAsHubDaoOwner({
        ownerId: 'guild.sputnik-dao.testnet',
        viewerAccountId: 'guild.sputnik-dao.testnet',
        canProposeCall: true,
      })
    ).toBe(false);
    expect(
      viewerCanProposeAsHubDaoOwner({
        ownerId: 'alice.near',
        viewerAccountId: 'bob.near',
        canProposeCall: true,
      })
    ).toBe(false);
  });
});
