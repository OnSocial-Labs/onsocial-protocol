-- Live drop allowlist roster + allocations column on the event log.

ALTER TABLE scarces_events
  ADD COLUMN IF NOT EXISTS allocations TEXT;

CREATE TABLE IF NOT EXISTS scarces_allowlist (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  allocation INTEGER NOT NULL,
  updated_block_height BIGINT NOT NULL DEFAULT 0,
  updated_block_timestamp BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scarces_allowlist_collection
  ON scarces_allowlist(collection_id);
CREATE INDEX IF NOT EXISTS idx_scarces_allowlist_account
  ON scarces_allowlist(account_id);
