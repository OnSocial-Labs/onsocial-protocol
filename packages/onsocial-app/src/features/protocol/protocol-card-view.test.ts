import { describe, expect, it } from 'vitest';
import {
  normalizeProtocolDaoAccountId,
  resolveKnownBoardForDaoAccount,
  resolveProtocolDaoAccountId,
  resolveProtocolDaoBoard,
} from '@/features/protocol/dao-accounts';
import {
  applyOptimisticFinalize,
  applyOptimisticVote,
  concludeProtocolProposal,
  deriveProtocolProposalView,
  getProtocolProposalVotesCast,
  mergeProtocolFeedApplications,
  mergeProtocolProposalSnapshot,
  protocolVotersPoolDenominatorVisible,
  resolveProtocolVoterAbstainers,
  shouldAdoptProtocolProposalSnapshot,
  statusLabel,
  statusTone,
  sumVoteCounts,
  isHubRegisterAutoDescription,
} from '@/features/protocol/protocol-card-view';
import { buildProtocolRemovedFromChainApplication } from '@/features/protocol/protocol-feed-filters';
import { scarcesContractIdForNetwork } from '@/features/scarces/drop-compose-draft';
import {
  buildProtocolCreatePayload,
  buildProtocolMemberProposalPayload,
  buildProtocolSignalProposalPayload,
  buildProtocolTransferProposalPayload,
} from '@/features/protocol/protocol-create';
import {
  buildProtocolOwnershipPayload,
  buildProtocolUpgradePayload,
  normalizePublishedCodeHash,
} from '@/features/protocol/protocol-contracts';
import {
  buildProtocolPolicyPayload,
  daysToProposalPeriodNs,
  getEditableProtocolPolicyRoleOptions,
  getRemovableProtocolPolicyRoleOptions,
  getRemoveProtocolPolicyRoleBlockReason,
  parseVoteThresholdInputs,
  preserveNonEditableRolePermissions,
} from '@/features/protocol/protocol-policy';
import {
  canProposeProtocolCreateKind,
  canProposeProtocolPolicyAction,
} from '@/features/protocol/protocol-propose-gate';
import { buildProtocolDelegationPlan } from '@/features/protocol/protocol-staking';
import { BOOST_CONTRACT } from '@/lib/app-config';
import type {
  ProtocolApplication,
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
} from '@/features/protocol/types';
import type { ProtocolGovernanceEligibility } from '@/features/protocol/protocol-eligibility';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import { parseProtocolDaoBoard, protocolPath } from '@/lib/app-routes';

describe('protocol dao boards', () => {
  it('resolves governance, treasury, and community accounts', () => {
    expect(resolveProtocolDaoAccountId('governance')).toBe(
      GOVERNANCE_DAO_ACCOUNT
    );
    expect(resolveProtocolDaoAccountId('treasury')).toBe(TREASURY_DAO_ACCOUNT);
    expect(resolveProtocolDaoAccountId('community')).toBeNull();
    expect(
      resolveProtocolDaoAccountId('community', 'example.sputnik-dao.near')
    ).toBe('example.sputnik-dao.near');
    expect(resolveProtocolDaoBoard(TREASURY_DAO_ACCOUNT)).toBe('treasury');
    expect(resolveKnownBoardForDaoAccount(GOVERNANCE_DAO_ACCOUNT)).toBe(
      'governance'
    );
    expect(resolveKnownBoardForDaoAccount('other.near')).toBeNull();
    expect(normalizeProtocolDaoAccountId('!!!')).toBeNull();
    expect(normalizeProtocolDaoAccountId('Bad Account')).toBeNull();
    expect(normalizeProtocolDaoAccountId('  Example.near  ')).toBe(
      'example.near'
    );
    expect(parseProtocolDaoBoard('community')).toBe('community');
    expect(protocolPath({ board: 'treasury' })).toBe('/protocol?dao=treasury');
    expect(protocolPath({ board: 'community' })).toBe(
      '/protocol?dao=community'
    );
    expect(
      protocolPath({ board: 'community', account: 'example.sputnik-dao.near' })
    ).toBe('/protocol?dao=community&account=example.sputnik-dao.near');
    expect(protocolPath()).toBe('/protocol');
    expect(protocolPath({ proposal: 12 })).toBe('/protocol?proposal=12');
    expect(protocolPath({ status: 'approved', proposal: 3 })).toBe(
      '/protocol?status=approved&proposal=3'
    );
    expect(protocolPath({ board: 'treasury', status: 'open' })).toBe(
      '/protocol?dao=treasury&status=open'
    );
  });
});

