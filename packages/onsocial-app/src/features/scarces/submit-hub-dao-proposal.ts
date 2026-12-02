import type { NearWalletBase } from '@hot-labs/near-connect';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import { submitProtocolProposal } from '@/features/protocol/protocol-create';
import {
  txToastGovError,
  txToastGovPending,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';

type TrackTransaction = (input: {
  txHashes: string[];
  submittedMessage: string;
  successMessage: string;
  failureMessage: string;
}) => Promise<boolean>;

/**
 * Submit a DAO Call that mutates a DAO-owned hub via scarces `execute`.
 */
export async function submitHubDaoProposal(opts: {
  daoAccountId: string;
  accountId: string;
  wallet: NearWalletBase;
  payload: ProtocolProposalPayload;
  actionLabel: string;
  trackTransaction: TrackTransaction;
}): Promise<{ confirmed: boolean; proposalId: number | null }> {
  const response = await submitProtocolProposal({
    daoAccountId: opts.daoAccountId,
    accountId: opts.accountId,
    wallet: opts.wallet,
    payload: opts.payload,
  });
  const confirmed = await opts.trackTransaction({
    txHashes: response.txHashes,
    submittedMessage: txToastGovPending.actionSubmitted(opts.actionLabel),
    successMessage: txToastGovSuccess.actionProposed(opts.actionLabel),
    failureMessage: txToastGovError.actionFailed(opts.actionLabel),
  });
  return {
    confirmed,
    proposalId: confirmed ? (response.proposalId ?? null) : null,
  };
}
