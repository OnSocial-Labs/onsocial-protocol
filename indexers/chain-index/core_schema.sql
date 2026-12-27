-- OnSocial indexer schema
-- Applied by the node indexer and the neardata reader

CREATE TABLE IF NOT EXISTS data_updates (
  id TEXT PRIMARY KEY,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  operation TEXT,
  author TEXT,
  partition_id INTEGER,
  path TEXT,
  value TEXT,
  account_id TEXT,
  data_type TEXT,
  data_id TEXT,
  group_id TEXT,
  group_path TEXT,
  is_group_content BOOLEAN,
  target_account TEXT,
  parent_path TEXT,
  parent_author TEXT,
  parent_type TEXT,
  ref_path TEXT,
  ref_author TEXT,
  ref_type TEXT,
  refs TEXT,
  ref_authors TEXT,
  derived_id TEXT,
  derived_type TEXT,
  writes TEXT,
  extra_data TEXT,
  reaction_kind TEXT,
  channel TEXT,
  kind TEXT,
  audiences TEXT,
  actor_id TEXT,
  payer_id TEXT
);

CREATE TABLE IF NOT EXISTS storage_updates (
  id TEXT PRIMARY KEY,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  operation TEXT,
  author TEXT,
  partition_id INTEGER,
  amount TEXT,
  previous_balance TEXT,
  new_balance TEXT,
  pool_id TEXT,
  pool_key TEXT,
  group_id TEXT,
  reason TEXT,
  actor_id TEXT,
  payer_id TEXT,
  target_id TEXT,
  available_balance TEXT,
  donor TEXT,
  payer TEXT,
  previous_pool_balance TEXT,
  new_pool_balance TEXT,
  bytes TEXT,
  remaining_allowance TEXT,
  pool_account TEXT,
  max_bytes TEXT,
  new_shared_bytes TEXT,
  new_used_bytes TEXT,
  pool_available_bytes TEXT,
  used_bytes TEXT,
  extra_data TEXT
);

CREATE TABLE IF NOT EXISTS group_updates (
  id TEXT PRIMARY KEY,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  operation TEXT,
  author TEXT,
  partition_id INTEGER,

  -- Group identification
  group_id TEXT,

  -- Member fields
  member_id TEXT,
  member_nonce BIGINT,
  member_nonce_path TEXT,
  role TEXT,
  level INTEGER,

  -- Path and value
  path TEXT,
  value TEXT,

  -- Pool fields
  pool_key TEXT,
  amount TEXT,
  previous_pool_balance TEXT,
  new_pool_balance TEXT,

  -- Sponsor quota
  quota_bytes TEXT,
  quota_used TEXT,
  daily_limit TEXT,
  previously_enabled BOOLEAN,

  -- Proposal fields
  proposal_id TEXT,
  proposal_type TEXT,
  status TEXT,
  sequence_number BIGINT,
  title TEXT,
  description TEXT,
  auto_vote BOOLEAN,
  created_at BIGINT,
  locked_member_count INTEGER,
  locked_deposit TEXT,
  -- Nanoseconds as BIGINT (signed max 9.22e18; current ns ~1.8e18 fits).
  -- Mixed by operation: proposal_created is the voting deadline;
  -- path_permission_granted is the grant expiry when the event sets one,
  -- otherwise 0 (no grant expiry). Not a separate column.
  expires_at BIGINT,
  tally_path TEXT,
  counter_path TEXT,

  -- Voting fields
  voter TEXT,
  approve BOOLEAN,
  total_votes INTEGER,
  yes_votes INTEGER,
  no_votes INTEGER,
  should_execute BOOLEAN,
  should_reject BOOLEAN,
  voted_at BIGINT,

  -- Voting config
  voting_period BIGINT,
  participation_quorum INTEGER,
  approval_threshold INTEGER,

  -- Permission fields
  permission_key TEXT,
  permission_value TEXT,
  permission_target TEXT,

  -- Create group fields
  name TEXT,
  is_public BOOLEAN,
  creator_role TEXT,
  storage_allocation TEXT,

  -- Full JSON catch-all
  extra_data TEXT
);

