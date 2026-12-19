// ---------------------------------------------------------------------------
// NEAR interaction — credit rewards via relayer, view contract state via RPC
// ---------------------------------------------------------------------------

import { config } from '../config/index.js';
import { logger } from '../logger.js';
import { parseDaoProposalViewJson } from './governance-dao-proposal-json.js';
import {
  getBackendNearRpc,
  nearQueryCallFunctionRaw,
} from './near-rpc-client.js';
import { relayRewardsAction, type RewardsAction } from './rewards-relay.js';

/**
 * Credit a reward on-chain via the private rewards relayer endpoint.
 *
 * Uses `?wait=true` so the relayer waits for `broadcast_tx_commit`,
 * giving us ground truth — the credit either landed on-chain or we
 * know it failed.
 *
 * Returns the transaction hash on success, or throws on failure.
 */
export async function creditOnChain(
  accountId: string,
  amount: string,
  source: string,
  appId?: string
): Promise<string> {
  const action: RewardsAction = {
    type: 'credit_reward',
    account_id: accountId,
    amount,
    source,
  };
  if (appId) action.app_id = appId;

  const data = await relayRewardsAction(action);

  if (!data.success) {
    const msg =
      data.error || `Relayer returned ${data.httpStatus} (${data.status})`;
    logger.error({ accountId, amount, source, error: msg }, 'Credit failed');
    throw new Error(msg);
  }

  logger.info(
    {
      accountId,
      amount,
      source,
      appId,
      txHash: data.tx_hash,
      status: data.status,
    },
    'Credit confirmed on-chain'
  );
  return data.tx_hash ?? '';
}

/**
 * Execute a gasless claim for a NEAR user via the private rewards relayer endpoint.
 *
 * Returns the tx hash on success.
 */
export async function claimOnChain(
  accountId: string
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  const data = await relayRewardsAction({
    type: 'claim',
    account_id: accountId,
  });

  if (!data.success) {
    return {
      success: false,
      error:
        data.error || `Relayer returned ${data.httpStatus} (${data.status})`,
    };
  }

  logger.info({ accountId, txHash: data.tx_hash }, 'Claim confirmed on-chain');
  return { success: true, txHash: data.tx_hash };
}

/**
 * View a user's claimable balance on the rewards contract via NEAR RPC.
 */
export async function viewClaimable(accountId: string): Promise<string> {
  return viewMethod<string>('get_claimable', { account_id: accountId });
}

/**
 * View a user's full reward record on the rewards contract.
 *
 * Returns the on-chain `UserRewardView` struct. Since v0.1.x the contract
 * returns U128-wrapped strings for all token amounts, so no quoting hack
 * is needed.
 */
export async function viewUserReward(accountId: string): Promise<{
  claimable: string;
  daily_earned: string;
  last_day: number;
  total_earned: string;
  total_claimed: string;
} | null> {
  return viewMethod<{
    claimable: string;
    daily_earned: string;
    last_day: number;
    total_earned: string;
    total_claimed: string;
  } | null>('get_user_reward', { account_id: accountId });
}

/** View an account's liquid NEAR balance in yoctoNEAR. */
export async function viewAccountBalance(
  accountId: string
): Promise<string | null> {
  try {
    const data = await getBackendNearRpc().call<{ amount?: string }>('query', {
      request_type: 'view_account',
      finality: 'final',
      account_id: accountId,
    });
    if (!data.result || data.error) {
      return null;
    }
    return typeof data.result.amount === 'string' ? data.result.amount : null;
  } catch {
    return null;
  }
}

/**
 * Check if a NEAR account exists on-chain via RPC.
 */
export async function accountExists(accountId: string): Promise<boolean> {
  try {
    const data = await getBackendNearRpc().call('query', {
      request_type: 'view_account',
      finality: 'final',
      account_id: accountId,
    });
    return !!data.result;
  } catch {
    // Network error — don't block linking, just skip validation
    return true;
  }
}

/** Check if an access key currently exists for an account. */
export async function accessKeyExists(
  accountId: string,
  publicKey: string
): Promise<boolean> {
  try {
    const data = await getBackendNearRpc().call<{
      error?: unknown;
      nonce?: unknown;
      permission?: unknown;
    }>('query', {
      request_type: 'view_access_key',
      finality: 'final',
      account_id: accountId,
      public_key: publicKey,
    });
    const result = data.result;
    if (data.error || !result || result.error) {
      return false;
    }
    return result.permission != null || result.nonce != null;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Generic NEAR RPC view calls
// ---------------------------------------------------------------------------

/** Call a view method and return the parsed JSON result. */
async function viewMethod<T>(methodName: string, args: object): Promise<T> {
  const raw = await viewMethodRaw(methodName, args);
  return JSON.parse(raw) as T;
}

/** Public wrapper for view calls — used by partner API routes. */
export async function viewContract<T = unknown>(
  methodName: string,
  args: Record<string, string>
): Promise<T> {
  return viewContractAt<T>(config.rewardsContract, methodName, args);
}

/** Public wrapper for view calls against an explicit contract account. */
export async function viewContractAt<T = unknown>(
  accountId: string,
  methodName: string,
  args: Record<string, unknown>
): Promise<T> {
  return viewMethodAt<T>(accountId, methodName, args);
}

/** View contract state at a specific block height (historical). */
export async function viewContractAtBlock<T = unknown>(
  accountId: string,
  methodName: string,
  args: Record<string, unknown>,
  blockHeight: number
): Promise<T> {
  return viewMethodAt<T>(accountId, methodName, args, blockHeight);
}

/** Public wrapper for view calls that need the unparsed JSON payload. */
export async function viewContractRawAt(
  accountId: string,
  methodName: string,
  args: Record<string, unknown>
): Promise<string> {
  return viewMethodRawAt(accountId, methodName, args);
}

/** Call a view method and return the raw UTF-8 string (before JSON.parse). */
async function viewMethodRaw(
  methodName: string,
  args: object
): Promise<string> {
  return viewMethodRawAt(config.rewardsContract, methodName, args);
}

function parseViewJson(methodName: string, raw: string): unknown {
  if (methodName === 'get_proposal' || methodName === 'get_proposals') {
    return parseDaoProposalViewJson(raw);
  }
  return JSON.parse(raw) as unknown;
}

async function viewMethodAt<T>(
  accountId: string,
  methodName: string,
  args: object,
  blockId?: number
): Promise<T> {
  const raw = await viewMethodRawAt(accountId, methodName, args, blockId);
  return parseViewJson(methodName, raw) as T;
}

async function viewMethodRawAt(
  accountId: string,
  methodName: string,
  args: object,
  blockId?: number
): Promise<string> {
  return nearQueryCallFunctionRaw(accountId, methodName, args, blockId);
}
