import { describe, expect, it } from 'vitest';
import {
  ACT_PROPOSAL_GAS_MAX,
  ACT_PROPOSAL_GAS_VOTE,
  resolveActProposalGas,
} from '@/features/protocol/protocol-act';

describe('resolveActProposalGas', () => {
  it('uses vote gas for Reject and Remove', () => {
    const callKind = {
      FunctionCall: {
        receiver_id: 'social.near',
        actions: [{ method_name: 'set', gas: '150000000000000' }],
      },
    };
    expect(resolveActProposalGas('VoteReject', callKind)).toBe(
      ACT_PROPOSAL_GAS_VOTE
    );
    expect(resolveActProposalGas('VoteRemove', callKind)).toBe(
      ACT_PROPOSAL_GAS_VOTE
    );
  });

  it('uses vote gas for Approve/Finalize on local kinds', () => {
    expect(
      resolveActProposalGas('VoteApprove', {
        AddMemberToRole: { member_id: 'a.near', role: 'council' },
      })
    ).toBe(ACT_PROPOSAL_GAS_VOTE);
    expect(
      resolveActProposalGas('Finalize', { Transfer: { token_id: '', receiver_id: 'a.near', amount: '1' } })
    ).toBe(ACT_PROPOSAL_GAS_VOTE);
  });

  it('budgets Approve/Finalize from nested Call gas under 300 TGas', () => {
    const kind = {
      FunctionCall: {
        receiver_id: 'social.near',
        actions: [{ method_name: 'set', gas: '100000000000000' }],
      },
    };
    const gas = resolveActProposalGas('VoteApprove', kind);
    expect(gas).toBe('150000000000000');
    expect(BigInt(gas)).toBeLessThan(300_000_000_000_000n);

    const heavy = {
      FunctionCall: {
        receiver_id: 'x.near',
        actions: [
          { method_name: 'a', gas: '150000000000000' },
          { method_name: 'b', gas: '150000000000000' },
        ],
      },
    };
    expect(resolveActProposalGas('Finalize', heavy)).toBe(ACT_PROPOSAL_GAS_MAX);
    expect(BigInt(ACT_PROPOSAL_GAS_MAX)).toBeLessThan(300_000_000_000_000n);
  });
});
