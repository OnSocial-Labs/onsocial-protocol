-- Resumable cursor for Sputnik proposal backfill and reconcile.
-- next_index is the next proposal id to read. chain_last_id is
-- get_last_proposal_id (exclusive). The cursor moves only after a whole
-- id window has been written.

CREATE TABLE IF NOT EXISTS governance_dao_proposal_backfill (
  dao_account_id TEXT PRIMARY KEY,
  next_index BIGINT NOT NULL DEFAULT 0,
  chain_last_id BIGINT,
  state TEXT NOT NULL DEFAULT 'pending',
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_governance_dao_proposal_backfill_state
  ON governance_dao_proposal_backfill (state, updated_at);