describe('protocol create + stake helpers', () => {
  it('builds a signal proposal payload', () => {
    expect(buildProtocolSignalProposalPayload(' Ship the upgrade ')).toEqual({
      proposal: {
        description: 'Ship the upgrade',
        kind: { Vote: null },
      },
    });
    expect(() => buildProtocolSignalProposalPayload('   ')).toThrow(
      /Signal description/
    );
  });

  it('builds membership and transfer payloads', () => {
    expect(
      buildProtocolMemberProposalPayload({
        add: true,
        memberId: 'alice.testnet',
        roleId: 'council',
      }).proposal.kind
    ).toEqual({
      AddMemberToRole: { member_id: 'alice.testnet', role: 'council' },
    });
    expect(
      buildProtocolCreatePayload({
        kind: 'leave_self',
        accountId: 'alice.testnet',
        description: '',
        roleId: 'council',
      }).proposal.kind
    ).toEqual({
      RemoveMemberFromRole: { member_id: 'alice.testnet', role: 'council' },
    });
    expect(
      buildProtocolTransferProposalPayload({
        receiverId: 'bob.testnet',
        amountYocto: '1000000000000000000000000',
      }).proposal.kind
    ).toMatchObject({
      Transfer: {
        receiver_id: 'bob.testnet',
        amount: '1000000000000000000000000',
        token_id: '',
      },
    });
  });

  it('builds settings proposals', () => {
    expect(daysToProposalPeriodNs('7')).toBe(
      String(7n * 24n * 60n * 60n * 1_000_000_000n)
    );
    expect(parseVoteThresholdInputs('1', '2')).toEqual([1, 2]);
    expect(
      buildProtocolPolicyPayload({
        actionId: 'update_parameters',
        policy: null,
        proposalBondYocto: '1000000000000000000000000',
      }).proposal.kind
    ).toEqual({
      ChangePolicyUpdateParameters: {
        parameters: { proposal_bond: '1000000000000000000000000' },
      },
    });

    const policy: ProtocolDaoPolicy = {
      roles: [
        {
          name: 'guardians',
          kind: { Group: ['alice.testnet', 'bob.testnet'] },
          permissions: ['*:*'],
        },
        {
          name: 'delegated_proposers',
          kind: { Member: '100' },
          permissions: ['call:AddProposal', 'vote:AddProposal'],
          vote_policy: {},
        },
        {
          name: 'proposers',
          kind: { Member: '50' },
          permissions: ['vote:AddProposal', '*:VoteApprove', '*:Finalize'],
        },
      ],
    };

    expect(
      buildProtocolPolicyPayload({
        actionId: 'add_role',
        policy,
        newRoleName: 'Reviewers',
        addRoleAccessMode: 'full_access',
      }).proposal.kind
    ).toMatchObject({
      ChangePolicyAddOrUpdateRole: {
        role: {
          name: 'reviewers',
          kind: { Group: ['alice.testnet', 'bob.testnet'] },
          permissions: ['*:*'],
        },
      },
    });

    expect(
      buildProtocolPolicyPayload({
        actionId: 'add_role',
        policy,
        newRoleName: 'writers',
        addRoleAccessMode: 'custom',
        addRolePermissions: ['vote:AddProposal', 'transfer:AddProposal'],
      }).proposal.kind
    ).toMatchObject({
      ChangePolicyAddOrUpdateRole: {
        role: {
          name: 'writers',
          kind: { Member: '100' },
          permissions: ['vote:AddProposal', 'transfer:AddProposal'],
        },
      },
    });

    expect(
      preserveNonEditableRolePermissions(policy.roles![2]!, [
        'vote:AddProposal',
        'transfer:AddProposal',
      ])
    ).toEqual([
      '*:VoteApprove',
      '*:Finalize',
      'vote:AddProposal',
      'transfer:AddProposal',
    ]);

    expect(
      preserveNonEditableRolePermissions(
        {
          name: 'all',
          kind: 'Everyone',
          permissions: ['*:AddProposal'],
        },
        [
          'call:AddProposal',
          'add_member_to_role:AddProposal',
          'remove_member_from_role:AddProposal',
          'vote:AddProposal',
          'transfer:AddProposal',
          'policy_add_or_update_role:AddProposal',
          'policy_update_parameters:AddProposal',
        ]
      )
    ).toEqual(['*:AddProposal']);

    expect(
      buildProtocolPolicyPayload({
        actionId: 'update_permissions',
        policy,
        permissionsRoleId: 'proposers',
        permissions: ['vote:AddProposal', 'transfer:AddProposal'],
      }).proposal.kind
    ).toMatchObject({
      ChangePolicyAddOrUpdateRole: {
        role: {
          name: 'proposers',
          permissions: [
            '*:VoteApprove',
            '*:Finalize',
            'vote:AddProposal',
            'transfer:AddProposal',
          ],
        },
      },
    });

    // proposers also has VoteApprove — either role may be removed.
    expect(getRemoveProtocolPolicyRoleBlockReason(policy, 'guardians')).toBe(
      ''
    );
    expect(
      buildProtocolPolicyPayload({
        actionId: 'remove_role',
        policy,
        removeRoleId: 'guardians',
      }).proposal.kind
    ).toEqual({ ChangePolicyRemoveRole: { role: 'guardians' } });
    expect(
      buildProtocolPolicyPayload({
        actionId: 'remove_role',
        policy,
        removeRoleId: 'proposers',
      }).proposal.kind
    ).toEqual({ ChangePolicyRemoveRole: { role: 'proposers' } });
  });

  it('blocks removing factory council — the only VoteApprove role', () => {
    const factoryPolicy: ProtocolDaoPolicy = {
      roles: [
        {
          name: 'all',
          kind: 'Everyone',
          permissions: ['*:AddProposal'],
        },
        {
          name: 'council',
          kind: { Group: ['alice.testnet'] },
          permissions: [
            '*:AddProposal',
            '*:VoteApprove',
            '*:VoteReject',
            '*:VoteRemove',
            '*:Finalize',
          ],
        },
      ],
    };
    expect(
      getRemoveProtocolPolicyRoleBlockReason(factoryPolicy, 'council')
    ).toMatch(/only role that can approve/);
    expect(getRemovableProtocolPolicyRoleOptions(factoryPolicy)).toEqual([
      'all',
    ]);
    // Permissions picker is public-only — council is vote/Members, not here.
    expect(getEditableProtocolPolicyRoleOptions(factoryPolicy)).toEqual([
      'all',
    ]);
    expect(() =>
      buildProtocolPolicyPayload({
        actionId: 'remove_role',
        policy: factoryPolicy,
        removeRoleId: 'council',
      })
    ).toThrow(/only role that can approve/);
  });

  it('rejects duplicate add-role names and zero proposal bond', () => {
    const policy: ProtocolDaoPolicy = {
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet'] },
          permissions: ['*:VoteApprove', '*:Finalize'],
        },
      ],
    };
    expect(() =>
      buildProtocolPolicyPayload({
        actionId: 'add_role',
        policy,
        newRoleName: 'council',
        addRoleAccessMode: 'full_access',
      })
    ).toThrow(/already exists/);
    expect(() =>
      buildProtocolPolicyPayload({
        actionId: 'update_parameters',
        policy: null,
        proposalBondYocto: '0',
      })
    ).toThrow(/greater than zero/);
  });

  it('adds a custom public role on factory DAOs without a SOCIAL gate role', () => {
    const factoryPolicy: ProtocolDaoPolicy = {
      roles: [
        {
          name: 'all',
          kind: 'Everyone',
          permissions: ['*:AddProposal'],
        },
        {
          name: 'council',
          kind: { Group: ['alice.testnet'] },
          permissions: ['*:VoteApprove', '*:Finalize'],
        },
      ],
    };
    expect(
      buildProtocolPolicyPayload({
        actionId: 'add_role',
        policy: factoryPolicy,
        newRoleName: 'writers',
        addRoleAccessMode: 'custom',
        addRolePermissions: ['vote:AddProposal', 'transfer:AddProposal'],
      }).proposal.kind
    ).toMatchObject({
      ChangePolicyAddOrUpdateRole: {
        role: {
          name: 'writers',
          kind: 'Everyone',
          permissions: ['vote:AddProposal', 'transfer:AddProposal'],
        },
      },
    });
  });

  it('gates create and settings actions by role permissions', () => {
    const policy: ProtocolDaoPolicy = {
      roles: [
        {
          name: 'guardians',
          kind: { Group: ['alice.testnet'] },
          permissions: ['*:*'],
        },
        {
          name: 'delegated_proposers',
          kind: { Member: '100' },
          permissions: ['vote:AddProposal', 'transfer:AddProposal'],
        },
      ],
    };

    expect(
      canProposeProtocolCreateKind(
        policy,
        'alice.testnet',
        '0',
        'contract_upgrade'
      )
    ).toBe(true);
    expect(
      canProposeProtocolCreateKind(policy, 'bob.testnet', '50', 'signal')
    ).toBe(false);
    expect(
      canProposeProtocolCreateKind(policy, 'bob.testnet', '100', 'signal')
    ).toBe(true);
    expect(
      canProposeProtocolCreateKind(
        policy,
        'bob.testnet',
        '100',
        'contract_upgrade'
      )
    ).toBe(false);
    expect(
      canProposeProtocolPolicyAction(
        policy,
        'alice.testnet',
        '0',
        'update_permissions'
      )
    ).toBe(true);
    expect(
      canProposeProtocolPolicyAction(
        policy,
        'bob.testnet',
        '100',
        'update_permissions'
      )
    ).toBe(false);
  });

  it('builds contract ownership and upgrade payloads', () => {
    expect(
      buildProtocolOwnershipPayload({
        contractId: BOOST_CONTRACT,
        newOwnerId: 'alice.testnet',
      }).proposal.kind
    ).toMatchObject({
      FunctionCall: {
        receiver_id: BOOST_CONTRACT,
        actions: [{ method_name: 'set_owner' }],
      },
    });
    expect(() => normalizePublishedCodeHash('bad')).toThrow(/code hash/);
    const hash = '11111111111111111111111111111111111111111111';
    expect(
      buildProtocolUpgradePayload({
        contractId: BOOST_CONTRACT,
        codeHash: hash,
      }).proposal.kind
    ).toMatchObject({
      FunctionCall: {
        receiver_id: BOOST_CONTRACT,
        actions: [{ method_name: 'update_contract_from_hash' }],
      },
    });
    expect(
      buildProtocolCreatePayload({
        kind: 'set_boost_infra_authority',
        accountId: 'alice.testnet',
        description: '',
        authorityId: 'treasury.onsocial.testnet',
      }).proposal.kind
    ).toMatchObject({
      FunctionCall: {
        actions: [{ method_name: 'set_infra_withdraw_authority' }],
      },
    });
  });

  it('plans delegation deposit when stake balance is short', () => {
    const eligibility: ProtocolGovernanceEligibility = {
      daoAccountId: GOVERNANCE_DAO_ACCOUNT,
      stakingContractId: 'staking-governance.onsocial.testnet',
      requiredWeight: '100',
      delegatedWeight: '0',
      remainingToThreshold: '100',
      walletBalance: '80',
      nearBalance: '1000000000000000000000000',
      voteAmount: '20',
      availableToDelegate: '20',
      selfDelegatedWeight: '0',
      selfDelegationEntries: [],
      isRegistered: true,
      registrationStorageDeposit: '0',
      delegateActionNearStorageNeeded: '0',
      depositNeeded: '80',
      delegateNeeded: '20',
      isInCooldown: false,
      nextActionTimestamp: '0',
      cooldownRemainingNs: '0',
      availableToWithdraw: '20',
      canPropose: false,
      isGroupMember: false,
      canAddProposal: false,
      canChangeConfig: false,
      canProposeCall: false,
      hasStakeProposePath: true,
      foreignStakeTokenLabel: null,
      proposalBond: '0',
    };
    const plan = buildProtocolDelegationPlan(eligibility, 100n);
    expect(plan.depositAmount).toBe('80');
    expect(plan.delegateAmount).toBe('100');
    expect(plan.storageDeposit).toBe('0');
    expect(plan.needsBatch).toBe(true);
  });
});

