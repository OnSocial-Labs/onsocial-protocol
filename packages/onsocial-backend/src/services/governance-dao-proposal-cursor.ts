import { query } from '../db/index.js';

export type DaoProposalBackfillState =
  | 'pending'
  | 'running'
  | 'complete'
  | 'error';

export type DaoProposalCursor = {
  daoAccountId: string;
  nextIndex: number;
  chainLastId: number | null;
  state: DaoProposalBackfillState;
  lastError: string | null;
};

function asCount(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) return null;
  return parsed;
}

export async function loadDaoProposalCursor(
  daoAccountId: string
): Promise<DaoProposalCursor | null> {
  const result = await query<{
    dao_account_id: string;
    next_index: string | number;
    chain_last_id: string | number | null;
    state: string;
    last_error: string | null;
  }>(
    `SELECT dao_account_id, next_index, chain_last_id, state, last_error
       FROM governance_dao_proposal_backfill
      WHERE dao_account_id = $1`,
    [daoAccountId]
  );
  const row = result.rows[0];
  if (!row) return null;
  const nextIndex = asCount(row.next_index) ?? 0;
  const state = row.state;
  return {
    daoAccountId: row.dao_account_id,
    nextIndex,
    chainLastId: asCount(row.chain_last_id),
    state:
      state === 'running' || state === 'complete' || state === 'error'
        ? state
        : 'pending',
    lastError: row.last_error,
  };
}

export async function saveDaoProposalCursor(opts: {
  daoAccountId: string;
  nextIndex: number;
  chainLastId: number | null;
  state: DaoProposalBackfillState;
  lastError?: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO governance_dao_proposal_backfill (
       dao_account_id, next_index, chain_last_id, state, last_error, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (dao_account_id) DO UPDATE
       SET next_index = EXCLUDED.next_index,
           chain_last_id = EXCLUDED.chain_last_id,
           state = EXCLUDED.state,
           last_error = EXCLUDED.last_error,
           updated_at = now()`,
    [
      opts.daoAccountId,
      opts.nextIndex,
      opts.chainLastId,
      opts.state,
      opts.lastError ?? null,
    ]
  );
}
