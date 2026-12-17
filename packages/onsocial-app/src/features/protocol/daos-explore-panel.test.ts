import { describe, expect, it } from 'vitest';
import { daoIdsForProposalPeeks } from '@/features/protocol/daos-explore-panel';
import type { MyDaoMembership } from '@/features/protocol/my-daos-client';

function row(
  daoAccountId: string,
  updatedAt: string
): MyDaoMembership {
  return { daoAccountId, roleNames: ['council'], updatedAt };
}

describe('daoIdsForProposalPeeks', () => {
  it('prefers recently updated memberships within the fan-in cap', () => {
    const ids = daoIdsForProposalPeeks(
      [
        row('alpha.sputnikv2.testnet', '2024-01-01T00:00:00.000Z'),
        row('zeta.sputnikv2.testnet', '2026-01-01T00:00:00.000Z'),
        row('beta.sputnikv2.testnet', '2025-06-01T00:00:00.000Z'),
      ],
      2
    );
    expect(ids).toEqual([
      'zeta.sputnikv2.testnet',
      'beta.sputnikv2.testnet',
    ]);
  });

  it('returns empty when there are no memberships', () => {
    expect(daoIdsForProposalPeeks(null)).toEqual([]);
    expect(daoIdsForProposalPeeks([])).toEqual([]);
  });
});
