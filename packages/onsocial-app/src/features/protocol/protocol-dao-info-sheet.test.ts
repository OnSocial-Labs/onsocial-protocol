import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatDaoInfoQuorumLabel,
  formatDaoInfoRoleList,
  formatDaoVotePolicySummary,
  resolveDaoCouncilNote,
  shouldShowDaoInfoStake,
} from '@/features/protocol/protocol-dao-info-sheet';
import type { ProtocolGovernanceEligibility } from '@/features/protocol/protocol-eligibility';
import type { ProtocolDaoPolicy } from '@/features/protocol/types';

const infoSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'protocol-dao-info-sheet.tsx'),
  'utf8'
);

const basePolicy = {
  proposal_bond: '100000000000000000000000',
  proposal_period: '604800000000000',
  roles: [
    {
      name: 'all',
      kind: 'Everyone',
      permissions: ['*:AddProposal'],
      vote_policy: {},
    },
    {
      name: 'guardians',
      kind: { Group: ['a.near', 'b.near', 'c.near'] },
      permissions: [],
      vote_policy: {},
    },
    {
      name: 'delegated_proposers',
      kind: { Member: '500000000000000000000' },
      permissions: [],
      vote_policy: {},
    },
  ],
  default_vote_policy: {
    weight_kind: 'RoleWeight' as const,
    quorum: '0',
    threshold: [50, 100] as [number, number],
  },
} as ProtocolDaoPolicy;

describe('protocol-dao-info-sheet copy', () => {
  it('formats approval percent and Settings-style quorum', () => {
    expect(formatDaoVotePolicySummary(basePolicy)).toBe('50%');
    expect(formatDaoInfoQuorumLabel(basePolicy)).toBe('None');
    expect(resolveDaoCouncilNote(basePolicy)).toBe('Guardians · 3');
  });

  it('labels factory all as Everyone', () => {
    expect(formatDaoInfoRoleList(['all', 'council'])).toBe(
      'Everyone · Council'
    );
    expect(
      formatDaoInfoRoleList(['guardians', 'delegated_proposers'])
    ).toBe('Guardians · Proposers');
  });

  it('shows Stake only when the DAO has a SOCIAL Member stake path', () => {
    expect(shouldShowDaoInfoStake(null)).toBe(false);
    expect(
      shouldShowDaoInfoStake({
        hasStakeProposePath: false,
      } as ProtocolGovernanceEligibility)
    ).toBe(false);
    expect(
      shouldShowDaoInfoStake({
        hasStakeProposePath: true,
      } as ProtocolGovernanceEligibility)
    ).toBe(true);
  });

  it('keeps Info lean — Purpose, no board, no treasury duplicate', () => {
    expect(infoSrc).toContain('On-chain policy for this DAO.');
    expect(infoSrc).toContain('title="Purpose"');
    expect(infoSrc).toContain('label="Approval"');
    expect(infoSrc).toContain('hasStakeProposePath');
    expect(infoSrc).toContain('showSettings');
    expect(infoSrc).not.toContain('this board');
    expect(infoSrc).not.toContain('NEAR treasury');
    expect(infoSrc).not.toContain('SOCIAL treasury');
    expect(infoSrc).not.toContain('fetchProtocolDaoTransferAssets');
    expect(infoSrc).not.toContain('title="About"');
    expect(infoSrc).not.toContain('stake position');
  });
});
