/**
 * Reconstruct ballots for Sputnik proposals deleted after VoteRemove.
 * Lists receiver history via the FastNear transactions API (same provider
 * family as @onsocial/rpc), then reads signed tx bodies for act_proposal.
 */

const ACCOUNT_TX_PAGE = 50;
const ACCOUNT_TX_PAGES = 4;
const TX_DETAIL_CHUNK = 20;

export type ReconstructedDaoProposalVote = 'Approve' | 'Reject' | 'Remove';

export type ReconstructedDaoProposalHistory = {
  votes: Record<string, ReconstructedDaoProposalVote>;
  vote_counts: Record<string, [string, string, string]>;
};

function nearNetwork(): 'mainnet' | 'testnet' {
  return process.env.NEAR_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
}

function fastNearTxBaseUrl(): string {
  return nearNetwork() === 'mainnet'
    ? 'https://tx.main.fastnear.com'
    : 'https://tx.test.fastnear.com';
}

function logWarn(payload: Record<string, unknown>, message: string): void {
  // Avoid importing the process-wide config/logger graph in this leaf module.
  console.warn(`[governance-dao-proposal-tx-history] ${message}`, payload);
}

function fastNearTxHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const key = process.env.FASTNEAR_API_KEY?.trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function postFastNearTx<T>(
  path: string,
  body: Record<string, unknown>
): Promise<T | null> {
  const key = process.env.FASTNEAR_API_KEY?.trim();
  const url = new URL(path, fastNearTxBaseUrl());
  if (key) url.searchParams.set('apiKey', key);

  const response = await fetch(url, {
    method: 'POST',
    headers: fastNearTxHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    logWarn(
      { status: response.status, path, detail: detail.slice(0, 240) },
      'FastNear transactions API request failed'
    );
    return null;
  }
  return (await response.json()) as T;
}

function decodeFunctionCallArgs(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const text = Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

function voteFromActAction(
  action: unknown
): ReconstructedDaoProposalVote | null {
  const raw = typeof action === 'string' ? action : '';
  switch (raw) {
    case 'VoteApprove':
    case 'Approve':
      return 'Approve';
    case 'VoteReject':
    case 'Reject':
      return 'Reject';
    case 'VoteRemove':
    case 'Remove':
      return 'Remove';
    default:
      return null;
  }
}

function talliesFromVotes(
  votes: Record<string, ReconstructedDaoProposalVote>,
  roleName: string
): Record<string, [string, string, string]> {
  let approvals = 0;
  let rejects = 0;
  let removes = 0;
  for (const vote of Object.values(votes)) {
    if (vote === 'Approve') approvals += 1;
    else if (vote === 'Reject') rejects += 1;
    else if (vote === 'Remove') removes += 1;
  }
  return {
    [roleName]: [String(approvals), String(rejects), String(removes)],
  };
}

type AccountTxRow = { transaction_hash?: string };
type TxDetailRow = {
  transaction?: {
    signer_id?: string;
    actions?: Array<{
      FunctionCall?: {
        method_name?: string;
        args?: unknown;
      };
    }>;
  };
};

async function listReceiverTxHashes(daoAccountId: string): Promise<string[]> {
  const hashes: string[] = [];
  let resumeToken: string | undefined;
  for (let page = 0; page < ACCOUNT_TX_PAGES; page += 1) {
    const body: Record<string, unknown> = {
      account_id: daoAccountId,
      desc: true,
      is_function_call: true,
      is_success: true,
      limit: ACCOUNT_TX_PAGE,
    };
    if (resumeToken) body.resume_token = resumeToken;
    const payload = await postFastNearTx<{
      account_txs?: AccountTxRow[];
      resume_token?: string;
    }>('/v0/account', body);
    if (!payload) break;
    for (const row of payload.account_txs ?? []) {
      const hash = row.transaction_hash?.trim();
      if (hash) hashes.push(hash);
    }
    if (!payload.resume_token) break;
    resumeToken = payload.resume_token;
  }
  return hashes;
}

async function loadTxDetails(hashes: string[]): Promise<TxDetailRow[]> {
  const rows: TxDetailRow[] = [];
  for (let i = 0; i < hashes.length; i += TX_DETAIL_CHUNK) {
    const chunk = hashes.slice(i, i + TX_DETAIL_CHUNK);
    const payload = await postFastNearTx<{ transactions?: TxDetailRow[] }>(
      '/v0/transactions',
      { tx_hashes: chunk }
    );
    if (!payload?.transactions?.length) continue;
    rows.push(...payload.transactions);
  }
  return rows;
}

/**
 * Read observed act_proposal ballots for a proposal id from receiver history.
 * Returns null when history is unavailable or no matching votes were found.
 */
export async function reconstructDaoProposalVotesFromTxHistory(
  daoAccountId: string,
  proposalId: number,
  opts: { roleName?: string } = {}
): Promise<ReconstructedDaoProposalHistory | null> {
  if (!Number.isInteger(proposalId) || proposalId < 0) return null;
  const dao = daoAccountId.trim().toLowerCase();
  if (!dao) return null;

  try {
    const hashes = await listReceiverTxHashes(dao);
    if (hashes.length === 0) return null;
    const details = await loadTxDetails(hashes);
    const votes: Record<string, ReconstructedDaoProposalVote> = {};

    for (const row of details) {
      const tx = row.transaction;
      const signer = tx?.signer_id?.trim();
      if (!signer || !tx?.actions?.length) continue;

      for (const action of tx.actions) {
        const fc = action.FunctionCall;
        if (!fc?.method_name) continue;
        const args = decodeFunctionCallArgs(fc.args);
        if (!args) continue;

        if (fc.method_name !== 'act_proposal') continue;
        if (Number(args.id) !== proposalId) continue;
        const vote = voteFromActAction(args.action);
        if (!vote) continue;
        votes[signer] = vote;
      }
    }

    if (Object.keys(votes).length === 0) return null;

    const roleName = opts.roleName?.trim() || 'council';
    return {
      votes,
      vote_counts: talliesFromVotes(votes, roleName),
    };
  } catch (error) {
    logWarn(
      {
        err: error instanceof Error ? error.message : String(error),
        daoAccountId: dao,
        proposalId,
      },
      'Failed to reconstruct DAO proposal votes from tx history'
    );
    return null;
  }
}