CREATE TABLE IF NOT EXISTS contract_updates (
  id TEXT PRIMARY KEY,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  operation TEXT,
  author TEXT,
  partition_id INTEGER,
  path TEXT,
  derived_id TEXT,
  derived_type TEXT,
  target_id TEXT,
  actor_id TEXT,
  payer_id TEXT,
  extra_data TEXT
);

CREATE TABLE IF NOT EXISTS permission_updates (
  id TEXT PRIMARY KEY,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  operation TEXT,
  author TEXT,
  partition_id INTEGER,
  path TEXT,
  target_id TEXT,
  public_key TEXT,
  level INTEGER,
  -- Grant expiry in nanoseconds. 0 means the grant does not expire.
  -- BIGINT signed max 9.22e18 holds current ns timestamps (~1.8e18).
  expires_at BIGINT,
  value TEXT,
  deleted BOOLEAN,
  derived_id TEXT,
  derived_type TEXT,
  permission_nonce BIGINT,
  receipt_index INTEGER,
  log_index INTEGER,
  data_index INTEGER
);

ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS receipt_index INTEGER;
ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS log_index INTEGER;
ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS data_index INTEGER;

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_data_updates_author ON data_updates(author);
CREATE INDEX IF NOT EXISTS idx_data_updates_account_id ON data_updates(account_id);
CREATE INDEX IF NOT EXISTS idx_data_updates_block_height ON data_updates(block_height);
CREATE INDEX IF NOT EXISTS idx_data_updates_data_type ON data_updates(data_type);
CREATE INDEX IF NOT EXISTS idx_data_updates_post_channel ON data_updates(channel) WHERE data_type = 'post' AND channel IS NOT NULL AND channel != '';
CREATE INDEX IF NOT EXISTS idx_data_updates_post_kind ON data_updates(kind) WHERE data_type = 'post' AND kind IS NOT NULL AND kind != '';
CREATE INDEX IF NOT EXISTS idx_data_updates_post_audiences ON data_updates(audiences) WHERE data_type = 'post' AND audiences IS NOT NULL AND audiences != '';

