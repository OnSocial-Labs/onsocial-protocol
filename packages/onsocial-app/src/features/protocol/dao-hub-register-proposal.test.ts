import { describe, expect, it } from 'vitest';
import {
  buildDaoHubRegisterProposalPayload,
  DAO_HUB_REGISTER_CALL_GAS,
} from './dao-hub-register-proposal';

describe('dao-hub-register-proposal re-exports', () => {
  it('keeps the register import path for create hub', () => {
    expect(DAO_HUB_REGISTER_CALL_GAS).toBe('100000000000000');
    expect(
      buildDaoHubRegisterProposalPayload({
        appId: 'ok-hub',
        primarySaleBps: 0,
        creatorAccess: 'open',
        metadata: '{"name":"Ok"}',
      }).proposal.description
    ).toBe('Register hub Ok (ok-hub) for DAO.');
  });
});
