import { describe, expect, it } from 'vitest';
import {
  buildDaoBoostCollectProposalPayload,
  buildDaoBoostExtendProposalPayload,
  buildDaoBoostLockProposalPayload,
  buildDaoBoostRenewProposalPayload,
  buildDaoBoostUnlockProposalPayload,
} from './dao-boost-lock';
import {
  BOOST_CONTRACT,
  GOVERNANCE_DAO_ACCOUNT,
  SOCIAL_TOKEN_CONTRACT,
  TREASURY_DAO_ACCOUNT,
} from '@/lib/app-config';

const COMMUNITY_DAO = 'guild.sputnik-dao.testnet';

function decodeAction(payload: {
  proposal: { kind: unknown };
}): { method: string; receiver: string; args: Record<string, unknown> } {
  const kind = payload.proposal.kind as {
    FunctionCall: {
      receiver_id: string;
      actions: Array<{ method_name: string; args: string }>;
    };
  };
  const action = kind.FunctionCall.actions[0]!;
  return {
    receiver: kind.FunctionCall.receiver_id,
    method: action.method_name,
    args: JSON.parse(
      Buffer.from(action.args, 'base64').toString('utf8')
    ) as Record<string, unknown>,
  };
}

describe('buildDaoBoostLockProposalPayload', () => {
  it('builds ft_transfer_call lock to the boost contract', () => {
    const amount = '100000000000000000000'; // 100 SOCIAL
    const payload = buildDaoBoostLockProposalPayload({
      daoAccountId: COMMUNITY_DAO,
      amountYocto: amount,
      months: 12,
      daoLabel: 'Guild',
    });
    const decoded = decodeAction(payload);
    expect(decoded.receiver).toBe(SOCIAL_TOKEN_CONTRACT);
    expect(decoded.method).toBe('ft_transfer_call');
    expect(decoded.args.receiver_id).toBe(BOOST_CONTRACT);
    expect(decoded.args.amount).toBe(amount);
    expect(JSON.parse(String(decoded.args.msg))).toEqual({
      action: 'lock',
      months: 12,
    });
    expect(payload.proposal.description).toContain('Guild');
  });

  it('rejects amounts below the Boost minimum', () => {
    expect(() =>
      buildDaoBoostLockProposalPayload({
        daoAccountId: COMMUNITY_DAO,
        amountYocto: '1',
        months: 12,
      })
    ).toThrow(/minimum/i);
  });

  it('rejects Governance and Treasury DAOs', () => {
    expect(() =>
      buildDaoBoostLockProposalPayload({
        daoAccountId: GOVERNANCE_DAO_ACCOUNT,
        amountYocto: '100000000000000000000',
        months: 12,
      })
    ).toThrow(/Governance and Treasury/i);
    expect(() =>
      buildDaoBoostCollectProposalPayload({
        daoAccountId: TREASURY_DAO_ACCOUNT,
      })
    ).toThrow(/Governance and Treasury/i);
  });
});

describe('DAO Boost lifecycle proposals', () => {
  it('builds claim_rewards / unlock / renew / extend Calls on boost', () => {
    expect(
      decodeAction(
        buildDaoBoostCollectProposalPayload({ daoAccountId: COMMUNITY_DAO })
      )
    ).toMatchObject({
      receiver: BOOST_CONTRACT,
      method: 'claim_rewards',
      args: {},
    });
    expect(
      decodeAction(
        buildDaoBoostUnlockProposalPayload({ daoAccountId: COMMUNITY_DAO })
      )
    ).toMatchObject({
      receiver: BOOST_CONTRACT,
      method: 'unlock',
    });
    expect(
      decodeAction(
        buildDaoBoostRenewProposalPayload({ daoAccountId: COMMUNITY_DAO })
      )
    ).toMatchObject({
      receiver: BOOST_CONTRACT,
      method: 'renew_lock',
    });
    expect(
      decodeAction(
        buildDaoBoostExtendProposalPayload({
          daoAccountId: COMMUNITY_DAO,
          months: 24,
        })
      )
    ).toMatchObject({
      receiver: BOOST_CONTRACT,
      method: 'extend_lock',
      args: { months: 24 },
    });
  });
});
