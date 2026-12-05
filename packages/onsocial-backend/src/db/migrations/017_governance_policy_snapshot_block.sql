-- Block where the council policy was read. Null means the row still holds
-- the legacy submit-time policy and may be replaced once.

ALTER TABLE governance_proposal_policy_snapshots
  ADD COLUMN IF NOT EXISTS snapshot_block_height BIGINT;

ALTER TABLE governance_dao_proposal_snapshots
  ADD COLUMN IF NOT EXISTS snapshot_block_height BIGINT;