describe('protocol card view', () => {
  const proposal: ProtocolDaoProposal = {
    id: 12,
    proposer: 'alice.testnet',
    description: 'Upgrade boost contract to cleaned artifact',
    kind: { FunctionCall: { receiver_id: 'boost.onsocial.testnet' } },
    status: 'InProgress',
    vote_counts: { council: ['1', '0', '0'] },
    votes: { 'bob.testnet': 'Approve' },
    submission_time: String(BigInt(Date.now()) * 1_000_000n),
  };

  const policy: ProtocolDaoPolicy = {
    proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
    default_vote_policy: {
      quorum: '0',
      threshold: [1, 2],
      weight_kind: 'RoleWeight',
    },
    roles: [
      {
        name: 'council',
        kind: { Group: ['alice.testnet', 'bob.testnet'] },
        permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
      },
    ],
  };

  const application: ProtocolApplication = {
    app_id: 'protocol-proposal-12',
    label: 'Boost',
    status: 'approved',
    description: null,
    created_at: '1',
    protocol_kind: 'upgrade',
    protocol_subject: 'Boost contract',
    protocol_target_account: 'boost.onsocial.testnet',
    protocol_target_method: 'update_contract_from_hash',
    governance_proposal: {
      proposal_id: 12,
      status: 'InProgress',
      description: proposal.description,
      dao_account: GOVERNANCE_DAO_ACCOUNT,
      tx_hash: null,
      submitted_at: proposal.submission_time,
      snapshot: proposal,
    },
  };

  it('sums votes and labels status', () => {
    expect(sumVoteCounts(proposal.vote_counts, 0)).toBe(1);
    expect(statusLabel('InProgress')).toBe('In review');
    expect(statusTone('Rejected')).toBe('rejected');
    expect(statusTone('Removed')).toBe('removed');
  });

  it('accepts numeric vote_counts buckets from chain snapshots', () => {
    const numericProposal: ProtocolDaoProposal = {
      ...proposal,
      vote_counts: {
        council: [2, 0, 0] as unknown as [string, string, string],
      },
    };
    const view = deriveProtocolProposalView({
      application: {
        ...application,
        governance_proposal: {
          ...application.governance_proposal!,
          snapshot: numericProposal,
        },
      },
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.approveVotes).toBe(2);
    expect(view.rejectVotes).toBe(0);
  });

  it('derives full on-page card view', () => {
    const view = deriveProtocolProposalView({
      application,
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.headline).toBe('Upgrade boost contract to cleaned artifact');
    expect(view.actionBadge).toBe('Call');
    expect(view.description).toContain('Upgrade boost');
    expect(view.targetAccount).toBe('boost.onsocial.testnet');
    expect(view.canApprove).toBe(true);
    expect(view.canReject).toBe(true);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.submission).not.toBeNull();
    expect(view.deadline).not.toBeNull();
  });

  it('collapses hub register body when headline upgrades the auto line', () => {
    expect(
      isHubRegisterAutoDescription(
        'Register hub neon-echo-collective for Test DAO 21.'
      )
    ).toBe(true);
    const args = Buffer.from(
      JSON.stringify({
        request: {
          action: {
            type: 'register_app',
            app_id: 'neon-echo-collective',
            metadata: JSON.stringify({ name: 'Neon Echo Collective' }),
          },
        },
      }),
      'utf8'
    ).toString('base64');
    const hubProposal: ProtocolDaoProposal = {
      id: 16,
      proposer: 'alice.testnet',
      description: 'Register hub neon-echo-collective for Test DAO 21.',
      kind: {
        FunctionCall: {
          receiver_id: scarcesContractIdForNetwork(),
          actions: [
            {
              method_name: 'execute',
              args,
              deposit: '1',
              gas: '100000000000000',
            },
          ],
        },
      },
      status: 'InProgress',
      vote_counts: { council: ['0', '0', '0'] },
      votes: {},
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
    const view = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-16',
        label: 'Hub',
        status: 'pending',
        description: hubProposal.description,
        created_at: '1',
        protocol_kind: 'call',
        governance_proposal: {
          proposal_id: 16,
          status: 'InProgress',
          description: hubProposal.description,
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: hubProposal.submission_time,
          snapshot: hubProposal,
        },
      },
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.actionBadge).toBe('Hub');
    expect(view.headline).toBe(
      'Register hub Neon Echo Collective (neon-echo-collective) for Test DAO 21.'
    );
    expect(view.description).toBe(view.headline);
  });

  it('blocks a second vote for the same guardian', () => {
    const view = deriveProtocolProposalView({
      application,
      accountId: 'bob.testnet',
      daoPolicy: policy,
    });
    expect(view.canApprove).toBe(false);
    expect(view.currentVote).toBe('Approve');
  });

  it('applies optimistic votes', () => {
    const next = applyOptimisticVote(
      proposal,
      'alice.testnet',
      'Approve',
      policy
    );
    expect(next.votes['alice.testnet']).toBe('Approve');
    expect(sumVoteCounts(next.vote_counts, 0)).toBe(2);
    expect(next.status).toBe('Approved');
  });

  it('stops a passing second-of-three approval on the live council', () => {
    const threeCouncil: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: {
            Group: ['alice.testnet', 'bob.testnet', 'carol.testnet'],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const open: ProtocolDaoProposal = {
      ...proposal,
      status: 'InProgress',
      vote_counts: { council: ['1', '0', '0'] },
      votes: { 'bob.testnet': 'Approve' },
    };
    const optimistic = applyOptimisticVote(
      open,
      'alice.testnet',
      'Approve',
      threeCouncil
    );
    expect(optimistic.status).toBe('Approved');

    const viewOf = (snapshot: ProtocolDaoProposal) =>
      deriveProtocolProposalView({
        application: {
          ...application,
          governance_proposal: {
            ...application.governance_proposal!,
            status: snapshot.status,
            snapshot,
          },
        },
        accountId: 'alice.testnet',
        daoPolicy: threeCouncil,
      });

    const passing = viewOf(optimistic);
    expect(passing.approveVotes).toBe(2);
    expect(passing.votingProgress.totalWeight).toBe(3);
    expect(passing.votingProgress.threshold).toBe(2);
    expect(passing.eligibleVoters).toEqual([
      'alice.testnet',
      'bob.testnet',
      'carol.testnet',
    ]);

    const chainWithoutSnapshot: ProtocolDaoProposal = {
      ...optimistic,
      policy_snapshot: null,
    };
    const merged = mergeProtocolProposalSnapshot(
      optimistic,
      chainWithoutSnapshot
    );
    expect(merged).not.toBeNull();
    const settled = viewOf(merged!);
    expect(settled.approveVotes).toBe(2);
    expect(settled.votingProgress.totalWeight).toBe(3);
  });

  it('uses the stored council on a terminal card and the live council while in review', () => {
    const storedCouncil: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 1],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet', 'carol.testnet'] },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const liveCouncil: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: {
            Group: [
              'alice.testnet',
              'bob.testnet',
              'carol.testnet',
              'dave.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const votes = {
      'alice.testnet': 'Approve' as const,
      'bob.testnet': 'Approve' as const,
    };
    const viewOf = (
      status: ProtocolDaoProposal['status'],
      policySnapshot: ProtocolDaoPolicy | null
    ) =>
      deriveProtocolProposalView({
        application: {
          ...application,
          governance_proposal: {
            ...application.governance_proposal!,
            status,
            snapshot: {
              ...proposal,
              status,
              votes,
              vote_counts: { council: ['2', '0', '0'] },
              policy_snapshot: policySnapshot,
            },
          },
        },
        accountId: 'alice.testnet',
        daoPolicy: liveCouncil,
      });

    const approved = viewOf('Approved', storedCouncil);
    expect(approved.votingProgress.totalWeight).toBe(3);
    expect(approved.votingProgress.threshold).toBe(3);
    expect(approved.eligibleVoters).toEqual([
      'alice.testnet',
      'bob.testnet',
      'carol.testnet',
    ]);

    const open = viewOf('InProgress', storedCouncil);
    expect(open.votingProgress.totalWeight).toBe(4);
    expect(open.votingProgress.threshold).toBe(3);
    expect(open.eligibleVoters).toEqual([
      'alice.testnet',
      'bob.testnet',
      'carol.testnet',
      'dave.testnet',
    ]);
  });

  it('keeps a passing or failing bar on the live council at any size', () => {
    function councilOf(size: number): {
      policy: ProtocolDaoPolicy;
      members: string[];
    } {
      const members = Array.from(
        { length: size },
        (_, index) => `member${index}.testnet`
      );
      return {
        members,
        policy: {
          proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
          default_vote_policy: {
            quorum: '0',
            threshold: [50, 100],
            weight_kind: 'RoleWeight',
          },
          roles: [
            {
              name: 'guardians',
              kind: { Group: members },
              permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
            },
          ],
        },
      };
    }

    function viewOf(
      snapshot: ProtocolDaoProposal,
      daoPolicy: ProtocolDaoPolicy
    ) {
      return deriveProtocolProposalView({
        application: {
          ...application,
          governance_proposal: {
            ...application.governance_proposal!,
            status: snapshot.status,
            snapshot,
          },
        },
        accountId: 'member0.testnet',
        daoPolicy,
      });
    }

    for (const size of [1, 2, 3, 5, 7, 12]) {
      const { policy: council, members } = councilOf(size);
      let current: ProtocolDaoProposal = {
        ...proposal,
        status: 'InProgress',
        vote_counts: { guardians: ['0', '0', '0'] },
        votes: {},
      };
      let cast = 0;
      while (current.status !== 'Approved' && cast < size) {
        current = applyOptimisticVote(
          current,
          members[cast]!,
          'Approve',
          council
        );
        cast += 1;
      }
      const view = viewOf(current, council);
      expect(current.status, `approve size ${size}`).toBe('Approved');
      expect(view.votingProgress.approvals, `approve size ${size}`).toBe(cast);
      expect(view.votingProgress.totalWeight, `approve size ${size}`).toBe(
        size
      );
      expect(view.eligibleVoters, `approve size ${size}`).toEqual(
        [...members].sort((left, right) => left.localeCompare(right))
      );
      expect(cast, `approve size ${size}`).toBeLessThanOrEqual(size);
    }

    const { policy: six, members } = councilOf(6);
    let rejected: ProtocolDaoProposal = {
      ...proposal,
      status: 'InProgress',
      vote_counts: { guardians: ['0', '0', '0'] },
      votes: {},
    };
    let rejects = 0;
    while (rejected.status === 'InProgress' && rejects < 6) {
      rejected = applyOptimisticVote(
        rejected,
        members[rejects]!,
        'Reject',
        six
      );
      rejects += 1;
    }
    const failed = viewOf(rejected, six);
    expect(rejected.status).toBe('Rejected');
    expect(failed.votingProgress.rejects).toBe(rejects);
    expect(failed.votingProgress.totalWeight).toBe(6);
    expect(failed.eligibleVoters).toEqual(
      [...members].sort((left, right) => left.localeCompare(right))
    );
    expect(rejects).toBeLessThan(6);
  });

  it('keeps an add-member bar on the guardians who could vote', () => {
    const guardians = [
      'voter0.testnet',
      'voter1.testnet',
      'voter2.testnet',
      'voter3.testnet',
      'voter4.testnet',
    ];
    const council: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: { Group: guardians },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    let current: ProtocolDaoProposal = {
      id: 21,
      proposer: 'voter0.testnet',
      description: 'Add nominee to guardians',
      kind: {
        AddMemberToRole: { member_id: 'nominee.testnet', role: 'guardians' },
      },
      status: 'InProgress',
      vote_counts: { guardians: ['0', '0', '0'] },
      votes: {},
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
    let cast = 0;
    while (current.status !== 'Approved' && cast < guardians.length) {
      current = applyOptimisticVote(
        current,
        guardians[cast]!,
        'Approve',
        council
      );
      cast += 1;
    }
    const view = deriveProtocolProposalView({
      application: {
        ...application,
        protocol_kind: 'join',
        protocol_subject: 'nominee.testnet',
        governance_proposal: {
          ...application.governance_proposal!,
          proposal_id: 21,
          status: current.status,
          snapshot: current,
        },
      },
      accountId: 'voter0.testnet',
      daoPolicy: council,
    });
    expect(current.status).toBe('Approved');
    expect(view.approveVotes).toBe(cast);
    expect(view.votingProgress.totalWeight).toBe(guardians.length);
    expect(view.eligibleVoters).toEqual(
      [...guardians].sort((left, right) => left.localeCompare(right))
    );
    expect(view.eligibleVoters).not.toContain('nominee.testnet');
    expect(cast).toBeLessThan(guardians.length);
  });

  it('does not regress terminal status when feed refresh is stale', () => {
    const approved: ProtocolDaoProposal = {
      ...proposal,
      status: 'Approved',
      vote_counts: { council: ['2', '0', '0'] },
      votes: {
        'alice.testnet': 'Approve',
        'bob.testnet': 'Approve',
      },
    };
    const staleOpen: ProtocolDaoProposal = {
      ...approved,
      status: 'InProgress',
    };
    expect(shouldAdoptProtocolProposalSnapshot(approved, staleOpen)).toBe(
      false
    );
    expect(mergeProtocolProposalSnapshot(approved, staleOpen)?.status).toBe(
      'Approved'
    );
  });

  it('keeps fresher vote counts when feed refresh is stale', () => {
    const optimistic = applyOptimisticVote(
      proposal,
      'alice.testnet',
      'Approve',
      policy
    );
    const staleRefresh: ProtocolDaoProposal = { ...proposal };
    expect(getProtocolProposalVotesCast(optimistic)).toBe(2);
    expect(getProtocolProposalVotesCast(staleRefresh)).toBe(1);
    expect(shouldAdoptProtocolProposalSnapshot(optimistic, staleRefresh)).toBe(
      false
    );
    const merged = mergeProtocolProposalSnapshot(optimistic, staleRefresh);
    expect(sumVoteCounts(merged?.vote_counts, 0)).toBe(2);
    expect(merged?.votes['alice.testnet']).toBe('Approve');
  });

  it('merges feed rows without regressing confirmed vote snapshots', () => {
    const optimistic = applyOptimisticVote(
      proposal,
      'alice.testnet',
      'Approve',
      policy
    );
    const currentApp: ProtocolApplication = {
      ...application,
      governance_proposal: {
        ...application.governance_proposal!,
        snapshot: optimistic,
      },
    };
    const staleFeedApp: ProtocolApplication = {
      ...application,
      governance_proposal: {
        ...application.governance_proposal!,
        snapshot: proposal,
      },
    };
    const merged = mergeProtocolFeedApplications([currentApp], [staleFeedApp]);
    expect(
      sumVoteCounts(merged[0]?.governance_proposal?.snapshot?.vote_counts, 0)
    ).toBe(2);
  });

  it('keeps add-member vote pool stable when nominee appears in refreshed policy', () => {
    const addProposal: ProtocolDaoProposal = {
      id: 21,
      proposer: 'alice.testnet',
      description: 'Add berry to council',
      kind: {
        AddMemberToRole: { member_id: 'berry.testnet', role: 'council' },
      },
      status: 'InProgress',
      vote_counts: { council: ['2', '0', '0'] },
      votes: {
        'alice.testnet': 'Approve',
        'bob.testnet': 'Approve',
      },
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
    const policyWithNominee: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet', 'berry.testnet'] },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const addApp: ProtocolApplication = {
      app_id: 'protocol-proposal-21',
      label: 'Join',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'join',
      protocol_subject: 'berry.testnet',
      governance_proposal: {
        proposal_id: 21,
        status: 'InProgress',
        description: addProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: addProposal.submission_time,
        snapshot: addProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: addApp,
      accountId: 'alice.testnet',
      daoPolicy: policyWithNominee,
    });
    expect(view.eligibleVoters).toEqual(['alice.testnet', 'bob.testnet']);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.votingProgress.approvals).toBe(2);
  });

  it('shows vote-time 2/2 on approved add-member after nominee joins policy', () => {
    const addProposal: ProtocolDaoProposal = {
      id: 54,
      proposer: 'voter2.onsocial.testnet',
      description: 'Add Berry to guardians',
      kind: {
        AddMemberToRole: {
          member_id: 'berrysamba.testnet',
          role: 'guardians',
        },
      },
      status: 'Approved',
      vote_counts: { guardians: ['2', '0', '0'] },
      votes: {
        'voter1.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1',
      policy_snapshot: {
        roles: [
          {
            name: 'guardians',
            kind: {
              Group: ['voter1.onsocial.testnet', 'voter2.onsocial.testnet'],
            },
          },
        ],
      },
    };
    const policyWithNominee: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'voter1.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const addApp: ProtocolApplication = {
      app_id: 'protocol-proposal-54',
      label: 'Join',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'join',
      protocol_subject: 'berrysamba.testnet',
      governance_proposal: {
        proposal_id: 54,
        status: 'Approved',
        description: addProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: addProposal.submission_time,
        snapshot: addProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: addApp,
      accountId: 'voter2.onsocial.testnet',
      daoPolicy: policyWithNominee,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.voteEntries).toHaveLength(2);
  });

  it('uses role-specific vote policy labels for threshold math', () => {
    const callProposal: ProtocolDaoProposal = {
      ...proposal,
      kind: { FunctionCall: { receiver_id: 'boost.onsocial.testnet' } },
    };
    const rolePolicy: ProtocolDaoPolicy = {
      ...policy,
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet'] },
          permissions: ['call:VoteApprove', 'call:VoteReject', '*:Finalize'],
          vote_policy: {
            call: {
              quorum: '0',
              threshold: [2, 2],
              weight_kind: 'RoleWeight',
            },
          },
        },
      ],
    };
    const view = deriveProtocolProposalView({
      application: {
        ...application,
        governance_proposal: {
          ...application.governance_proposal!,
          snapshot: callProposal,
        },
      },
      accountId: 'alice.testnet',
      daoPolicy: rolePolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.canApprove).toBe(true);
  });

  it('expands remove-member vote pool while subject is still in role', () => {
    const removeProposal: ProtocolDaoProposal = {
      id: 9,
      proposer: 'alice.testnet',
      description: 'Remove bob',
      kind: {
        RemoveMemberFromRole: { member_id: 'bob.testnet', role: 'council' },
      },
      status: 'InProgress',
      vote_counts: { council: ['0', '0', '0'] },
      votes: {},
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
    const removeApp: ProtocolApplication = {
      ...application,
      app_id: 'protocol-proposal-9',
      governance_proposal: {
        ...application.governance_proposal!,
        proposal_id: 9,
        snapshot: removeProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: removeApp,
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.eligibleVoters).toEqual(['alice.testnet', 'bob.testnet']);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
  });

  it('scores Join/Leave against the VoteApprove role, not the Gods target', () => {
    const aureveilPolicy: ProtocolDaoPolicy = {
      proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'gods',
          kind: {
            Group: [
              'erlik.adfontes-mw1fjpfx.testnet',
              'sugaar.adfontes-mw1fjpfx.testnet',
              'aphrodite.adfontes-mw1fjpfx.testnet',
            ],
          },
          permissions: ['*:*'],
        },
        {
          name: 'world',
          kind: { Group: ['w6.adf-pool1-hf0w8.testnet'] },
          permissions: [
            'add_member_to_role:VoteApprove',
            'remove_member_from_role:VoteApprove',
            'add_member_to_role:AddProposal',
            'remove_member_from_role:AddProposal',
          ],
        },
      ],
    };

    const joinProposal: ProtocolDaoProposal = {
      id: 123,
      proposer: 'w6.adf-pool1-hf0w8.testnet',
      description:
        'AD FONTES: erlik.adfontes-mw1fjpfx.testnet blessed this clan and joins its gods',
      kind: {
        AddMemberToRole: {
          member_id: 'erlik.adfontes-mw1fjpfx.testnet',
          role: 'gods',
        },
      },
      status: 'Approved',
      vote_counts: { world: ['1', '0', '0'] },
      votes: { 'w6.adf-pool1-hf0w8.testnet': 'Approve' },
      submission_time: '1',
    };
    const joinView = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-123',
        label: 'Join',
        status: 'approved',
        description: null,
        created_at: '1',
        protocol_kind: 'join',
        protocol_subject: 'erlik.adfontes-mw1fjpfx.testnet',
        governance_proposal: {
          proposal_id: 123,
          status: 'Approved',
          description: joinProposal.description,
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: joinProposal.submission_time,
          snapshot: joinProposal,
        },
      },
      accountId: 'w6.adf-pool1-hf0w8.testnet',
      daoPolicy: aureveilPolicy,
    });
    expect(joinView.approveVotes).toBe(1);
    expect(joinView.votingProgress.totalWeight).toBe(1);
    expect(joinView.votingProgress.threshold).toBe(1);
    expect(joinView.eligibleVoters).toEqual(['w6.adf-pool1-hf0w8.testnet']);

    const leaveProposal: ProtocolDaoProposal = {
      id: 122,
      proposer: 'w6.adf-pool1-hf0w8.testnet',
      description:
        'AD FONTES: demeter.adfontes-mw1fjpfx.testnet withdrew and leaves its gods',
      kind: {
        RemoveMemberFromRole: {
          member_id: 'demeter.adfontes-mw1fjpfx.testnet',
          role: 'gods',
        },
      },
      status: 'Approved',
      vote_counts: { world: ['1', '0', '0'] },
      votes: { 'w6.adf-pool1-hf0w8.testnet': 'Approve' },
      submission_time: '1',
    };
    const leaveView = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-122',
        label: 'Leave',
        status: 'approved',
        description: null,
        created_at: '1',
        protocol_kind: 'leave',
        protocol_subject: 'demeter.adfontes-mw1fjpfx.testnet',
        governance_proposal: {
          proposal_id: 122,
          status: 'Approved',
          description: leaveProposal.description,
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: leaveProposal.submission_time,
          snapshot: leaveProposal,
        },
      },
      accountId: 'w6.adf-pool1-hf0w8.testnet',
      daoPolicy: aureveilPolicy,
    });
    expect(leaveView.approveVotes).toBe(1);
    expect(leaveView.votingProgress.totalWeight).toBe(1);
    expect(leaveView.votingProgress.threshold).toBe(1);
    expect(leaveView.eligibleVoters).toEqual(['w6.adf-pool1-hf0w8.testnet']);

    // Gods listed first with a zero bucket must not beat World’s real tally.
    const multiKeyJoin: ProtocolDaoProposal = {
      ...joinProposal,
      id: 125,
      vote_counts: {
        gods: ['0', '0', '0'],
        world: ['1', '0', '0'],
      },
    };
    const multiKeyView = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-125',
        label: 'Join',
        status: 'approved',
        description: null,
        created_at: '1',
        protocol_kind: 'join',
        protocol_subject: 'erlik.adfontes-mw1fjpfx.testnet',
        governance_proposal: {
          proposal_id: 125,
          status: 'Approved',
          description: multiKeyJoin.description,
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: multiKeyJoin.submission_time,
          snapshot: multiKeyJoin,
        },
      },
      accountId: 'w6.adf-pool1-hf0w8.testnet',
      daoPolicy: aureveilPolicy,
    });
    expect(multiKeyView.approveVotes).toBe(1);
    expect(multiKeyView.votingProgress.totalWeight).toBe(1);
    expect(multiKeyView.votingProgress.threshold).toBe(1);
    expect(multiKeyView.eligibleVoters).toEqual([
      'w6.adf-pool1-hf0w8.testnet',
    ]);

    const openJoin: ProtocolDaoProposal = {
      ...joinProposal,
      id: 124,
      status: 'InProgress',
      vote_counts: {},
      votes: {},
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
    const openView = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-124',
        label: 'Join',
        status: 'approved',
        description: null,
        created_at: '1',
        protocol_kind: 'join',
        protocol_subject: 'erlik.adfontes-mw1fjpfx.testnet',
        governance_proposal: {
          proposal_id: 124,
          status: 'InProgress',
          description: openJoin.description,
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: openJoin.submission_time,
          snapshot: openJoin,
        },
      },
      accountId: 'w6.adf-pool1-hf0w8.testnet',
      daoPolicy: aureveilPolicy,
    });
    expect(openView.votingProgress.totalWeight).toBe(1);
    expect(openView.votingProgress.threshold).toBe(1);
    expect(openView.eligibleVoters).toEqual(['w6.adf-pool1-hf0w8.testnet']);
  });

  it('blocks voting after the review window closes', () => {
    const staleMs = Date.now() - 8 * 86_400_000;
    const staleProposal: ProtocolDaoProposal = {
      ...proposal,
      submission_time: String(BigInt(staleMs) * 1_000_000n),
    };
    const staleApp: ProtocolApplication = {
      ...application,
      governance_proposal: {
        ...application.governance_proposal!,
        snapshot: staleProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: staleApp,
      accountId: 'alice.testnet',
      daoPolicy: policy,
      nowMs: Date.now(),
    });
    expect(view.canApprove).toBe(false);
    expect(view.canFinalize).toBe(true);
  });

  it('uses vote-time pool on terminal proposals when live policy grew', () => {
    const approvedProposal: ProtocolDaoProposal = {
      ...proposal,
      kind: { ChangeConfig: { config: { purpose: 'test' } } },
      status: 'Approved',
      vote_counts: { council: ['2', '0', '0'] },
      votes: {
        'alice.testnet': 'Approve',
        'bob.testnet': 'Approve',
      },
      policy_snapshot: {
        roles: [
          {
            name: 'council',
            kind: { Group: ['alice.testnet', 'bob.testnet'] },
          },
        ],
      },
    };
    const threeMemberPolicy: ProtocolDaoPolicy = {
      ...policy,
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet', 'carol.testnet'] },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const view = deriveProtocolProposalView({
      application: {
        ...application,
        governance_proposal: {
          ...application.governance_proposal!,
          status: 'Approved',
          snapshot: approvedProposal,
        },
      },
      accountId: 'alice.testnet',
      daoPolicy: threeMemberPolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
  });

  it('shows vote-time 2/2 on terminal policy proposals when council grew later', () => {
    const approvedProposal: ProtocolDaoProposal = {
      ...proposal,
      kind: {
        ChangePolicyRemoveRole: {
          role: 'partner_proposers',
        },
      },
      status: 'Approved',
      vote_counts: { guardians: ['2', '0', '0'] },
      votes: {
        'greenghost.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
    };
    const threeMemberPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const view = deriveProtocolProposalView({
      application: {
        ...application,
        governance_proposal: {
          ...application.governance_proposal!,
          status: 'Approved',
          snapshot: approvedProposal,
        },
      },
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: threeMemberPolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.eligibleVoters).toEqual([
      'greenghost.onsocial.testnet',
      'voter2.onsocial.testnet',
    ]);
  });

  it('shows vote-time 2/2 on approved add-member when nominee was later removed', () => {
    const addProposal: ProtocolDaoProposal = {
      id: 37,
      proposer: 'berrysamba.testnet',
      description: 'Add test05 to guardians',
      kind: {
        AddMemberToRole: {
          member_id: 'test05.onsocial.testnet',
          role: 'guardians',
        },
      },
      status: 'Approved',
      vote_counts: { guardians: ['2', '0', '0'] },
      votes: {
        'greenghost.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1',
    };
    const currentPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const addApp: ProtocolApplication = {
      app_id: 'protocol-proposal-37',
      label: 'Join',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'join',
      protocol_subject: 'test05.onsocial.testnet',
      governance_proposal: {
        proposal_id: 37,
        status: 'Approved',
        description: addProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: addProposal.submission_time,
        snapshot: addProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: addApp,
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: currentPolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.eligibleVoters).toEqual([
      'greenghost.onsocial.testnet',
      'voter2.onsocial.testnet',
    ]);
  });

  it('shows vote-time 2/3 on approved remove-member when leaver did not vote', () => {
    const removeProposal: ProtocolDaoProposal = {
      id: 55,
      proposer: 'greenghost.onsocial.testnet',
      description: 'Remove from Guardians',
      kind: {
        RemoveMemberFromRole: {
          member_id: 'berrysamba.testnet',
          role: 'guardians',
        },
      },
      status: 'Approved',
      vote_counts: { guardians: ['2', '0', '0'] },
      votes: {
        'voter1.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1',
    };
    const postRemovalPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: ['voter1.onsocial.testnet', 'voter2.onsocial.testnet'],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const removeApp: ProtocolApplication = {
      app_id: 'protocol-proposal-55',
      label: 'Leave',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'leave',
      protocol_subject: 'berrysamba.testnet',
      governance_proposal: {
        proposal_id: 55,
        status: 'Approved',
        description: removeProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: removeProposal.submission_time,
        snapshot: removeProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: removeApp,
      accountId: 'voter1.onsocial.testnet',
      daoPolicy: postRemovalPolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(3);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.approveVotes).toBe(2);
    expect(view.eligibleVoters).toEqual([
      'voter1.onsocial.testnet',
      'voter2.onsocial.testnet',
      'berrysamba.testnet',
    ]);
  });

  it('shows vote-time 2/3 on approved remove when subject later left and council grew', () => {
    const removeProposal: ProtocolDaoProposal = {
      id: 38,
      proposer: 'berrysamba.testnet',
      description: 'Remove test05 from guardians',
      kind: {
        RemoveMemberFromRole: {
          member_id: 'test05.onsocial.testnet',
          role: 'guardians',
        },
      },
      status: 'Approved',
      vote_counts: { guardians: ['2', '0', '0'] },
      votes: {
        'test05.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1',
    };
    const currentPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const removeApp: ProtocolApplication = {
      app_id: 'protocol-proposal-38',
      label: 'Leave',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'leave',
      protocol_subject: 'test05.onsocial.testnet',
      governance_proposal: {
        proposal_id: 38,
        status: 'Approved',
        description: removeProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: removeProposal.submission_time,
        snapshot: removeProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: removeApp,
      accountId: 'voter2.onsocial.testnet',
      daoPolicy: currentPolicy,
    });
    expect(view.votingProgress.totalWeight).toBe(3);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.eligibleVoters).toEqual([
      'greenghost.onsocial.testnet',
      'voter2.onsocial.testnet',
      'test05.onsocial.testnet',
    ]);
    expect(view.eligibleVoters).not.toContain('berrysamba.testnet');
  });

  it('shows vote-time 2/2 when legacy token vote_counts only include the all role', () => {
    const upgradeProposal: ProtocolDaoProposal = {
      id: 14,
      proposer: 'greenghost.onsocial.testnet',
      description:
        'Upgrade rewards contract by published code hash (250 TGas, cleaned artifact)',
      kind: {
        FunctionCall: {
          receiver_id: 'rewards.onsocial.testnet',
          actions: [],
        },
      },
      status: 'Approved',
      vote_counts: {
        all: ['2000000000000000000000', '0', '0'],
      },
      votes: {
        'greenghost.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1773328609709106241',
    };
    const currentPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const upgradeApp: ProtocolApplication = {
      app_id: 'protocol-proposal-14',
      label: 'Upgrade',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'upgrade',
      protocol_target_account: 'rewards.onsocial.testnet',
      protocol_target_method: 'update_contract_from_hash',
      governance_proposal: {
        proposal_id: 14,
        status: 'Approved',
        description: upgradeProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: upgradeProposal.submission_time,
        snapshot: upgradeProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: upgradeApp,
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: currentPolicy,
    });
    expect(view.approveVotes).toBe(2);
    expect(view.rejectVotes).toBe(0);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.eligibleVoters).toEqual([
      'greenghost.onsocial.testnet',
      'voter2.onsocial.testnet',
    ]);
  });

  it('shows vote-time 2/2 when feed policy_snapshot uses legacy council role', () => {
    const upgradeProposal: ProtocolDaoProposal = {
      id: 14,
      proposer: 'greenghost.onsocial.testnet',
      description:
        'Upgrade rewards contract by published code hash (250 TGas, cleaned artifact)',
      kind: {
        FunctionCall: {
          receiver_id: 'rewards.onsocial.testnet',
          actions: [],
        },
      },
      status: 'Approved',
      vote_counts: {
        all: ['2000000000000000000000', '0', '0'],
      },
      votes: {
        'greenghost.onsocial.testnet': 'Approve',
        'voter2.onsocial.testnet': 'Approve',
      },
      submission_time: '1773328609709106241',
      policy_snapshot: {
        roles: [
          {
            name: 'council',
            kind: {
              Group: ['greenghost.onsocial.testnet', 'voter2.onsocial.testnet'],
            },
          },
        ],
      },
    };
    const currentPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const upgradeApp: ProtocolApplication = {
      app_id: 'protocol-proposal-14',
      label: 'Upgrade',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'upgrade',
      governance_proposal: {
        proposal_id: 14,
        status: 'Approved',
        description: upgradeProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: upgradeProposal.submission_time,
        snapshot: upgradeProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: upgradeApp,
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: currentPolicy,
    });
    expect(view.approveVotes).toBe(2);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
  });

  it('shows vote-time 1/1 on founding proposals when only one guardian existed', () => {
    const foundingProposal: ProtocolDaoProposal = {
      id: 0,
      proposer: 'greenghost.onsocial.testnet',
      description: 'Set governance staking contract',
      kind: {
        SetStakingContract: {
          staking_id: 'staking-governance.onsocial.testnet',
        },
      },
      status: 'Approved',
      vote_counts: { council: ['1', '0', '0'] },
      votes: {
        'greenghost.onsocial.testnet': 'Approve',
      },
      submission_time: '1773316571093161525',
    };
    const currentPolicy: ProtocolDaoPolicy = {
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: [
              'greenghost.onsocial.testnet',
              'voter2.onsocial.testnet',
              'berrysamba.testnet',
            ],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const foundingApp: ProtocolApplication = {
      app_id: 'protocol-proposal-0',
      label: 'Staking',
      status: 'approved',
      description: null,
      created_at: '1',
      protocol_kind: 'staking',
      governance_proposal: {
        proposal_id: 0,
        status: 'Approved',
        description: foundingProposal.description,
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: foundingProposal.submission_time,
        snapshot: foundingProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: foundingApp,
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: currentPolicy,
    });
    expect(view.approveVotes).toBe(1);
    expect(view.votingProgress.totalWeight).toBe(1);
    expect(view.votingProgress.threshold).toBe(1);
    expect(view.eligibleVoters).toEqual(['greenghost.onsocial.testnet']);
  });

  it('shows votes-in state when threshold is met during review', () => {
    const passedProposal: ProtocolDaoProposal = {
      ...proposal,
      vote_counts: { council: ['2', '0', '0'] },
      votes: {
        'alice.testnet': 'Approve',
        'bob.testnet': 'Approve',
      },
    };
    const passedApp: ProtocolApplication = {
      ...application,
      governance_proposal: {
        ...application.governance_proposal!,
        snapshot: passedProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: passedApp,
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.statusLabel).toBe('Votes in');
    expect(view.statusTone).toBe('approved');
    expect(view.canFinalize).toBe(true);
  });

  it('enables finalize after the review window closes', () => {
    const expiredProposal: ProtocolDaoProposal = {
      ...proposal,
      status: 'Expired',
    };
    const expiredApp: ProtocolApplication = {
      ...application,
      governance_proposal: {
        ...application.governance_proposal!,
        status: 'Expired',
        snapshot: expiredProposal,
      },
    };
    const view = deriveProtocolProposalView({
      application: expiredApp,
      accountId: 'alice.testnet',
      daoPolicy: policy,
    });
    expect(view.canFinalize).toBe(true);
    expect(view.finalizeLabel).toBe('Finalize');
    expect(view.canApprove).toBe(false);
  });
});

describe('protocol proposal conclude + monotonic merge', () => {
  const twoCouncil: ProtocolDaoPolicy = {
    proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
    default_vote_policy: {
      quorum: '0',
      threshold: [1, 2],
      weight_kind: 'RoleWeight',
    },
    roles: [
      {
        name: 'council',
        kind: { Group: ['alice.testnet', 'bob.testnet'] },
        permissions: [
          '*:VoteApprove',
          '*:VoteReject',
          '*:VoteRemove',
          '*:Finalize',
        ],
      },
    ],
  };

  const soloCouncil: ProtocolDaoPolicy = {
    ...twoCouncil,
    roles: [
      {
        name: 'council',
        kind: { Group: ['alice.testnet'] },
        permissions: [
          '*:VoteApprove',
          '*:VoteReject',
          '*:VoteRemove',
          '*:Finalize',
        ],
      },
    ],
  };

  function openProposal(
    kind: Record<string, unknown>,
    votes: ProtocolDaoProposal['votes'] = {},
    vote_counts: ProtocolDaoProposal['vote_counts'] = {
      council: ['0', '0', '0'],
    }
  ): ProtocolDaoProposal {
    return {
      id: 44,
      proposer: 'alice.testnet',
      description: 'Board action',
      kind,
      status: 'InProgress',
      vote_counts,
      votes,
      submission_time: String(BigInt(Date.now()) * 1_000_000n),
    };
  }

  it('concludes 1-of-1 reject as Rejected for any kind', () => {
    for (const kind of [
      { FunctionCall: { receiver_id: 'boost.onsocial.testnet' } },
      { Transfer: { token_id: '', receiver_id: 'bob.testnet', amount: '1' } },
      { ChangeConfig: { name: 'OnSocial' } },
      { AddMemberToRole: { member_id: 'berry.testnet', role: 'council' } },
    ]) {
      const next = applyOptimisticVote(
        openProposal(kind),
        'alice.testnet',
        'Reject',
        soloCouncil
      );
      expect(next.status).toBe('Rejected');
      expect(next.votes['alice.testnet']).toBe('Reject');
    }
  });

  it('concludes 1-of-1 approve as Approved', () => {
    const next = applyOptimisticVote(
      openProposal({ Vote: {} }),
      'alice.testnet',
      'Approve',
      soloCouncil
    );
    expect(next.status).toBe('Approved');
  });

  it('concludes 1-of-1 remove as Removed', () => {
    const next = applyOptimisticVote(
      openProposal({ Vote: {} }),
      'alice.testnet',
      'Remove',
      soloCouncil
    );
    expect(next.status).toBe('Removed');
  });

  it('rejects 2-of-2 when one reject makes passage impossible', () => {
    const next = applyOptimisticVote(
      openProposal({ Transfer: {} }),
      'alice.testnet',
      'Reject',
      twoCouncil
    );
    expect(next.status).toBe('Rejected');
    expect(sumVoteCounts(next.vote_counts, 1)).toBe(1);
  });

  it('keeps 2-of-2 in review after a single approve', () => {
    const next = applyOptimisticVote(
      openProposal({ Transfer: {} }),
      'alice.testnet',
      'Approve',
      twoCouncil
    );
    expect(next.status).toBe('InProgress');
    expect(sumVoteCounts(next.vote_counts, 0)).toBe(1);
  });

  it('keeps 2-of-2 in review after a single remove', () => {
    const next = applyOptimisticVote(
      openProposal({ Transfer: {} }),
      'alice.testnet',
      'Remove',
      twoCouncil
    );
    expect(next.status).toBe('InProgress');
    expect(sumVoteCounts(next.vote_counts, 2)).toBe(1);
  });

  it('concludes 2-of-2 remove when the second remove lands', () => {
    const first = applyOptimisticVote(
      openProposal({ Transfer: {} }),
      'alice.testnet',
      'Remove',
      twoCouncil
    );
    const next = applyOptimisticVote(
      first,
      'bob.testnet',
      'Remove',
      twoCouncil
    );
    expect(next.status).toBe('Removed');
    expect(sumVoteCounts(next.vote_counts, 2)).toBe(2);
  });

  it('does not conclude TokenWeight proposals locally', () => {
    const tokenPolicy: ProtocolDaoPolicy = {
      ...soloCouncil,
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'TokenWeight',
      },
    };
    const next = applyOptimisticVote(
      openProposal({ Vote: {} }),
      'alice.testnet',
      'Reject',
      tokenPolicy
    );
    expect(next.status).toBe('InProgress');
    expect(next.votes['alice.testnet']).toBe('Reject');
  });

  it('finalizes an expired open proposal as Rejected when threshold is unmet', () => {
    const finalized = applyOptimisticFinalize(
      openProposal(
        { Vote: {} },
        { 'bob.testnet': 'Reject' },
        { council: ['0', '1', '0'] }
      ),
      twoCouncil
    );
    expect(finalized.status).toBe('Rejected');
  });

  it('does not rewind a concluded reject when a sparse indexer row arrives', () => {
    const rejected = applyOptimisticVote(
      openProposal({ FunctionCall: {} }),
      'alice.testnet',
      'Reject',
      soloCouncil
    );
    const stale = openProposal({ FunctionCall: {} });
    expect(shouldAdoptProtocolProposalSnapshot(rejected, stale)).toBe(false);
    const merged = mergeProtocolProposalSnapshot(rejected, stale);
    expect(merged?.status).toBe('Rejected');
    expect(merged?.votes['alice.testnet']).toBe('Reject');
    expect(sumVoteCounts(merged?.vote_counts, 1)).toBe(1);
  });

  it('unions votes when two snapshots disagree instead of dropping one voter', () => {
    const aliceReject = applyOptimisticVote(
      openProposal({ Vote: {} }),
      'alice.testnet',
      'Reject',
      twoCouncil
    );
    const bobApprove: ProtocolDaoProposal = {
      ...openProposal({ Vote: {} }),
      votes: { 'bob.testnet': 'Approve' },
      vote_counts: { council: ['1', '0', '0'] },
    };
    const merged = mergeProtocolProposalSnapshot(aliceReject, bobApprove);
    expect(merged?.votes['alice.testnet']).toBe('Reject');
    expect(merged?.votes['bob.testnet']).toBe('Approve');
    expect(sumVoteCounts(merged?.vote_counts, 0)).toBe(1);
    expect(sumVoteCounts(merged?.vote_counts, 1)).toBe(1);
    expect(merged?.status).toBe('Rejected');
  });

  it('keeps confirmed votes when the feed reuses a different app_id', () => {
    const optimistic = applyOptimisticVote(
      openProposal({ Transfer: {} }),
      'alice.testnet',
      'Reject',
      soloCouncil
    );
    const currentApp: ProtocolApplication = {
      app_id: 'indexer-uuid-9',
      label: 'Transfer',
      status: 'approved',
      description: null,
      created_at: '1',
      governance_proposal: {
        proposal_id: 44,
        status: 'Rejected',
        description: 'Board action',
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: optimistic.submission_time,
        snapshot: optimistic,
      },
    };
    const staleFeedApp: ProtocolApplication = {
      app_id: 'protocol-proposal-44',
      label: 'Transfer',
      status: 'approved',
      description: null,
      created_at: '1',
      governance_proposal: {
        proposal_id: 44,
        status: 'InProgress',
        description: 'Board action',
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: optimistic.submission_time,
        snapshot: openProposal({ Transfer: {} }),
      },
    };
    const merged = mergeProtocolFeedApplications([currentApp], [staleFeedApp]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.app_id).toBe('protocol-proposal-44');
    expect(merged[0]?.governance_proposal?.snapshot?.status).toBe('Rejected');
    expect(
      merged[0]?.governance_proposal?.snapshot?.votes?.['alice.testnet']
    ).toBe('Reject');
  });

  it('keeps a confirmed row the incoming feed omitted', () => {
    const optimistic = applyOptimisticVote(
      openProposal({ Vote: {} }),
      'alice.testnet',
      'Approve',
      soloCouncil
    );
    const currentApp: ProtocolApplication = {
      app_id: 'protocol-proposal-44',
      label: 'Signal',
      status: 'approved',
      description: null,
      created_at: '1',
      governance_proposal: {
        proposal_id: 44,
        status: 'Approved',
        description: 'Board action',
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: optimistic.submission_time,
        snapshot: optimistic,
      },
    };
    const other: ProtocolApplication = {
      ...currentApp,
      app_id: 'protocol-proposal-1',
      governance_proposal: {
        ...currentApp.governance_proposal!,
        proposal_id: 1,
        snapshot: { ...openProposal({ Vote: {} }), id: 1 },
      },
    };
    const merged = mergeProtocolFeedApplications([currentApp], [other]);
    expect(merged.map((row) => row.app_id)).toEqual([
      'protocol-proposal-1',
      'protocol-proposal-44',
    ]);
    expect(
      merged.find((row) => row.app_id === 'protocol-proposal-44')
        ?.governance_proposal?.snapshot?.status
    ).toBe('Approved');
  });

  it('leaves an unmet RoleWeight proposal InProgress', () => {
    expect(
      concludeProtocolProposal(
        openProposal(
          { Vote: {} },
          { 'alice.testnet': 'Approve' },
          { council: ['1', '0', '0'] }
        ),
        twoCouncil
      ).status
    ).toBe('InProgress');
  });

  it('keeps 2/2 on a Removed stub when live policy freezes the council', () => {
    const thin: ProtocolApplication = {
      app_id: 'protocol-proposal-15',
      label: '#15',
      status: 'approved',
      description: 'Register hub neon-echo-collective for Test DAO 21.',
      created_at: '1',
      governance_proposal: {
        proposal_id: 15,
        status: 'InProgress',
        description: 'Register hub neon-echo-collective for Test DAO 21.',
        dao_account: GOVERNANCE_DAO_ACCOUNT,
        tx_hash: null,
        submitted_at: '1',
        snapshot: {
          id: 15,
          proposer: 'test03.onsocial.testnet',
          description: 'Register hub neon-echo-collective for Test DAO 21.',
          kind: { FunctionCall: { receiver_id: 'scarces.onsocial.testnet' } },
          status: 'InProgress',
          vote_counts: { council: ['0', '0', '1'] },
          votes: { 'alice.testnet': 'Remove' },
          submission_time: '1',
          policy_snapshot: null,
        },
      },
    };
    const stub = buildProtocolRemovedFromChainApplication(
      15,
      GOVERNANCE_DAO_ACCOUNT,
      thin,
      twoCouncil
    );
    const view = deriveProtocolProposalView({
      application: stub,
      accountId: 'alice.testnet',
      daoPolicy: twoCouncil,
    });
    expect(view.status).toBe('Removed');
    expect(view.removeVotes).toBe(1);
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    expect(view.headline).toContain('neon-echo-collective');
  });

  it('shows 2/2 pool on a snapshot-less Removed stub once live policy is passed', () => {
    const stub = buildProtocolRemovedFromChainApplication(
      15,
      GOVERNANCE_DAO_ACCOUNT,
      {
        app_id: 'protocol-proposal-15',
        label: '#15',
        status: 'rejected',
        description: 'Register hub neon-echo-collective for Test DAO 21.',
        created_at: '1',
        protocol_target_method: 'removed',
        governance_proposal: {
          proposal_id: 15,
          status: 'Removed',
          description: 'Register hub neon-echo-collective for Test DAO 21.',
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: '1',
          kind: { Removed: null },
          snapshot: {
            id: 15,
            proposer: 'test03.onsocial.testnet',
            description: 'Register hub neon-echo-collective for Test DAO 21.',
            kind: { Removed: null },
            status: 'Removed',
            vote_counts: { council: ['0', '0', '1'] },
            votes: { 'alice.testnet': 'Remove' },
            submission_time: '1',
            policy_snapshot: null,
          },
        },
      }
    );
    expect(stub.governance_proposal?.snapshot?.policy_snapshot).toBeNull();
    const view = deriveProtocolProposalView({
      application: stub,
      accountId: 'alice.testnet',
      daoPolicy: twoCouncil,
    });
    expect(view.votingProgress.totalWeight).toBe(2);
    expect(view.votingProgress.threshold).toBe(2);
    // Observed ballots only — never invent the second Remove seat.
    expect(view.removeVotes).toBe(1);
    expect(view.voteEntries).toHaveLength(1);
  });

  it('does not invent Did not vote when a Removed stub is missing Remove ballots', () => {
    const view = deriveProtocolProposalView({
      application: {
        app_id: 'protocol-proposal-15',
        label: '#15',
        status: 'rejected',
        description: 'Register hub neon-echo-collective for Test DAO 21.',
        created_at: '1',
        protocol_target_method: 'removed',
        governance_proposal: {
          proposal_id: 15,
          status: 'Removed',
          description: 'Register hub neon-echo-collective for Test DAO 21.',
          dao_account: GOVERNANCE_DAO_ACCOUNT,
          tx_hash: null,
          submitted_at: '1',
          kind: { Removed: null },
          snapshot: {
            id: 15,
            proposer: 'test03.onsocial.testnet',
            description: 'Register hub neon-echo-collective for Test DAO 21.',
            kind: { Removed: null },
            status: 'Removed',
            vote_counts: { council: ['0', '0', '1'] },
            votes: { 'test03.onsocial.testnet': 'Remove' },
            submission_time: '1',
            policy_snapshot: null,
          },
        },
      },
      accountId: 'greenghost.onsocial.testnet',
      daoPolicy: {
        ...twoCouncil,
        roles: [
          {
            name: 'council',
            kind: {
              Group: ['greenghost.onsocial.testnet', 'test03.onsocial.testnet'],
            },
            permissions: [
              '*:VoteApprove',
              '*:VoteReject',
              '*:VoteRemove',
              '*:Finalize',
            ],
          },
        ],
      },
    });
    expect(view.status).toBe('Removed');
    expect(view.votingProgress.threshold).toBe(2);
    expect(
      resolveProtocolVoterAbstainers({
        status: view.status,
        eligibleVoters: view.eligibleVoters,
        voteEntries: view.voteEntries,
        removeThreshold: view.votingProgress.threshold,
      })
    ).toEqual([]);
    expect(
      protocolVotersPoolDenominatorVisible({
        status: view.status,
        voteCount: view.voteEntries.length,
        poolSize: view.votingProgress.totalWeight ?? 0,
        removeThreshold: view.votingProgress.threshold,
        removeBallots: 1,
      })
    ).toBe(false);
  });
});
