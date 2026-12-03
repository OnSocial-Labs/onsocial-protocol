-- Token-level source post for quick_mint. Nullable so historical
-- quick_mint events (ids only) index with null source_post_path.

CREATE TABLE IF NOT EXISTS scarces_tokens_current (
  token_id TEXT PRIMARY KEY,
  source_post_path TEXT,
  medium_kind TEXT
);

CREATE INDEX IF NOT EXISTS idx_scarces_tokens_current_source_post
  ON scarces_tokens_current(source_post_path)
  WHERE source_post_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scarces_tokens_current_medium_kind
  ON scarces_tokens_current(medium_kind)
  WHERE medium_kind IS NOT NULL;
