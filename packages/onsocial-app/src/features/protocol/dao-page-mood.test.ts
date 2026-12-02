import { describe, expect, it } from 'vitest';
import {
  buildDaoPageMoodProposalPayload,
  buildDaoPremiumMoodProposePayloads,
  daoPageMoodNeedsUnlock,
  daoPageMoodUnlockPriceYocto,
} from './dao-page-mood';
import {
  SOCIAL_SPEND_CONTRACT,
  SOCIAL_TOKEN_CONTRACT,
} from '@/lib/app-config';
import { CORE_CONTRACT } from '@/lib/app-near-contract';

describe('buildDaoPageMoodProposalPayload', () => {
  it('wraps merged page/main mood as a core execute Call', () => {
    const payload = buildDaoPageMoodProposalPayload({
      moodId: 'protocol',
      currentConfig: { template: 'minimal' },
      daoLabel: 'OnSocial Governance',
    });

    expect(payload.proposal.description).toContain('protocol');
    expect(payload.proposal.description).toContain('OnSocial Governance');
    const kind = payload.proposal.kind as {
      FunctionCall: {
        receiver_id: string;
        actions: Array<{
          method_name: string;
          args: string;
          deposit: string;
          gas: string;
        }>;
      };
    };
    expect(kind.FunctionCall.receiver_id).toBe(CORE_CONTRACT);
    expect(kind.FunctionCall.actions[0]?.method_name).toBe('execute');

    const decoded = JSON.parse(
      Buffer.from(kind.FunctionCall.actions[0]!.args, 'base64').toString('utf8')
    ) as {
      request: {
        action: { type: string; data: { 'page/main': string } };
      };
    };
    expect(decoded.request.action.type).toBe('set');
    const pageMain = JSON.parse(decoded.request.action.data['page/main']) as {
      mood?: { id?: string };
      template?: string;
    };
    expect(pageMain.template).toBe('minimal');
    expect(pageMain.mood?.id).toBe('protocol');
  });

  it('records moodUnlocks when batched after treasury spend', () => {
    const payload = buildDaoPageMoodProposalPayload({
      moodId: 'summer',
      currentConfig: { template: 'minimal' },
      recordUnlock: 'summer',
    });
    const kind = payload.proposal.kind as {
      FunctionCall: {
        actions: Array<{ args: string }>;
      };
    };
    const decoded = JSON.parse(
      Buffer.from(kind.FunctionCall.actions[0]!.args, 'base64').toString('utf8')
    ) as {
      request: {
        action: { data: { 'page/main': string } };
      };
    };
    const pageMain = JSON.parse(decoded.request.action.data['page/main']) as {
      mood?: { id?: string };
      moodUnlocks?: Record<string, { since?: number }>;
    };
    expect(pageMain.mood?.id).toBe('summer');
    expect(pageMain.moodUnlocks?.summer?.since).toEqual(expect.any(Number));
  });
});

describe('buildDaoPremiumMoodProposePayloads', () => {
  it('batches treasury unlock spend then page mood write', () => {
    expect(daoPageMoodNeedsUnlock({}, 'summer')).toBe(true);
    expect(daoPageMoodNeedsUnlock({}, 'protocol')).toBe(false);
    expect(BigInt(daoPageMoodUnlockPriceYocto('summer'))).toBeGreaterThan(0n);

    const payloads = buildDaoPremiumMoodProposePayloads({
      moodId: 'summer',
      currentConfig: { template: 'minimal' },
      daoAccountId: 'gov.sputnik-dao.near',
      daoLabel: 'Governance',
    });
    expect(payloads).toHaveLength(2);

    const spend = payloads[0]!.proposal.kind as {
      FunctionCall: {
        receiver_id: string;
        actions: Array<{ method_name: string; args: string; deposit: string }>;
      };
    };
    expect(spend.FunctionCall.receiver_id).toBe(SOCIAL_TOKEN_CONTRACT);
    expect(spend.FunctionCall.actions[0]?.method_name).toBe('ft_transfer_call');
    expect(spend.FunctionCall.actions[0]?.deposit).toBe('1');
    const spendArgs = JSON.parse(
      Buffer.from(spend.FunctionCall.actions[0]!.args, 'base64').toString(
        'utf8'
      )
    ) as {
      receiver_id: string;
      amount: string;
      msg: string;
    };
    expect(spendArgs.receiver_id).toBe(SOCIAL_SPEND_CONTRACT);
    expect(spendArgs.amount).toBe(daoPageMoodUnlockPriceYocto('summer'));
    expect(JSON.parse(spendArgs.msg)).toMatchObject({
      action: 'unlock_page_mood',
      target_type: 'page_mood',
      target_id: 'summer',
      metadata: { page_account_id: 'gov.sputnik-dao.near' },
    });

    const apply = payloads[1]!.proposal.kind as {
      FunctionCall: { receiver_id: string };
    };
    expect(apply.FunctionCall.receiver_id).toBe(CORE_CONTRACT);
  });
});
