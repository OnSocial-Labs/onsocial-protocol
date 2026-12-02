import type { NearWalletBase } from '@hot-labs/near-connect';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { extractNearTransactionHashes } from '@/lib/app-near-rpc';
import type { ProtocolDaoAction } from '@/features/protocol/types';

/** Vote-only / local execute — clears wallet High Gas banner (< 300 TGas). */
export const ACT_PROPOSAL_GAS_VOTE = '100000000000000';

/**
 * Cap for Approve/Finalize that may run nested Calls.
 * Stay under 300 TGas so wallets do not show High Gas.
 */
export const ACT_PROPOSAL_GAS_MAX = '280000000000000';

/** Headroom above summed FunctionCall action gas for DAO vote + promise setup. */
const ACT_PROPOSAL_EXECUTE_OVERHEAD = 50_000_000_000_000n;

function nestedFunctionCallGas(kind: Record<string, unknown>): bigint {
  const fc = kind.FunctionCall;
  if (!fc || typeof fc !== 'object') return 0n;
  const actions = (fc as { actions?: unknown }).actions;
  if (!Array.isArray(actions)) return 0n;
  let sum = 0n;
  for (const action of actions) {
    if (!action || typeof action !== 'object') continue;
    const gas = (action as { gas?: unknown }).gas;
    if (typeof gas === 'string' && /^\d+$/.test(gas)) {
      sum += BigInt(gas);
      continue;
    }
    if (typeof gas === 'number' && Number.isFinite(gas) && gas >= 0) {
      sum += BigInt(Math.trunc(gas));
    }
  }
  return sum;
}

/**
 * Kind-aware outer gas for `act_proposal`.
 * Reject/Remove never execute Calls → vote gas.
 * Approve/Finalize may execute → nested FunctionCall gas + overhead, capped.
 */
export function resolveActProposalGas(
  action: ProtocolDaoAction,
  proposalKind: Record<string, unknown>
): string {
  if (action === 'VoteReject' || action === 'VoteRemove') {
    return ACT_PROPOSAL_GAS_VOTE;
  }

  const nested = nestedFunctionCallGas(proposalKind);
  if (nested === 0n) {
    return ACT_PROPOSAL_GAS_VOTE;
  }

  const needed = nested + ACT_PROPOSAL_EXECUTE_OVERHEAD;
  const max = BigInt(ACT_PROPOSAL_GAS_MAX);
  const min = BigInt(ACT_PROPOSAL_GAS_VOTE);
  if (needed > max) return ACT_PROPOSAL_GAS_MAX;
  if (needed < min) return ACT_PROPOSAL_GAS_VOTE;
  return needed.toString();
}

export async function actOnProtocolProposal(opts: {
  wallet: NearWalletBase;
  accountId: string;
  daoAccountId: string;
  proposalId: number;
  action: ProtocolDaoAction;
  proposalKind: Record<string, unknown>;
}): Promise<string[]> {
  const gas = resolveActProposalGas(opts.action, opts.proposalKind);
  const result = await opts.wallet.signAndSendTransaction({
    network: ACTIVE_NEAR_NETWORK,
    signerId: opts.accountId,
    receiverId: opts.daoAccountId,
    actions: [
      {
        type: 'FunctionCall',
        params: {
          methodName: 'act_proposal',
          args: {
            id: opts.proposalId,
            action: opts.action,
            proposal: opts.proposalKind,
          },
          gas,
          deposit: '0',
        },
      },
    ],
  });
  return extractNearTransactionHashes(result);
}
