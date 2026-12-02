/**
 * Hub register Call — shared scarces execute builders live in
 * `dao-hub-scarces-proposal.ts`. This file keeps the register import path.
 */
export {
  buildDaoHubRegisterProposalPayload,
  formatDaoHubRegisterDescription,
  hubNameFromMetadata,
  DAO_HUB_REGISTER_CALL_GAS,
  DAO_HUB_SCARCES_CALL_GAS,
} from '@/features/protocol/dao-hub-scarces-proposal';
