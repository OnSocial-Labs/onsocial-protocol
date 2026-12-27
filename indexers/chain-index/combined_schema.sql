-- =============================================================================
-- OnSocial Combined Schema — All Contracts (self-contained)
-- =============================================================================
-- Combined indexer schema. The node indexer and the neardata reader apply it.
-- Contains the tables from core, boost, rewards, token, scarces, and social-spend.
-- =============================================================================

-- ===================== core =====================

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

-- Thread-root helpers used by feed views. Existing DBs already have these
-- from 20260828_posts_current_root.sql; CREATE OR REPLACE keeps deploy
-- additive and does not replay that migration's backfill.
CREATE OR REPLACE FUNCTION posts_current_own_path(
  p_account_id text,
  p_post_id text,
  p_group_id text
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_group_id IS NOT NULL AND btrim(p_group_id) <> ''
      THEN p_account_id || '/groups/' || p_group_id || '/content/post/' || p_post_id
    ELSE p_account_id || '/post/' || p_post_id
  END;
$$;

CREATE OR REPLACE FUNCTION parse_post_content_path(p_path text)
RETURNS TABLE(account_id text, post_id text, group_id text)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    CASE
      WHEN p_path ~ '^[^/]+/groups/[^/]+/content/post/.+$'
        THEN split_part(p_path, '/', 1)
      WHEN p_path ~ '^[^/]+/post/.+$'
        THEN split_part(p_path, '/', 1)
      ELSE NULL
    END,
    CASE
      WHEN p_path ~ '^[^/]+/groups/[^/]+/content/post/.+$'
        THEN substring(p_path from '/content/post/(.+)$')
      WHEN p_path ~ '^[^/]+/post/.+$'
        THEN substring(p_path from '^[^/]+/post/(.+)$')
      ELSE NULL
    END,
    CASE
      WHEN p_path ~ '^[^/]+/groups/[^/]+/content/post/.+$'
        THEN split_part(p_path, '/', 3)
      ELSE NULL
    END;
$$;

CREATE OR REPLACE FUNCTION posts_current_set_root()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_row posts_current%ROWTYPE;
  parsed record;
BEGIN
  IF NEW.parent_path IS NULL OR btrim(NEW.parent_path) = '' THEN
    NEW.root_path := posts_current_own_path(
      NEW.account_id,
      NEW.post_id,
      NEW.group_id
    );
    NEW.root_author := NEW.account_id;
    RETURN NEW;
  END IF;

  SELECT * INTO parsed FROM parse_post_content_path(NEW.parent_path);
  IF parsed.account_id IS NOT NULL THEN
    SELECT p.* INTO parent_row
    FROM posts_current p
    WHERE p.account_id = parsed.account_id
      AND p.post_id = parsed.post_id
      AND (
        (
          parsed.group_id IS NULL
          AND (p.group_id IS NULL OR p.group_id = '')
        )
        OR p.group_id = parsed.group_id
      );
  END IF;

  IF parent_row.account_id IS NOT NULL THEN
    IF parent_row.root_path IS NOT NULL AND btrim(parent_row.root_path) <> '' THEN
      NEW.root_path := parent_row.root_path;
      NEW.root_author := parent_row.root_author;
    ELSE
      NEW.root_path := posts_current_own_path(
        parent_row.account_id,
        parent_row.post_id,
        parent_row.group_id
      );
      NEW.root_author := parent_row.account_id;
    END IF;
  ELSE
    NEW.root_path := NEW.parent_path;
    NEW.root_author := COALESCE(
      NULLIF(btrim(COALESCE(NEW.parent_author, '')), ''),
      split_part(NEW.parent_path, '/', 1)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_posts_current_set_root ON posts_current;
CREATE TRIGGER trg_posts_current_set_root
BEFORE INSERT OR UPDATE OF parent_path, parent_author, account_id, post_id, group_id
ON posts_current
FOR EACH ROW
EXECUTE FUNCTION posts_current_set_root();

CREATE OR REPLACE FUNCTION posts_current_cascade_root()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.root_path IS NULL OR btrim(NEW.root_path) = '' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
    AND OLD.root_path IS NOT DISTINCT FROM NEW.root_path
    AND OLD.root_author IS NOT DISTINCT FROM NEW.root_author
    AND OLD.account_id IS NOT DISTINCT FROM NEW.account_id
    AND OLD.post_id IS NOT DISTINCT FROM NEW.post_id
    AND OLD.group_id IS NOT DISTINCT FROM NEW.group_id
  THEN
    RETURN NEW;
  END IF;

  UPDATE posts_current child
  SET
    root_path = NEW.root_path,
    root_author = NEW.root_author
  WHERE child.parent_path = posts_current_own_path(
      NEW.account_id,
      NEW.post_id,
      NEW.group_id
    )
    AND (
      child.root_path IS DISTINCT FROM NEW.root_path
      OR child.root_author IS DISTINCT FROM NEW.root_author
    );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_posts_current_cascade_root ON posts_current;
CREATE TRIGGER trg_posts_current_cascade_root
AFTER INSERT OR UPDATE OF root_path, root_author, account_id, post_id, group_id
ON posts_current
FOR EACH ROW
EXECUTE FUNCTION posts_current_cascade_root();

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

-- ===================== boost =====================

-- OnSocial boost indexer schema
-- Boost contract events

-- All boost events in a single normalized table
CREATE TABLE IF NOT EXISTS boost_events (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  success BOOLEAN NOT NULL DEFAULT true,

  -- Amounts (used by most events)
  amount TEXT,
  effective_boost TEXT,

  -- Lock fields
  months BIGINT,
  new_months BIGINT,
  new_effective_boost TEXT,

  -- Reward release fields
  elapsed_ns TEXT,
  total_released TEXT,
  remaining_pool TEXT,

  -- Credits fields
  infra_share TEXT,
  rewards_share TEXT,
  total_pool TEXT,

  -- Infra withdraw / owner change
  receiver_id TEXT,
  old_owner TEXT,
  new_owner TEXT,

  -- Contract upgrade
  old_version TEXT,
  new_version TEXT,

  -- Storage deposit
  deposit TEXT,

  -- Full JSON catch-all (ensures unknown event types are never lost)
  extra_data TEXT
);

-- Sink-maintained booster state per account.
CREATE TABLE IF NOT EXISTS booster_state (
  account_id TEXT PRIMARY KEY,
  locked_amount TEXT NOT NULL DEFAULT '0',
  effective_boost TEXT NOT NULL DEFAULT '0',
  lock_months BIGINT NOT NULL DEFAULT 0,
  -- Nanoseconds; 0 = unlocked. Derived from lock/extend timestamp + 30-day months.
  unlock_at BIGINT NOT NULL DEFAULT 0,
  total_claimed TEXT NOT NULL DEFAULT '0',
  total_credits_purchased TEXT NOT NULL DEFAULT '0',
  last_event_type TEXT,
  last_event_block BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT 0
);

-- Existing deployments skip CREATE TABLE; add unlock_at without the backfill.
ALTER TABLE booster_state
  ADD COLUMN IF NOT EXISTS unlock_at BIGINT NOT NULL DEFAULT 0;

-- Credit purchase history
CREATE TABLE IF NOT EXISTS boost_credit_purchases (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  amount TEXT NOT NULL,
  infra_share TEXT NOT NULL,
  rewards_share TEXT NOT NULL
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_boost_events_account ON boost_events(account_id);
CREATE INDEX IF NOT EXISTS idx_boost_events_type ON boost_events(event_type);
CREATE INDEX IF NOT EXISTS idx_boost_events_block ON boost_events(block_height);
CREATE INDEX IF NOT EXISTS idx_boost_events_account_type ON boost_events(account_id, event_type);
CREATE INDEX IF NOT EXISTS idx_boost_credit_purchases_account ON boost_credit_purchases(account_id);
CREATE INDEX IF NOT EXISTS idx_boost_credit_purchases_block ON boost_credit_purchases(block_height);

-- ===================== rewards =====================

-- OnSocial rewards indexer schema
-- Rewards contract events

-- All rewards events in a single normalized table
CREATE TABLE IF NOT EXISTS rewards_events (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  success BOOLEAN NOT NULL DEFAULT true,

  -- Credit fields
  amount TEXT,
  source TEXT,
  credited_by TEXT,
  app_id TEXT,

  -- Pool deposit
  new_balance TEXT,

  -- Owner change
  old_owner TEXT,
  new_owner TEXT,

  -- Max daily
  old_max TEXT,
  new_max TEXT,

  -- Caller
  caller TEXT,

  -- Contract upgrade
  old_version TEXT,
  new_version TEXT,

  -- Full JSON catch-all (ensures unknown event types are never lost)
  extra_data TEXT
);

-- Sink-maintained reward state per account.
CREATE TABLE IF NOT EXISTS user_reward_state (
  account_id TEXT PRIMARY KEY,
  total_earned TEXT NOT NULL DEFAULT '0',
  total_claimed TEXT NOT NULL DEFAULT '0',
  last_credit_block BIGINT NOT NULL DEFAULT 0,
  last_claim_block BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT 0
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_rewards_events_account ON rewards_events(account_id);
CREATE INDEX IF NOT EXISTS idx_rewards_events_type ON rewards_events(event_type);
CREATE INDEX IF NOT EXISTS idx_rewards_events_block ON rewards_events(block_height);
CREATE INDEX IF NOT EXISTS idx_rewards_events_account_type ON rewards_events(account_id, event_type);
CREATE INDEX IF NOT EXISTS idx_rewards_events_app ON rewards_events(app_id);
CREATE INDEX IF NOT EXISTS idx_rewards_events_type_app_account ON rewards_events(event_type, app_id, account_id);

-- ===================== token =====================

-- OnSocial token (NEP-141) indexer schema
-- Token contract events

-- All NEP-141 token events in a single normalized table
CREATE TABLE IF NOT EXISTS token_events (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  event_type TEXT NOT NULL,       -- ft_mint, ft_burn, ft_transfer

  -- ft_mint / ft_burn fields
  owner_id TEXT,
  amount TEXT,
  memo TEXT,

  -- ft_transfer fields
  old_owner_id TEXT,
  new_owner_id TEXT,

  -- Full JSON catch-all (ensures unknown event types are never lost)
  extra_data TEXT
);

-- Last indexed token activity per account.
-- On-chain FT balances remain authoritative via ft_balance_of RPC.
CREATE TABLE IF NOT EXISTS token_balances (
  account_id TEXT PRIMARY KEY,
  last_event_type TEXT,
  last_event_block BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT 0
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_token_events_type ON token_events(event_type);
CREATE INDEX IF NOT EXISTS idx_token_events_block ON token_events(block_height);
CREATE INDEX IF NOT EXISTS idx_token_events_owner ON token_events(owner_id);
CREATE INDEX IF NOT EXISTS idx_token_events_old_owner ON token_events(old_owner_id);
CREATE INDEX IF NOT EXISTS idx_token_events_new_owner ON token_events(new_owner_id);

-- ===================== scarces =====================

-- OnSocial scarces indexer schema
-- Scarces contract events
--
-- Single normalized table covering all 7 event types:
--   SCARCE_UPDATE, COLLECTION_UPDATE, LAZY_LISTING_UPDATE,
--   CONTRACT_UPDATE, OFFER_UPDATE, STORAGE_UPDATE, APP_POOL_UPDATE
--
-- Columns are nullable — only the fields relevant to each operation are populated.
-- extra_data stores serialized event JSON for fields without typed columns.

CREATE TABLE IF NOT EXISTS scarces_events (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  operation TEXT NOT NULL,
  author TEXT NOT NULL,

  -- Identity / routing
  token_id TEXT,
  collection_id TEXT,
  listing_id TEXT,
  owner_id TEXT,
  creator_id TEXT,
  buyer_id TEXT,
  seller_id TEXT,
  bidder TEXT,
  winner_id TEXT,
  sender_id TEXT,
  receiver_id TEXT,
  account_id TEXT,
  contract_id TEXT,

  -- NFT contract reference (cross-contract listings)
  scarce_contract_id TEXT,

  -- Financial (stored as TEXT for u128 precision)
  amount TEXT,
  price TEXT,
  old_price TEXT,
  new_price TEXT,
  bid_amount TEXT,
  attempted_price TEXT,
  marketplace_fee TEXT,
  app_pool_amount TEXT,
  app_commission TEXT,
  creator_payment TEXT,
  revenue TEXT,
  usd_e6 TEXT,
  new_balance TEXT,
  initial_balance TEXT,
  refunded_amount TEXT,
  refund_per_token TEXT,
  refund_pool TEXT,

  -- Quantity / count
  quantity INTEGER,
  total_supply INTEGER,
  redeem_count INTEGER,
  max_redeems INTEGER,
  bid_count INTEGER,
  refundable_count INTEGER,

  -- Auction
  reserve_price TEXT,
  buy_now_price TEXT,
  min_bid_increment TEXT,
  winning_bid TEXT,
  expires_at BIGINT,
  auction_duration_ns BIGINT,
  anti_snipe_extension_ns BIGINT,

  -- App pool
  app_id TEXT,
  funder TEXT,

  -- Ownership / transfers
  old_owner TEXT,
  new_owner TEXT,
  old_recipient TEXT,
  new_recipient TEXT,

  -- Misc
  reason TEXT,
  mode TEXT,
  memo TEXT,

  -- Array fields (stored as JSON text)
  token_ids TEXT,
  prices TEXT,
  receivers TEXT,
  accounts TEXT,
  allocations TEXT,

  -- Contract config
  old_version TEXT,
  new_version TEXT,
  total_fee_bps INTEGER,
  app_pool_fee_bps INTEGER,
  platform_storage_fee_bps INTEGER,

  -- Timing
  start_time BIGINT,
  end_time BIGINT,
  new_expires_at BIGINT,
  old_expires_at BIGINT,

  -- Approval
  approval_id BIGINT,

  -- Storage
  deposit TEXT,
  remaining_balance TEXT,
  cap TEXT,

  -- Full JSON catch-all
  extra_data TEXT
);

-- Existing deployments skip CREATE TABLE; ensure added event columns.
ALTER TABLE scarces_events
  ADD COLUMN IF NOT EXISTS usd_e6 TEXT;

ALTER TABLE scarces_events
  ADD COLUMN IF NOT EXISTS allocations TEXT;

-- Sink-maintained live Market catalog (upsert on list/create, delete on sell/cancel).
CREATE TABLE IF NOT EXISTS scarces_active_listings (
  listing_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'unknown',
  listing_id TEXT,
  token_id TEXT,
  seller_id TEXT NOT NULL DEFAULT 'unknown',
  creator_id TEXT,
  -- App that the listing was created under (NULL for unattributed listings).
  app_id TEXT,
  price TEXT,
  -- Dollar sticker in millionths of a dollar. Empty when the ask is NEAR.
  usd_e6 TEXT,
  -- Generated numeric mirror of `price` so the sink never writes it and
  -- price sorts stay index-backed (yocto values exceed BIGINT).
  price_numeric NUMERIC GENERATED ALWAYS AS (
    CASE WHEN price ~ '^[0-9]+$' THEN price::numeric ELSE NULL END
  ) STORED,
  reserve_price TEXT,
  buy_now_price TEXT,
  highest_bid TEXT,
  bid_count INTEGER NOT NULL DEFAULT 0,
  copies INTEGER,
  remaining INTEGER,
  minted_count INTEGER,
  expires_at BIGINT,
  title TEXT,
  media TEXT,
  source_post_path TEXT,
  card_bg TEXT,
  extra_json TEXT,
  -- Discovery columns extracted from NEP-177 extra (not listing kind).
  medium_kind TEXT,
  audio_format TEXT,
  facets TEXT[],
  listed_block_height BIGINT NOT NULL DEFAULT 0,
  listed_block_timestamp BIGINT NOT NULL DEFAULT 0,
  updated_block_height BIGINT NOT NULL DEFAULT 0,
  updated_block_timestamp BIGINT NOT NULL DEFAULT 0
);

-- Existing deployments skip CREATE TABLE; ensure added columns before indexes.
ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS price_numeric NUMERIC GENERATED ALWAYS AS (
    CASE WHEN price ~ '^[0-9]+$' THEN price::numeric ELSE NULL END
  ) STORED;

ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS app_id TEXT;

ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS medium_kind TEXT;

ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS audio_format TEXT;

ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS facets TEXT[];

ALTER TABLE scarces_active_listings
  ADD COLUMN IF NOT EXISTS usd_e6 TEXT;

CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_listed
  ON scarces_active_listings(listed_block_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_kind
  ON scarces_active_listings(kind);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_seller
  ON scarces_active_listings(seller_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_token
  ON scarces_active_listings(token_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_listing
  ON scarces_active_listings(listing_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_price
  ON scarces_active_listings(price_numeric);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_expires
  ON scarces_active_listings(expires_at);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_kind_listed
  ON scarces_active_listings(kind, listed_block_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_app
  ON scarces_active_listings(app_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_medium_kind
  ON scarces_active_listings(medium_kind);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_audio_format
  ON scarces_active_listings(audio_format);
CREATE INDEX IF NOT EXISTS idx_scarces_active_listings_facets
  ON scarces_active_listings USING GIN (facets);

-- Sink-maintained open offers (upsert on made, delete on cancel/accept).
CREATE TABLE IF NOT EXISTS scarces_active_offers (
  offer_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  token_id TEXT,
  collection_id TEXT,
  buyer_id TEXT NOT NULL,
  amount TEXT NOT NULL,
  expires_at BIGINT,
  created_block_height BIGINT NOT NULL DEFAULT 0,
  created_block_timestamp BIGINT NOT NULL DEFAULT 0,
  updated_block_height BIGINT NOT NULL DEFAULT 0,
  updated_block_timestamp BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scarces_active_offers_token
  ON scarces_active_offers(token_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_offers_collection
  ON scarces_active_offers(collection_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_offers_buyer
  ON scarces_active_offers(buyer_id);
CREATE INDEX IF NOT EXISTS idx_scarces_active_offers_kind
  ON scarces_active_offers(kind);
CREATE INDEX IF NOT EXISTS idx_scarces_active_offers_updated
  ON scarces_active_offers(updated_block_timestamp DESC);

-- Sink-maintained live app catalog (upsert on register/config_update/owner_transferred).
-- Pool balance is intentionally not mirrored here — fund/withdraw stay events-only.
CREATE TABLE IF NOT EXISTS scarces_apps (
  app_id TEXT PRIMARY KEY,
  owner_id TEXT,
  primary_sale_bps INTEGER,
  creator_access TEXT,
  curated BOOLEAN,
  metadata TEXT,
  created_block_height BIGINT DEFAULT 0,
  created_block_timestamp BIGINT DEFAULT 0,
  updated_block_height BIGINT DEFAULT 0,
  updated_block_timestamp BIGINT DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scarces_apps_owner
  ON scarces_apps(owner_id);
CREATE INDEX IF NOT EXISTS idx_scarces_apps_updated
  ON scarces_apps(updated_block_timestamp DESC);

-- Sink-maintained app membership roster (upsert on add, delete on remove).
CREATE TABLE IF NOT EXISTS scarces_app_creators (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL,
  added_block_height BIGINT DEFAULT 0,
  added_block_timestamp BIGINT DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scarces_app_creators_app_role
  ON scarces_app_creators(app_id, role);
CREATE INDEX IF NOT EXISTS idx_scarces_app_creators_account
  ON scarces_app_creators(account_id);

-- Sink-maintained drop allowlist roster (upsert on update, delete on remove / alloc 0).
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

-- Hub publish inbox. One row per app and account; removed on cancel, unblock, or approve.
CREATE TABLE IF NOT EXISTS scarces_publish_requests (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  requested_at BIGINT NOT NULL DEFAULT 0,
  decided_by TEXT,
  updated_block_height BIGINT NOT NULL DEFAULT 0,
  updated_block_timestamp BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scarces_publish_requests_app_status
  ON scarces_publish_requests(app_id, status);

-- Sink-maintained live drop catalog (upsert on COLLECTION_UPDATE create/mint/lifecycle).
CREATE TABLE IF NOT EXISTS scarces_collections_current (
  collection_id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL DEFAULT 'unknown',
  app_id TEXT,
  price TEXT,
  -- Dollar sticker in millionths of a dollar. Empty when the ask is NEAR.
  usd_e6 TEXT,
  allowlist_price TEXT,
  total_supply INTEGER NOT NULL DEFAULT 0,
  minted_count INTEGER NOT NULL DEFAULT 0,
  remaining INTEGER NOT NULL DEFAULT 0,
  start_time BIGINT,
  end_time BIGINT,
  created_at BIGINT,
  mint_mode TEXT,
  max_per_wallet INTEGER,
  paused BOOLEAN NOT NULL DEFAULT false,
  cancelled BOOLEAN NOT NULL DEFAULT false,
  banned BOOLEAN NOT NULL DEFAULT false,
  transferable BOOLEAN,
  renewable BOOLEAN,
  max_redeems INTEGER,
  random_assignment BOOLEAN NOT NULL DEFAULT false,
  uncancellable BOOLEAN NOT NULL DEFAULT false,
  burnable BOOLEAN,
  app_commission_bps INTEGER,
  title TEXT,
  media TEXT,
  description TEXT,
  kind TEXT,
  medium_kind TEXT,
  source_post_path TEXT,
  metadata_template TEXT,
  metadata TEXT,
  extra_json TEXT,
  royalty_json TEXT,
  created_block_height BIGINT NOT NULL DEFAULT 0,
  created_block_timestamp BIGINT NOT NULL DEFAULT 0,
  updated_block_height BIGINT NOT NULL DEFAULT 0,
  updated_block_timestamp BIGINT NOT NULL DEFAULT 0
);

-- Existing deployments skip CREATE TABLE; ensure added columns before indexes.
ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS medium_kind TEXT;

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS source_post_path TEXT;

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS usd_e6 TEXT;

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS uncancellable BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS burnable BOOLEAN;

CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_created
  ON scarces_collections_current(created_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_creator
  ON scarces_collections_current(creator_id);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_app
  ON scarces_collections_current(app_id);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_kind
  ON scarces_collections_current(kind);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_medium_kind
  ON scarces_collections_current(medium_kind);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_source_post
  ON scarces_collections_current(source_post_path);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_flags
  ON scarces_collections_current(paused, cancelled, banned);
CREATE INDEX IF NOT EXISTS idx_scarces_collections_current_updated
  ON scarces_collections_current(updated_block_timestamp DESC);

-- One row per quick-minted token. Face fields stay null when the mint
-- event has no metadata (historical quick_mint logs).
CREATE TABLE IF NOT EXISTS scarces_tokens_current (
  token_id TEXT PRIMARY KEY,
  source_post_path TEXT,
  medium_kind TEXT,
  title TEXT,
  media TEXT,
  metadata TEXT
);

ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS media TEXT;
ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS metadata TEXT;

UPDATE scarces_tokens_current AS token
SET
  metadata = COALESCE(token.metadata, face.metadata),
  title = COALESCE(token.title, NULLIF(btrim(face.title), '')),
  media = COALESCE(token.media, NULLIF(btrim(face.media), ''))
FROM (
  SELECT DISTINCT ON (event.token_id)
    event.token_id,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN event.extra_data::jsonb ->> 'metadata'
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'object'
        THEN (event.extra_data::jsonb -> 'metadata')::text
      ELSE NULL
    END AS metadata,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN (event.extra_data::jsonb ->> 'metadata')::jsonb ->> 'title'
      ELSE event.extra_data::jsonb -> 'metadata' ->> 'title'
    END AS title,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN (event.extra_data::jsonb ->> 'metadata')::jsonb ->> 'media'
      ELSE event.extra_data::jsonb -> 'metadata' ->> 'media'
    END AS media
  FROM scarces_events AS event
  WHERE event.event_type = 'SCARCE_UPDATE'
    AND event.operation = 'quick_mint'
    AND event.token_id IS NOT NULL
    AND btrim(event.token_id) <> ''
    AND event.extra_data IS NOT NULL
    AND left(btrim(event.extra_data), 1) = '{'
  ORDER BY event.token_id, event.block_height DESC, event.id DESC
) AS face
WHERE token.token_id = face.token_id
  AND face.metadata IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scarces_tokens_current_source_post
  ON scarces_tokens_current(source_post_path)
  WHERE source_post_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scarces_tokens_current_medium_kind
  ON scarces_tokens_current(medium_kind)
  WHERE medium_kind IS NOT NULL;

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_scarces_events_type ON scarces_events(event_type);
CREATE INDEX IF NOT EXISTS idx_scarces_events_operation ON scarces_events(operation);
CREATE INDEX IF NOT EXISTS idx_scarces_events_block ON scarces_events(block_height);
CREATE INDEX IF NOT EXISTS idx_scarces_events_token ON scarces_events(token_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_collection ON scarces_events(collection_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_owner ON scarces_events(owner_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_buyer ON scarces_events(buyer_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_seller ON scarces_events(seller_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_listing ON scarces_events(listing_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_type_op ON scarces_events(event_type, operation);
CREATE INDEX IF NOT EXISTS idx_scarces_events_type_op_block
  ON scarces_events(event_type, operation, block_height DESC);
CREATE INDEX IF NOT EXISTS idx_scarces_events_account ON scarces_events(account_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_app ON scarces_events(app_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_creator ON scarces_events(creator_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_bidder ON scarces_events(bidder);
CREATE INDEX IF NOT EXISTS idx_scarces_events_winner ON scarces_events(winner_id);
CREATE INDEX IF NOT EXISTS idx_scarces_events_contract ON scarces_events(contract_id);

-- ===================== social-spend =====================

-- OnSocial social spend indexer schema
-- Social-spend contract events

-- Single sparse table for spend, settlement, payout, and admin events.
CREATE TABLE IF NOT EXISTS social_spend_events (
  id TEXT PRIMARY KEY,
  block_height BIGINT NOT NULL,
  block_timestamp BIGINT NOT NULL,
  receipt_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  success BOOLEAN NOT NULL DEFAULT true,

  -- Spend routing
  spender_id TEXT,
  amount TEXT,
  app_id TEXT,
  action TEXT,
  target_type TEXT,
  target_id TEXT,
  season_id TEXT,
  tag TEXT,
  recipient_id TEXT,
  treasury_amount TEXT,
  season_amount TEXT,
  target_amount TEXT,
  metadata TEXT,

  -- Season / settlement config
  label TEXT,
  active BOOLEAN,
  starts_at_ns BIGINT,
  ends_at_ns BIGINT,
  claim_starts_at_ns BIGINT,
  root TEXT,
  total_amount TEXT,

  -- Admin/config events
  paused BOOLEAN,
  old_treasury_id TEXT,
  treasury_id TEXT,
  settlement_publisher TEXT,
  owner_id TEXT,
  old_version TEXT,
  new_version TEXT,

  -- Full JSON catch-all
  extra_data TEXT
);

CREATE INDEX IF NOT EXISTS idx_social_spend_events_type ON social_spend_events(event_type);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_block ON social_spend_events(block_height);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_account ON social_spend_events(account_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_spender ON social_spend_events(spender_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_action ON social_spend_events(action);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_season ON social_spend_events(season_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_target ON social_spend_events(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_recipient ON social_spend_events(recipient_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_app ON social_spend_events(app_id);
CREATE INDEX IF NOT EXISTS idx_social_spend_events_season_action ON social_spend_events(season_id, action);

