import { describe, expect, it } from 'vitest';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import {
  buildDaoHubPublishReviewProposalPayload,
  buildDaoHubRegisterProposalPayload,
  buildDaoHubRosterProposalPayload,
  buildDaoHubSetConfigProposalPayload,
  buildDaoHubTransferProposalPayload,
  formatDaoHubRegisterDescription,
  hubNameFromMetadata,
  DAO_HUB_SCARCES_CALL_GAS,
} from './dao-hub-scarces-proposal';
import { scarcesContractIdForNetwork } from '@/features/scarces/drop-compose-draft';

function decodeAction(payload: ProtocolProposalPayload) {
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
  const action = kind.FunctionCall.actions[0]!;
  expect(kind.FunctionCall.receiver_id).toBe(scarcesContractIdForNetwork());
  expect(action.method_name).toBe('execute');
  expect(action.deposit).toBe('1');
  expect(action.gas).toBe(DAO_HUB_SCARCES_CALL_GAS);
  return JSON.parse(
    Buffer.from(action.args, 'base64').toString('utf8')
  ) as { request: { action: Record<string, unknown> } };
}

describe('dao hub scarces Call payloads', () => {
  it('formats register descriptions with the hub display name', () => {
    expect(hubNameFromMetadata('{"name":"Neon Echo"}')).toBe('Neon Echo');
    expect(
      formatDaoHubRegisterDescription({
        appId: 'neon-echo-collective',
        hubName: 'Neon Echo',
        daoLabel: 'Test DAO 21',
      })
    ).toBe('Register hub Neon Echo (neon-echo-collective) for Test DAO 21.');
    expect(
      formatDaoHubRegisterDescription({
        appId: 'neon-echo-collective',
        daoLabel: 'Test DAO 21',
      })
    ).toBe('Register hub neon-echo-collective for Test DAO 21.');
  });

  it('registers, sets config, transfers, and mutates roster / publish review', () => {
    const register = buildDaoHubRegisterProposalPayload({
      appId: 'Midnight-Records',
      primarySaleBps: 250,
      creatorAccess: 'approval',
      metadata: JSON.stringify({ name: 'Midnight Records' }),
      daoLabel: 'Guild',
    });
    expect(register.proposal.description).toBe(
      'Register hub Midnight Records (midnight-records) for Guild.'
    );
    expect(decodeAction(register).request.action).toMatchObject({
      type: 'register_app',
      app_id: 'midnight-records',
      primary_sale_bps: 250,
      creator_access: 'approval',
    });

    expect(
      decodeAction(
        buildDaoHubSetConfigProposalPayload({
          appId: 'midnight-records',
          primarySaleBps: 100,
          creatorAccess: 'open',
        })
      ).request.action
    ).toEqual({
      type: 'set_app_config',
      app_id: 'midnight-records',
      primary_sale_bps: 100,
      creator_access: 'open',
    });

    expect(
      decodeAction(
        buildDaoHubTransferProposalPayload({
          appId: 'midnight-records',
          newOwner: 'alice.near',
          stayAs: 'moderator',
        })
      ).request.action
    ).toEqual({
      type: 'transfer_app_ownership',
      app_id: 'midnight-records',
      new_owner: 'alice.near',
      stay_as: 'moderator',
    });

    expect(
      decodeAction(
        buildDaoHubRosterProposalPayload({
          appId: 'midnight-records',
          accountId: 'bob.near',
          actionId: 'make-moderator',
        })
      ).request.action
    ).toEqual({
      type: 'add_moderator',
      app_id: 'midnight-records',
      account_id: 'bob.near',
    });

    expect(
      decodeAction(
        buildDaoHubPublishReviewProposalPayload({
          appId: 'midnight-records',
          accountId: 'carol.near',
          kind: 'decline',
        })
      ).request.action
    ).toEqual({
      type: 'decline_publish_request',
      app_id: 'midnight-records',
      account_id: 'carol.near',
    });
  });

  it('rejects empty set-config proposals', () => {
    expect(() =>
      buildDaoHubSetConfigProposalPayload({ appId: 'midnight-records' })
    ).toThrow(/no hub settings/i);
  });
});
