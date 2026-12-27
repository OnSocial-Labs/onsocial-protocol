-- Keep the on-chain actor on the current post row so consumers can show
-- delegate attribution while account_id stays the target author.
-- Existing DBs already have posts_current; CREATE TABLE IF NOT EXISTS will
-- not add the column.

DO $$
BEGIN
  IF to_regclass('public.posts_current') IS NULL THEN
    RAISE NOTICE 'skip posts_current.actor_id (posts_current not ready yet)';
    RETURN;
  END IF;

  ALTER TABLE posts_current
    ADD COLUMN IF NOT EXISTS actor_id TEXT;
END $$;

-- Fill historical rows from the latest matching post write already stored
-- in data_updates. Deploy Testnet applies combined_schema ALTER only; this
-- backfill is for databases that still replay dated migrations.
DO $$
BEGIN
  IF to_regclass('public.posts_current') IS NULL
     OR to_regclass('public.data_updates') IS NULL THEN
    RETURN;
  END IF;

  UPDATE posts_current AS p
  SET actor_id = latest.actor_id
  FROM (
    SELECT DISTINCT ON (account_id, data_id)
      account_id,
      data_id,
      actor_id
    FROM data_updates
    WHERE data_type = 'post'
    ORDER BY
      account_id,
      data_id,
      block_height DESC,
      block_timestamp DESC,
      receipt_id DESC,
      id DESC
  ) AS latest
  WHERE p.account_id = latest.account_id
    AND p.post_id = latest.data_id
    AND (p.actor_id IS NULL OR p.actor_id = '')
    AND latest.actor_id IS NOT NULL
    AND latest.actor_id <> '';
END $$;
