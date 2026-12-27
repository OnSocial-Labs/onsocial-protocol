-- Current personal account grants, indexed by grantee for grants-by-delegate.
-- PK is (owner, grantee, raw path) with no rtrim. Live writes come from
-- writer.rs; this file also backfills from permission_updates.

ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS receipt_index INTEGER;
ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS log_index INTEGER;
ALTER TABLE permission_updates ADD COLUMN IF NOT EXISTS data_index INTEGER;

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