-- JSON object/array values are indexed without changing the raw `value` column.
ALTER TABLE data_updates ADD COLUMN IF NOT EXISTS value_json jsonb
  GENERATED ALWAYS AS (
    CASE WHEN value ~ '^[\[\{]' THEN value::jsonb ELSE NULL END
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_data_updates_value_json_gin
  ON data_updates USING gin (value_json jsonb_path_ops)
  WHERE value_json IS NOT NULL;

-- Relative path under apps/<appId>/… for prefix lists (byAppPrefix).
-- NULL unless data_type = 'apps'. Empty string at the app root.
ALTER TABLE data_updates ADD COLUMN IF NOT EXISTS app_relpath TEXT
  GENERATED ALWAYS AS (
    CASE
      WHEN data_type = 'apps' AND data_id IS NOT NULL AND data_id <> ''
       AND position(('/apps/' || data_id || '/') in path) > 0
      THEN substring(
        path from
        position(('/apps/' || data_id || '/') in path)
        + char_length('/apps/' || data_id || '/')
      )
      WHEN data_type = 'apps' AND data_id IS NOT NULL AND data_id <> ''
       AND (
         path = split_part(path, '/', 1) || '/apps/' || data_id
         OR path = split_part(path, '/', 1) || '/apps/' || data_id || '/'
       )
      THEN ''
      ELSE NULL
    END
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_data_updates_app_relpath
  ON data_updates (data_id, app_relpath text_pattern_ops)
  WHERE data_type = 'apps' AND app_relpath IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_data_updates_apps_id_block
  ON data_updates (data_id, block_height DESC)
  WHERE data_type = 'apps';

ALTER TABLE data_updates ADD COLUMN IF NOT EXISTS actor_id TEXT;
ALTER TABLE data_updates ADD COLUMN IF NOT EXISTS payer_id TEXT;
CREATE INDEX IF NOT EXISTS idx_data_updates_actor_id ON data_updates(actor_id) WHERE actor_id IS NOT NULL AND actor_id != '';
CREATE INDEX IF NOT EXISTS idx_data_updates_payer_id ON data_updates(payer_id) WHERE payer_id IS NOT NULL AND payer_id != '';

CREATE INDEX IF NOT EXISTS idx_storage_updates_author ON storage_updates(author);
CREATE INDEX IF NOT EXISTS idx_storage_updates_block_height ON storage_updates(block_height);
CREATE INDEX IF NOT EXISTS idx_group_updates_group_id ON group_updates(group_id);
CREATE INDEX IF NOT EXISTS idx_group_updates_author ON group_updates(author);
CREATE INDEX IF NOT EXISTS idx_group_updates_operation ON group_updates(operation);
CREATE INDEX IF NOT EXISTS idx_group_updates_proposal_id ON group_updates(proposal_id);
CREATE INDEX IF NOT EXISTS idx_group_updates_sequence_number ON group_updates(sequence_number);
CREATE INDEX IF NOT EXISTS idx_group_updates_status ON group_updates(status);
CREATE INDEX IF NOT EXISTS idx_group_updates_voter ON group_updates(voter);
CREATE INDEX IF NOT EXISTS idx_group_updates_block_height ON group_updates(block_height);
CREATE INDEX IF NOT EXISTS idx_permission_updates_author ON permission_updates(author);

-- Sink-maintained current social state (upsert from core_db_out; data_updates stays append-only).
-- Live DBs may still have these as VIEWs: CREATE TABLE IF NOT EXISTS would skip and
-- CREATE INDEX would fail — drop views first (CASCADE; dependent views reapplied after).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'posts_current'
  ) THEN
    EXECUTE 'DROP VIEW public.posts_current CASCADE';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'reactions_current'
  ) THEN
    EXECUTE 'DROP VIEW public.reactions_current CASCADE';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'saves_current'
  ) THEN
    EXECUTE 'DROP VIEW public.saves_current CASCADE';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS posts_current (
  account_id TEXT NOT NULL,
  post_id TEXT NOT NULL,
  value TEXT,
  block_height BIGINT,
  block_timestamp BIGINT,
  receipt_id TEXT,
  parent_path TEXT,
  parent_author TEXT,
  parent_type TEXT,
  ref_path TEXT,
  ref_author TEXT,
  ref_type TEXT,
  channel TEXT,
  kind TEXT,
  audiences TEXT,
  group_id TEXT,
  is_group_content BOOLEAN,
  root_path TEXT NOT NULL DEFAULT '',
  root_author TEXT NOT NULL DEFAULT '',
  actor_id TEXT,
  PRIMARY KEY (account_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_posts_current_block ON posts_current(block_height DESC);
CREATE INDEX IF NOT EXISTS idx_posts_current_group ON posts_current(group_id) WHERE group_id IS NOT NULL AND group_id != '';
CREATE INDEX IF NOT EXISTS idx_posts_current_group_feed
  ON posts_current (group_id, is_group_content, block_height DESC)
  WHERE group_id IS NOT NULL AND group_id != '';
CREATE INDEX IF NOT EXISTS idx_posts_current_group_channel
  ON posts_current (group_id, channel, is_group_content, block_height DESC)
  WHERE group_id IS NOT NULL AND group_id != '' AND channel IS NOT NULL AND channel != '';
CREATE INDEX IF NOT EXISTS idx_posts_current_parent ON posts_current(parent_path) WHERE parent_path IS NOT NULL AND parent_path != '';
CREATE INDEX IF NOT EXISTS idx_posts_current_ref ON posts_current(ref_path) WHERE ref_path IS NOT NULL AND ref_path != '';
ALTER TABLE posts_current ADD COLUMN IF NOT EXISTS root_path TEXT NOT NULL DEFAULT '';
ALTER TABLE posts_current ADD COLUMN IF NOT EXISTS root_author TEXT NOT NULL DEFAULT '';
ALTER TABLE posts_current ADD COLUMN IF NOT EXISTS actor_id TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_current_root
  ON posts_current(root_path)
  WHERE root_path IS NOT NULL AND root_path != '';

-- feed_recent / feed_hot chrono keyset (height + content_path). Live deploys
-- rebuild these with CREATE INDEX CONCURRENTLY outside the views txn.
CREATE INDEX IF NOT EXISTS idx_posts_current_feed_recent_keyset
  ON posts_current (
    block_height DESC,
    (
      CASE
        WHEN group_id IS NOT NULL AND btrim(group_id) <> ''
          THEN account_id || '/groups/' || group_id || '/content/post/' || post_id
        ELSE account_id || '/post/' || post_id
      END
    ) DESC
  );
CREATE INDEX IF NOT EXISTS idx_posts_current_account_feed_recent_keyset
  ON posts_current (
    account_id,
    block_height DESC,
    (
      CASE
        WHEN group_id IS NOT NULL AND btrim(group_id) <> ''
          THEN account_id || '/groups/' || group_id || '/content/post/' || post_id
        ELSE account_id || '/post/' || post_id
      END
    ) DESC
  );

CREATE TABLE IF NOT EXISTS reactions_current (
  account_id TEXT NOT NULL,
  path TEXT NOT NULL,
  post_owner TEXT,
  reaction_kind TEXT,
  value TEXT,
  block_height BIGINT,
  block_timestamp BIGINT,
  operation TEXT,
  PRIMARY KEY (account_id, path)
);
CREATE INDEX IF NOT EXISTS idx_reactions_current_owner_kind ON reactions_current(post_owner, reaction_kind) WHERE operation = 'set';
CREATE INDEX IF NOT EXISTS idx_reactions_current_block ON reactions_current(block_height DESC);

CREATE TABLE IF NOT EXISTS saves_current (
  account_id TEXT NOT NULL,
  content_path TEXT NOT NULL,
  value TEXT,
  block_height BIGINT,
  block_timestamp BIGINT,
  operation TEXT,
  PRIMARY KEY (account_id, content_path)
);
CREATE INDEX IF NOT EXISTS idx_saves_current_block ON saves_current(block_height DESC);
CREATE INDEX IF NOT EXISTS idx_saves_current_path ON saves_current(content_path);
CREATE INDEX IF NOT EXISTS idx_saves_current_account_feed_keyset
  ON saves_current (account_id, block_height DESC, content_path DESC);

-- Current personal grants by delegate. PK keeps the raw path (no rtrim).
CREATE TABLE IF NOT EXISTS permissions_current (
  owner TEXT NOT NULL,
  grantee TEXT NOT NULL,
  path TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  -- Nanosecond expiry. NUMERIC(20,0) holds u64::MAX so a ::bigint cast
  -- cannot abort block ingestion.
  expires_at NUMERIC(20,0) NOT NULL DEFAULT 0,
  deleted BOOLEAN NOT NULL DEFAULT false,
  block_height BIGINT NOT NULL DEFAULT 0,
  block_timestamp BIGINT NOT NULL DEFAULT 0,
  receipt_id TEXT,
  receipt_index INTEGER,
  log_index INTEGER NOT NULL DEFAULT 0,
  data_index INTEGER NOT NULL DEFAULT 0,
  exec_ordinal TEXT NOT NULL,
  permission_nonce BIGINT,
  PRIMARY KEY (owner, grantee, path)
);

ALTER TABLE permissions_current ALTER COLUMN receipt_index DROP NOT NULL;
ALTER TABLE permissions_current ALTER COLUMN receipt_index DROP DEFAULT;

CREATE INDEX IF NOT EXISTS idx_permissions_current_grantee_active
  ON permissions_current (grantee)
  WHERE deleted = false AND level > 0;
CREATE INDEX IF NOT EXISTS idx_permissions_current_owner
  ON permissions_current (owner);
CREATE INDEX IF NOT EXISTS idx_permissions_current_grantee
  ON permissions_current (grantee);

CREATE OR REPLACE FUNCTION permissions_path_twin(raw_path TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN raw_path IS NULL OR raw_path = '' THEN raw_path
    WHEN right(raw_path, 1) = '/' THEN substr(raw_path, 1, char_length(raw_path) - 1)
    ELSE raw_path || '/'
  END;
$$;

CREATE OR REPLACE FUNCTION permissions_is_personal_account_event(
  operation TEXT,
  target_id TEXT,
  public_key TEXT,
  path TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT operation IN ('grant', 'revoke')
     AND COALESCE(target_id, '') <> ''
     AND COALESCE(public_key, '') = ''
     AND COALESCE(path, '') <> ''
     AND path !~ '(^|/)groups/[^/]';
$$;

-- Live / replayed rows keep a non-negative receipt/log/data ordinal.
CREATE OR REPLACE FUNCTION permissions_exec_ordinal(
  receipt_index INTEGER,
  log_index INTEGER,
  data_index INTEGER
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lpad(GREATEST(COALESCE(receipt_index, 0), 0)::text, 10, '0')
      || '-' || lpad(GREATEST(COALESCE(log_index, 0), 0)::text, 10, '0')
      || '-' || lpad(GREATEST(COALESCE(data_index, 0), 0)::text, 10, '0');
$$;

-- Historical rows have no receipt_index. Revoke (-1) always beats grant (-2).
CREATE OR REPLACE FUNCTION permissions_historical_exec_ordinal(operation TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN operation = 'grant' THEN '-2' ELSE '-1' END;
$$;

CREATE OR REPLACE FUNCTION permissions_row_exec_ordinal(
  receipt_index INTEGER,
  log_index INTEGER,
  data_index INTEGER,
  operation TEXT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN receipt_index IS NULL THEN permissions_historical_exec_ordinal(operation)
    ELSE permissions_exec_ordinal(receipt_index, log_index, data_index)
  END;
$$;

CREATE OR REPLACE FUNCTION permissions_event_is_newer(
  old_height BIGINT,
  old_ordinal TEXT,
  new_height BIGINT,
  new_ordinal TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN COALESCE(new_height, 0) > COALESCE(old_height, 0) THEN true
    WHEN COALESCE(new_height, 0) < COALESCE(old_height, 0) THEN false
    WHEN old_ordinal IN ('-2', '-1') AND new_ordinal NOT IN ('-2', '-1') THEN true
    WHEN new_ordinal IN ('-2', '-1') AND old_ordinal NOT IN ('-2', '-1') THEN false
    WHEN old_ordinal IN ('-2', '-1') AND new_ordinal IN ('-2', '-1')
      THEN new_ordinal::integer > old_ordinal::integer
    ELSE COALESCE(new_ordinal, '') > COALESCE(old_ordinal, '')
  END;
$$;

CREATE OR REPLACE FUNCTION permission_updates_parsed_log_index(event_id TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    (regexp_match(COALESCE(event_id, ''), '-([0-9]+)-([0-9]+)-permission$'))[1]::integer,
    0
  );
$$;

CREATE OR REPLACE FUNCTION permission_updates_parsed_data_index(event_id TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    (regexp_match(COALESCE(event_id, ''), '-([0-9]+)-([0-9]+)-permission$'))[2]::integer,
    0
  );
$$;

CREATE OR REPLACE FUNCTION permissions_current_reject_stale()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NOT permissions_event_is_newer(
       OLD.block_height, OLD.exec_ordinal, NEW.block_height, NEW.exec_ordinal
     ) THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_permissions_current_monotonic ON permissions_current;
CREATE TRIGGER trg_permissions_current_monotonic
BEFORE INSERT OR UPDATE ON permissions_current
FOR EACH ROW
EXECUTE FUNCTION permissions_current_reject_stale();

CREATE OR REPLACE FUNCTION permissions_current_upsert_row(
  p_owner TEXT,
  p_grantee TEXT,
  p_path TEXT,
  p_level INTEGER,
  p_expires_at NUMERIC,
  p_deleted BOOLEAN,
  p_block_height BIGINT,
  p_block_timestamp BIGINT,
  p_receipt_id TEXT,
  p_receipt_index INTEGER,
  p_log_index INTEGER,
  p_data_index INTEGER,
  p_exec_ordinal TEXT,
  p_permission_nonce BIGINT
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO permissions_current (
    owner, grantee, path, level, expires_at, deleted,
    block_height, block_timestamp, receipt_id,
    receipt_index, log_index, data_index, exec_ordinal, permission_nonce
  ) VALUES (
    p_owner, p_grantee, p_path, p_level, COALESCE(p_expires_at, 0), p_deleted,
    p_block_height, p_block_timestamp, p_receipt_id,
    p_receipt_index, p_log_index, p_data_index, p_exec_ordinal, p_permission_nonce
  )
  ON CONFLICT (owner, grantee, path) DO UPDATE SET
    level = EXCLUDED.level,
    expires_at = EXCLUDED.expires_at,
    deleted = EXCLUDED.deleted,
    block_height = EXCLUDED.block_height,
    block_timestamp = EXCLUDED.block_timestamp,
    receipt_id = EXCLUDED.receipt_id,
    receipt_index = EXCLUDED.receipt_index,
    log_index = EXCLUDED.log_index,
    data_index = EXCLUDED.data_index,
    exec_ordinal = EXCLUDED.exec_ordinal,
    permission_nonce = EXCLUDED.permission_nonce
  WHERE permissions_event_is_newer(
    permissions_current.block_height,
    permissions_current.exec_ordinal,
    EXCLUDED.block_height,
    EXCLUDED.exec_ordinal
  );
END;
$$;

CREATE OR REPLACE FUNCTION backfill_permissions_current()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  rec RECORD;
  twin TEXT;
  is_revoke BOOLEAN;
  owner_id TEXT;
  log_i INTEGER;
  data_i INTEGER;
  ordinal TEXT;
BEGIN
  IF to_regclass('public.permissions_current') IS NULL
     OR to_regclass('public.permission_updates') IS NULL THEN
    RETURN;
  END IF;

  -- Historical rows keep intra-receipt (log_index, data_index) order after
  -- expanding revoke twins. Fail-closed revoke > grant applies only across
  -- distinct receipt_ids in the same block.
  FOR rec IN
    WITH personal AS (
      SELECT
        id,
        block_height,
        block_timestamp,
        receipt_id,
        COALESCE(NULLIF(receipt_id, ''), id) AS receipt_key,
        operation,
        path,
        split_part(path, '/', 1) AS owner,
        target_id AS grantee,
        level,
        expires_at,
        deleted,
        permission_nonce,
        receipt_index,
        COALESCE(log_index, permission_updates_parsed_log_index(id)) AS event_log_index,
        COALESCE(data_index, permission_updates_parsed_data_index(id)) AS event_data_index,
        (
          operation = 'revoke'
          OR COALESCE(deleted, false)
          OR COALESCE(level, 0) = 0
        ) AS event_is_revoke
      FROM permission_updates
      WHERE receipt_index IS NULL
        AND permissions_is_personal_account_event(operation, target_id, public_key, path)
        AND split_part(path, '/', 1) <> ''
    ),
    expanded AS (
      SELECT
        id, block_height, block_timestamp, receipt_id, receipt_key,
        owner, grantee, path, level, expires_at, permission_nonce,
        event_log_index, event_data_index, event_is_revoke
      FROM personal
      UNION ALL
      SELECT
        id, block_height, block_timestamp, receipt_id, receipt_key,
        owner, grantee, permissions_path_twin(path) AS path,
        level, expires_at, permission_nonce,
        event_log_index, event_data_index, event_is_revoke
      FROM personal
      WHERE event_is_revoke
        AND permissions_path_twin(path) IS DISTINCT FROM path
    ),
    historical_reduced AS (
      SELECT DISTINCT ON (block_height, receipt_key, owner, grantee, path)
        *
      FROM expanded
      ORDER BY
        block_height,
        receipt_key,
        owner,
        grantee,
        path,
        event_log_index DESC,
        event_data_index DESC,
        id DESC
    ),
    historical_winners AS (
      SELECT DISTINCT ON (block_height, owner, grantee, path)
        *
      FROM historical_reduced
      ORDER BY
        block_height,
        owner,
        grantee,
        path,
        event_is_revoke DESC,
        receipt_key DESC,
        id DESC
    )
    SELECT *
    FROM historical_winners
    ORDER BY block_height, owner, grantee, path
  LOOP
    PERFORM permissions_current_upsert_row(
      rec.owner,
      rec.grantee,
      rec.path,
      CASE WHEN rec.event_is_revoke THEN 0 ELSE COALESCE(rec.level, 0) END,
      CASE WHEN rec.event_is_revoke THEN 0 ELSE COALESCE(rec.expires_at, 0)::numeric END,
      rec.event_is_revoke,
      rec.block_height,
      rec.block_timestamp,
      rec.receipt_id,
      NULL,
      rec.event_log_index,
      rec.event_data_index,
      CASE WHEN rec.event_is_revoke THEN '-1' ELSE '-2' END,
      rec.permission_nonce
    );
  END LOOP;

  -- Live / replayed rows keep exact receipt order and still supersede
  -- historical rows at the same block_height.
  FOR rec IN
    SELECT
      id,
      block_height,
      block_timestamp,
      receipt_id,
      operation,
      path,
      target_id,
      public_key,
      level,
      expires_at,
      deleted,
      permission_nonce,
      receipt_index,
      log_index,
      data_index
    FROM permission_updates
    WHERE receipt_index IS NOT NULL
      AND permissions_is_personal_account_event(operation, target_id, public_key, path)
    ORDER BY
      block_height ASC,
      receipt_index ASC,
      COALESCE(log_index, permission_updates_parsed_log_index(id)) ASC,
      COALESCE(data_index, permission_updates_parsed_data_index(id)) ASC,
      id ASC
  LOOP
    owner_id := split_part(rec.path, '/', 1);
    IF owner_id IS NULL OR owner_id = '' THEN
      CONTINUE;
    END IF;

    log_i := COALESCE(rec.log_index, permission_updates_parsed_log_index(rec.id));
    data_i := COALESCE(rec.data_index, permission_updates_parsed_data_index(rec.id));
    ordinal := permissions_exec_ordinal(rec.receipt_index, log_i, data_i);
    is_revoke := rec.operation = 'revoke'
      OR COALESCE(rec.deleted, false)
      OR COALESCE(rec.level, 0) = 0;

    IF is_revoke THEN
      PERFORM permissions_current_upsert_row(
        owner_id, rec.target_id, rec.path, 0, 0, true,
        rec.block_height, rec.block_timestamp, rec.receipt_id,
        rec.receipt_index, log_i, data_i, ordinal, rec.permission_nonce
      );
      twin := permissions_path_twin(rec.path);
      IF twin IS NOT NULL AND twin <> rec.path THEN
        PERFORM permissions_current_upsert_row(
          owner_id, rec.target_id, twin, 0, 0, true,
          rec.block_height, rec.block_timestamp, rec.receipt_id,
          rec.receipt_index, log_i, data_i, ordinal, rec.permission_nonce
        );
      END IF;
    ELSE
      PERFORM permissions_current_upsert_row(
        owner_id, rec.target_id, rec.path, COALESCE(rec.level, 0),
        COALESCE(rec.expires_at, 0)::numeric, false,
        rec.block_height, rec.block_timestamp, rec.receipt_id,
        rec.receipt_index, log_i, data_i, ordinal, rec.permission_nonce
      );
    END IF;
  END LOOP;
END;
$$;

SELECT backfill_permissions_current();
