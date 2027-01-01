-- Covering indexes for profile face reads and the longform presence sample.
--
-- CONCURRENTLY: must not run inside the views --single-transaction apply.
-- Deploy builds these before the views txn (see deploy-testnet.yml).
--
-- Interrupted CONCURRENTLY builds leave an INVALID index; IF NOT EXISTS then
-- skips forever. Drop invalid leftovers first (also outside a transaction).

SELECT format('DROP INDEX CONCURRENTLY IF EXISTS %I', c.relname)
FROM pg_class c
JOIN pg_index i ON i.indexrelid = c.oid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'idx_data_updates_profile_dedup_full',
    'idx_data_updates_page_dedup',
    'idx_data_updates_profile_since',
    'idx_posts_current_author_longform'
  )
  AND NOT i.indisvalid;
\gexec

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_data_updates_profile_dedup_full
  ON data_updates(account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC)
  WHERE data_type = 'profile';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_data_updates_page_dedup
  ON data_updates(account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC)
  WHERE data_type = 'page';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_data_updates_profile_since
  ON data_updates(account_id, block_timestamp ASC)
  WHERE data_type = 'profile'
    AND operation = 'set'
    AND value IS NOT NULL
    AND data_id IN ('name', 'bio', 'avatar', 'banner');

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_posts_current_author_longform
  ON posts_current(account_id, block_height DESC)
  WHERE kind = 'longform' AND parent_path = '' AND ref_type <> 'repost';
