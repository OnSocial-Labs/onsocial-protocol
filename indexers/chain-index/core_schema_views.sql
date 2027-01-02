-- ============================================================================
-- OnSocial Core – Live Views
-- ============================================================================
-- Layer 2: current-state entity views on top of the raw append-only
-- data_updates event log.
--
-- Core views are regular views so Hasura/OnAPI reads reflect indexed rows
-- immediately after ingestion. Performance depends on the indexes below.
--
-- Current-state views dedupe across all operations first, then filter to
-- active rows where needed.
--
-- This avoids stale positive state surviving after a later tombstone event.
-- Ordering includes receipt_id and id as deterministic tie-breakers so
-- multiple writes to the same logical key within one block resolve correctly.
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- Indexes on data_updates for efficient view queries
-- ────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_data_updates_data_type_account
  ON data_updates(data_type, account_id);

-- Composite index optimised for the dominant `os.query.raw.byType` shape:
--   WHERE data_type = $1 AND account_id = $2 ORDER BY block_height DESC LIMIT N
-- Lets PG do an index-only walk and stop at LIMIT, regardless of how many
-- other accounts wrote the same data_type.
CREATE INDEX IF NOT EXISTS idx_data_updates_data_type_account_block
  ON data_updates(data_type, account_id, block_height DESC);

CREATE INDEX IF NOT EXISTS idx_data_updates_target_account
  ON data_updates(target_account) WHERE target_account IS NOT NULL AND target_account != '';

CREATE INDEX IF NOT EXISTS idx_data_updates_data_type_block_height
  ON data_updates(data_type, block_height DESC);

CREATE INDEX IF NOT EXISTS idx_data_updates_parent_author
  ON data_updates(parent_author) WHERE parent_author IS NOT NULL AND parent_author != '';

CREATE INDEX IF NOT EXISTS idx_data_updates_group_id_data_type
  ON data_updates(group_id, data_type) WHERE group_id IS NOT NULL AND group_id != '';

CREATE INDEX IF NOT EXISTS idx_data_updates_post_group_channel
  ON data_updates(group_id, channel, block_height DESC)
  WHERE data_type = 'post' AND group_id IS NOT NULL AND group_id != '' AND channel IS NOT NULL AND channel != '';

CREATE INDEX IF NOT EXISTS idx_data_updates_post_group_kind
  ON data_updates(group_id, kind, block_height DESC)
  WHERE data_type = 'post' AND group_id IS NOT NULL AND group_id != '' AND kind IS NOT NULL AND kind != '';

-- Composite index for DISTINCT ON queries (covers the common sort order)
CREATE INDEX IF NOT EXISTS idx_data_updates_profile_dedup
  ON data_updates(account_id, data_id, block_height DESC) WHERE data_type = 'profile';

-- Face dedup indexes live in
-- migrations/20270101_profile_face_indexes.sql (CREATE INDEX CONCURRENTLY).
-- Do not create them here: views deploy uses --single-transaction, and
-- CONCURRENTLY cannot run inside a transaction. A blocking CREATE INDEX
-- would stall indexer writes while it builds.

CREATE INDEX IF NOT EXISTS idx_data_updates_post_dedup
  ON data_updates(account_id, data_id, block_height DESC) WHERE data_type = 'post';

CREATE INDEX IF NOT EXISTS idx_data_updates_standing_dedup
  ON data_updates(account_id, target_account, block_height DESC) WHERE data_type = 'standing';

CREATE INDEX IF NOT EXISTS idx_data_updates_reaction_dedup
  ON data_updates(account_id, path, block_height DESC) WHERE data_type = 'reaction';

-- Album fan counts: current loves for one creator + collection_id extract.
CREATE INDEX IF NOT EXISTS idx_data_updates_scarce_track_love
  ON data_updates (
    target_account,
    (SUBSTRING(path FROM '/scarce/([^/]+)/track/'))
  )
  WHERE data_type = 'reaction'
    AND reaction_kind = 'love'
    AND path LIKE '%/scarce/%/track/%';

-- Whole-drop loves (`scarce/{collectionId}`).
CREATE INDEX IF NOT EXISTS idx_data_updates_scarce_drop_love
  ON data_updates (
    target_account,
    (SUBSTRING(path FROM '/scarce/([^/]+)$'))
  )
  WHERE data_type = 'reaction'
    AND reaction_kind = 'love'
    AND path ~ '/scarce/[^/]+$';

CREATE INDEX IF NOT EXISTS idx_data_updates_claims_dedup
  ON data_updates(account_id, path, block_height DESC) WHERE data_type = 'claims';

CREATE INDEX IF NOT EXISTS idx_data_updates_graph_edge_dedup
  ON data_updates(path, block_height DESC)
  WHERE data_type IN ('standing', 'reaction', 'endorsement', 'claims');

CREATE INDEX IF NOT EXISTS idx_group_updates_group_block
  ON group_updates(group_id, block_height DESC)
  WHERE group_id IS NOT NULL AND group_id != '';

CREATE INDEX IF NOT EXISTS idx_group_updates_member_current
  ON group_updates(group_id, member_id, block_height DESC)
  WHERE group_id IS NOT NULL AND group_id != '' AND member_id IS NOT NULL AND member_id != '';

CREATE INDEX IF NOT EXISTS idx_group_updates_member_lookup
  ON group_updates(member_id, block_height DESC)
  WHERE member_id IS NOT NULL AND member_id != '';

CREATE INDEX IF NOT EXISTS idx_group_updates_blacklist_current
  ON group_updates(group_id, member_id, block_height DESC)
  WHERE operation IN ('add_to_blacklist', 'remove_from_blacklist');

-- ────────────────────────────────────────────────────────────────────────────
-- 1. profiles_current — latest profile fields per account
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profiles_current AS
SELECT DISTINCT ON (account_id, data_id)
  account_id,
  data_id        AS field,
  value,
  block_height,
  block_timestamp,
  operation,
  actor_id
FROM data_updates
WHERE data_type = 'profile'
ORDER BY account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 1b. pages_current — latest page KV entries per account (e.g. page/main)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW pages_current AS
SELECT DISTINCT ON (account_id, data_id)
  account_id,
  data_id,
  value,
  block_height,
  block_timestamp,
  operation,
  actor_id
FROM data_updates
WHERE data_type = 'page'
ORDER BY account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 1c. apps_current — latest row per full path under apps/<appId>/…
--     Keeps tombstones (latest operation may be delete).
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW apps_current AS
SELECT DISTINCT ON (path)
  path,
  account_id,
  data_id,
  app_relpath,
  value,
  value_json,
  operation,
  block_height,
  block_timestamp,
  receipt_id,
  author,
  actor_id
FROM data_updates
WHERE data_type = 'apps'
ORDER BY path, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. posts_current — sink-maintained TABLE (see core_schema.sql / combined_schema.sql)
-- ────────────────────────────────────────────────────────────────────────────

-- ────────────────────────────────────────────────────────────────────────────
-- 3. standings_current - standing relationships
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW standings_current AS
SELECT
  account_id,
  target_account,
  value,
  block_height,
  block_timestamp
FROM (
  SELECT DISTINCT ON (account_id, target_account)
    account_id,
    target_account,
    value,
    block_height,
    block_timestamp,
    operation,
    receipt_id,
    id
  FROM data_updates
  WHERE data_type = 'standing'
    AND target_account IS NOT NULL
    AND target_account != ''
  ORDER BY account_id, target_account, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
) latest
WHERE operation = 'set';

-- ────────────────────────────────────────────────────────────────────────────
-- 3b. mutual_standings_current — stands with a reciprocal edge (paginated reads)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW mutual_standings_current AS
SELECT
  s.account_id,
  s.target_account               AS mutual_account,
  s.value,
  s.block_height,
  s.block_timestamp
FROM standings_current s
WHERE EXISTS (
  SELECT 1
  FROM standings_current r
  WHERE r.account_id = s.target_account
    AND r.target_account = s.account_id
);

-- ────────────────────────────────────────────────────────────────────────────
-- 3c. groups_current — latest indexed group metadata per group
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW groups_current AS
WITH config_events AS (
  SELECT
    group_id,
    author,
    name,
    is_public,
    creator_role,
    storage_allocation,
    block_height,
    block_timestamp,
    receipt_id,
    id,
    operation,
    extra_data,
    value,
    COALESCE(
      NULLIF(value, '')::jsonb,
      CASE
        WHEN extra_data ~ '^[\{]' THEN extra_data::jsonb -> 'value'
        ELSE NULL
      END,
      '{}'::jsonb
    ) AS config_json
  FROM group_updates
  WHERE group_id IS NOT NULL
    AND group_id != ''
    AND operation IN (
      'create_group',
      'group_updated',
      'metadata_updated',
      'privacy_changed'
    )
),
latest AS (
  SELECT DISTINCT ON (group_id)
    group_id,
    author,
    name,
    is_public,
    creator_role,
    storage_allocation,
    block_height,
    block_timestamp,
    operation,
    config_json
  FROM config_events
  ORDER BY group_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
)
SELECT
  group_id,
  author                       AS owner_id,
  COALESCE(
    NULLIF(name, ''),
    NULLIF(config_json ->> 'name', '')
  )                            AS group_name,
  COALESCE(
    is_public,
    NOT COALESCE((config_json ->> 'is_private')::boolean, false)
  )                            AS is_public,
  creator_role,
  storage_allocation,
  block_height,
  block_timestamp,
  operation,
  NULLIF(config_json ->> 'description', '') AS group_description,
  NULLIF(config_json #>> '{x,onsocial,banner,cid}', '') AS group_banner_cid,
  NULLIF(config_json #>> '{x,onsocial,badge,cid}', '') AS group_badge_cid,
  COALESCE(
    (config_json ->> 'member_driven') = 'true',
    (config_json ->> 'memberDriven') = 'true',
    false
  )                            AS is_member_driven,
  -- Topics from latest config JSON (card / shell first paint; no RPC).
  COALESCE(
    (
      SELECT ARRAY(
        SELECT NULLIF(BTRIM(t.topic), '')
        FROM jsonb_array_elements_text(
          CASE
            WHEN jsonb_typeof(config_json -> 'topics') = 'array'
              THEN config_json -> 'topics'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS t(topic, ord)
        WHERE NULLIF(BTRIM(t.topic), '') IS NOT NULL
        ORDER BY t.ord
      )
    ),
    '{}'::text[]
  )                            AS group_topics
FROM latest;

-- ────────────────────────────────────────────────────────────────────────────
-- 3d. group_members_current — active group memberships by member
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW group_members_current AS
WITH membership_events AS (
  SELECT
    group_id,
    author                    AS member_id,
    COALESCE(NULLIF(creator_role, ''), 'owner') AS role,
    255                       AS level,
    TRUE                      AS is_owner,
    operation,
    block_height,
    block_timestamp,
    receipt_id,
    id
  FROM group_updates
  WHERE group_id IS NOT NULL
    AND group_id != ''
    AND author IS NOT NULL
    AND author != ''
    AND operation = 'create_group'

  UNION ALL

  SELECT
    group_id,
    member_id,
    role,
    level,
    FALSE                     AS is_owner,
    operation,
    block_height,
    block_timestamp,
    receipt_id,
    id
  FROM group_updates
  WHERE group_id IS NOT NULL
    AND group_id != ''
    AND member_id IS NOT NULL
    AND member_id != ''
    AND operation IN ('add_member', 'remove_member', 'add_to_blacklist')
), latest AS (
  SELECT DISTINCT ON (group_id, member_id)
    group_id,
    member_id,
    role,
    level,
    is_owner,
    operation,
    block_height,
    block_timestamp,
    receipt_id,
    id
  FROM membership_events
  ORDER BY group_id, member_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
)
SELECT
  latest.group_id,
  latest.member_id,
  COALESCE(NULLIF(latest.role, ''), CASE WHEN latest.is_owner THEN 'owner' ELSE 'member' END) AS role,
  latest.level,
  latest.is_owner,
  (latest.is_owner OR latest.level >= 3) AS is_admin,
  (latest.is_owner OR latest.level >= 2) AS can_moderate,
  groups_current.group_name,
  groups_current.is_public,
  latest.block_height,
  latest.block_timestamp,
  groups_current.group_description,
  groups_current.group_banner_cid,
  groups_current.group_badge_cid,
  groups_current.is_member_driven,
  groups_current.group_topics
FROM latest
LEFT JOIN groups_current ON groups_current.group_id = latest.group_id
WHERE latest.operation IN ('create_group', 'add_member');

-- ────────────────────────────────────────────────────────────────────────────
-- 3d2. group_member_counts — roster size per guild (Discover member sort)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW group_member_counts AS
SELECT
  group_id,
  COUNT(*)::BIGINT AS member_count
FROM group_members_current
GROUP BY group_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 3d3. groups_by_member_count — groups_current + member_count for browse
-- Order by member_count DESC in Hasura for Discover guild peeks / tab.
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW groups_by_member_count AS
SELECT
  g.group_id,
  g.owner_id,
  g.group_name,
  g.is_public,
  g.creator_role,
  g.storage_allocation,
  g.block_height,
  g.block_timestamp,
  g.operation,
  g.group_description,
  g.group_banner_cid,
  g.group_badge_cid,
  g.is_member_driven,
  g.group_topics,
  COALESCE(c.member_count, 0)::BIGINT AS member_count
FROM groups_current g
LEFT JOIN group_member_counts c ON c.group_id = g.group_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 3e. group_blacklist_current — active guild bans (blacklist)
-- Latest add_to_blacklist / remove_from_blacklist per (group, member);
-- keep only rows whose latest op is add_to_blacklist.
-- Unban clears the ban; membership is not restored (user must rejoin).
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW group_blacklist_current AS
WITH blacklist_events AS (
  SELECT
    group_id,
    member_id,
    operation,
    block_height,
    block_timestamp,
    receipt_id,
    id
  FROM group_updates
  WHERE group_id IS NOT NULL
    AND group_id != ''
    AND member_id IS NOT NULL
    AND member_id != ''
    AND operation IN ('add_to_blacklist', 'remove_from_blacklist')
), latest AS (
  SELECT DISTINCT ON (group_id, member_id)
    group_id,
    member_id,
    operation,
    block_height,
    block_timestamp,
    receipt_id,
    id
  FROM blacklist_events
  ORDER BY group_id, member_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
)
SELECT
  latest.group_id,
  latest.member_id,
  latest.block_height,
  latest.block_timestamp,
  groups_current.group_name,
  groups_current.is_public,
  groups_current.is_member_driven
FROM latest
LEFT JOIN groups_current ON groups_current.group_id = latest.group_id
WHERE latest.operation = 'add_to_blacklist';

-- ────────────────────────────────────────────────────────────────────────────
-- 4. reactions_current — sink-maintained TABLE (see core_schema.sql / combined_schema.sql)
-- ────────────────────────────────────────────────────────────────────────────

-- ────────────────────────────────────────────────────────────────────────────
-- 5. reaction_counts — aggregate reaction counts per target post, per kind
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW reaction_counts AS
SELECT
  post_owner,
  reaction_kind,
  SUBSTRING(path FROM '/reaction/[^/]+/[^/]+/(.+)$') AS post_path,
  COUNT(*)                                            AS reaction_count,
  MAX(block_height)                                   AS last_reaction_block
FROM reactions_current
WHERE operation = 'set'
GROUP BY post_owner, reaction_kind, SUBSTRING(path FROM '/reaction/[^/]+/[^/]+/(.+)$');

-- ────────────────────────────────────────────────────────────────────────────
-- 5b. scarce_album_love_fans — distinct non-creator loves per music drop
-- ────────────────────────────────────────────────────────────────────────────
-- One row per (creator, collection). Filter by post_owner + collection_id.
-- Summing reaction_counts across tracks would double-count multi-track fans.

CREATE OR REPLACE VIEW scarce_album_love_fans AS
SELECT
  post_owner,
  SUBSTRING(path FROM '/scarce/([^/]+)/track/') AS collection_id,
  COUNT(DISTINCT account_id) FILTER (
    WHERE lower(account_id) IS DISTINCT FROM lower(post_owner)
  ) AS fan_count,
  MAX(block_height) AS last_love_block
FROM reactions_current
WHERE operation = 'set'
  AND reaction_kind = 'love'
  AND path LIKE '%/scarce/%/track/%'
GROUP BY post_owner, SUBSTRING(path FROM '/scarce/([^/]+)/track/');

-- ────────────────────────────────────────────────────────────────────────────
-- 5c. scarce_album_love_fan_ids — top recent fans per music drop (facepile)
-- ────────────────────────────────────────────────────────────────────────────
-- One row per (creator, collection). fan_account_ids = up to 5 most recent
-- non-creator lovers (by last love block). fan_count matches the count view.

CREATE OR REPLACE VIEW scarce_album_love_fan_ids AS
WITH fan_loves AS (
  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)/track/') AS collection_id,
    account_id,
    MAX(block_height) AS last_love_block
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path LIKE '%/scarce/%/track/%'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)
  GROUP BY
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)/track/'),
    account_id
),
ranked AS (
  SELECT
    post_owner,
    collection_id,
    account_id,
    last_love_block,
    ROW_NUMBER() OVER (
      PARTITION BY post_owner, collection_id
      ORDER BY last_love_block DESC, account_id ASC
    ) AS rn
  FROM fan_loves
)
SELECT
  post_owner,
  collection_id,
  COALESCE(
    array_agg(account_id ORDER BY rn) FILTER (WHERE rn <= 5),
    ARRAY[]::text[]
  ) AS fan_account_ids,
  COUNT(*)::bigint AS fan_count,
  MAX(last_love_block) AS last_love_block
FROM ranked
GROUP BY post_owner, collection_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 5d. scarce_drop_love_fans — distinct non-creator loves on the Drop as a whole
-- ────────────────────────────────────────────────────────────────────────────
-- Content path `scarce/{collectionId}` (cards, books, optional album-level love).
-- Excludes track loves (`scarce/{id}/track/...`) — those stay in 5b/5c.

CREATE OR REPLACE VIEW scarce_drop_love_fans AS
SELECT
  post_owner,
  SUBSTRING(path FROM '/scarce/([^/]+)$') AS collection_id,
  COUNT(DISTINCT account_id) FILTER (
    WHERE lower(account_id) IS DISTINCT FROM lower(post_owner)
  ) AS fan_count,
  MAX(block_height) AS last_love_block
FROM reactions_current
WHERE operation = 'set'
  AND reaction_kind = 'love'
  AND path ~ '/scarce/[^/]+$'
GROUP BY post_owner, SUBSTRING(path FROM '/scarce/([^/]+)$');

-- ────────────────────────────────────────────────────────────────────────────
-- 5e. scarce_drop_love_fan_ids — top recent fans for whole-Drop loves
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW scarce_drop_love_fan_ids AS
WITH fan_loves AS (
  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)$') AS collection_id,
    account_id,
    MAX(block_height) AS last_love_block
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path ~ '/scarce/[^/]+$'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)
  GROUP BY
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)$'),
    account_id
),
ranked AS (
  SELECT
    post_owner,
    collection_id,
    account_id,
    last_love_block,
    ROW_NUMBER() OVER (
      PARTITION BY post_owner, collection_id
      ORDER BY last_love_block DESC, account_id ASC
    ) AS rn
  FROM fan_loves
)
SELECT
  post_owner,
  collection_id,
  COALESCE(
    array_agg(account_id ORDER BY rn) FILTER (WHERE rn <= 5),
    ARRAY[]::text[]
  ) AS fan_account_ids,
  COUNT(*)::bigint AS fan_count,
  MAX(last_love_block) AS last_love_block
FROM ranked
GROUP BY post_owner, collection_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 5f. scarce_collection_love_fans — discovery fans (track ∪ drop-level, distinct)
-- ────────────────────────────────────────────────────────────────────────────
-- One row per (creator, collection). Music track loves + whole-Drop loves,
-- deduped by account so a person who loved two tracks (or track + drop) counts once.

CREATE OR REPLACE VIEW scarce_collection_love_fans AS
WITH loves AS (
  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)/track/') AS collection_id,
    account_id,
    block_height
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path LIKE '%/scarce/%/track/%'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)

  UNION ALL

  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)$') AS collection_id,
    account_id,
    block_height
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path ~ '/scarce/[^/]+$'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)
),
dedup AS (
  SELECT
    post_owner,
    collection_id,
    account_id,
    MAX(block_height) AS last_love_block
  FROM loves
  WHERE collection_id IS NOT NULL AND collection_id <> ''
  GROUP BY post_owner, collection_id, account_id
)
SELECT
  post_owner,
  collection_id,
  COUNT(*)::bigint AS fan_count,
  MAX(last_love_block) AS last_love_block
FROM dedup
GROUP BY post_owner, collection_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 5g. scarce_collection_love_fan_ids — discovery facepile (union, top 5)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW scarce_collection_love_fan_ids AS
WITH loves AS (
  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)/track/') AS collection_id,
    account_id,
    block_height
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path LIKE '%/scarce/%/track/%'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)

  UNION ALL

  SELECT
    post_owner,
    SUBSTRING(path FROM '/scarce/([^/]+)$') AS collection_id,
    account_id,
    block_height
  FROM reactions_current
  WHERE operation = 'set'
    AND reaction_kind = 'love'
    AND path ~ '/scarce/[^/]+$'
    AND lower(account_id) IS DISTINCT FROM lower(post_owner)
),
fan_loves AS (
  SELECT
    post_owner,
    collection_id,
    account_id,
    MAX(block_height) AS last_love_block
  FROM loves
  WHERE collection_id IS NOT NULL AND collection_id <> ''
  GROUP BY post_owner, collection_id, account_id
),
ranked AS (
  SELECT
    post_owner,
    collection_id,
    account_id,
    last_love_block,
    ROW_NUMBER() OVER (
      PARTITION BY post_owner, collection_id
      ORDER BY last_love_block DESC, account_id ASC
    ) AS rn
  FROM fan_loves
)
SELECT
  post_owner,
  collection_id,
  COALESCE(
    array_agg(account_id ORDER BY rn) FILTER (WHERE rn <= 5),
    ARRAY[]::text[]
  ) AS fan_account_ids,
  COUNT(*)::bigint AS fan_count,
  MAX(last_love_block) AS last_love_block
FROM ranked
GROUP BY post_owner, collection_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 6. standing_counts — incoming standing counts per account
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW standing_counts AS
SELECT
  target_account                AS account_id,
  COUNT(*)                      AS standing_with_count,
  MAX(block_height)             AS last_standing_block
FROM standings_current
GROUP BY target_account;

CREATE OR REPLACE VIEW standing_out_counts AS
SELECT
  account_id,
  COUNT(*)                      AS standing_with_others_count,
  MAX(block_height)             AS last_standing_block
FROM standings_current
GROUP BY account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 6a. jobs_current — latest hiring listing per (org, job id)
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_data_updates_jobs_dedup
  ON data_updates(account_id, data_id, block_height DESC)
  WHERE data_type = 'jobs';

CREATE OR REPLACE VIEW jobs_current AS
SELECT DISTINCT ON (account_id, data_id)
  account_id,
  data_id                      AS job_id,
  path,
  value,
  value_json,
  block_height,
  block_timestamp,
  operation
FROM data_updates
WHERE data_type = 'jobs'
ORDER BY account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

CREATE INDEX IF NOT EXISTS idx_data_updates_offers_dedup
  ON data_updates(account_id, data_id, block_height DESC)
  WHERE data_type = 'offers';

CREATE OR REPLACE VIEW offers_current AS
SELECT DISTINCT ON (account_id, data_id)
  account_id,
  data_id                      AS offer_id,
  path,
  value,
  value_json,
  block_height,
  block_timestamp,
  operation
FROM data_updates
WHERE data_type = 'offers'
ORDER BY account_id, data_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 6b0. profile_faces_current — table-maintained 1-row-per-account face state
--      Keeps profile_search & portfolio face reads O(1) by account_id PK
--      without rescanning data_updates on every profile/page lookup.
-- ────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS profile_faces_current (
  account_id              TEXT PRIMARY KEY,
  name                    TEXT,
  bio                     TEXT,
  avatar                  TEXT,
  banner                  TEXT,
  kind                    TEXT,
  industry                TEXT,
  tags_json               TEXT,
  page_config             TEXT,
  first_profile_timestamp BIGINT,
  last_profile_block      BIGINT,
  last_profile_timestamp  BIGINT
);

CREATE OR REPLACE FUNCTION refresh_profile_face_row(p_account_id TEXT)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_name                    TEXT;
  v_bio                     TEXT;
  v_avatar                  TEXT;
  v_banner                  TEXT;
  v_kind                    TEXT;
  v_industry                TEXT;
  v_tags_json               TEXT;
  v_page_config             TEXT;
  v_first_profile_timestamp BIGINT;
  v_last_profile_block      BIGINT;
  v_last_profile_timestamp  BIGINT;
BEGIN
  IF p_account_id IS NULL OR p_account_id = '' THEN
    RETURN;
  END IF;

  SELECT
    MAX(value) FILTER (WHERE field = 'name'),
    MAX(value) FILTER (WHERE field = 'bio'),
    MAX(value) FILTER (WHERE field = 'avatar'),
    MAX(value) FILTER (WHERE field = 'banner'),
    MAX(value) FILTER (WHERE field = 'kind'),
    MAX(value) FILTER (WHERE field = 'industry'),
    MAX(value) FILTER (WHERE field = 'tags'),
    MAX(block_height),
    MAX(block_timestamp)
  INTO
    v_name,
    v_bio,
    v_avatar,
    v_banner,
    v_kind,
    v_industry,
    v_tags_json,
    v_last_profile_block,
    v_last_profile_timestamp
  FROM profiles_current
  WHERE account_id = p_account_id
    AND operation = 'set'
    AND value IS NOT NULL;

  IF v_name IS NULL AND v_bio IS NULL AND v_avatar IS NULL AND v_banner IS NULL THEN
    DELETE FROM profile_faces_current WHERE account_id = p_account_id;
    RETURN;
  END IF;

  SELECT value
  INTO v_page_config
  FROM pages_current
  WHERE account_id = p_account_id
    AND data_id = 'main'
    AND operation = 'set'
  LIMIT 1;

  SELECT MIN(block_timestamp)
  INTO v_first_profile_timestamp
  FROM data_updates
  WHERE account_id = p_account_id
    AND data_type = 'profile'
    AND operation = 'set'
    AND value IS NOT NULL
    AND data_id IN ('name', 'bio', 'avatar', 'banner');

  INSERT INTO profile_faces_current (
    account_id,
    name,
    bio,
    avatar,
    banner,
    kind,
    industry,
    tags_json,
    page_config,
    first_profile_timestamp,
    last_profile_block,
    last_profile_timestamp
  )
  VALUES (
    p_account_id,
    v_name,
    v_bio,
    v_avatar,
    v_banner,
    v_kind,
    v_industry,
    v_tags_json,
    v_page_config,
    v_first_profile_timestamp,
    v_last_profile_block,
    v_last_profile_timestamp
  )
  ON CONFLICT (account_id) DO UPDATE SET
    name                    = EXCLUDED.name,
    bio                     = EXCLUDED.bio,
    avatar                  = EXCLUDED.avatar,
    banner                  = EXCLUDED.banner,
    kind                    = EXCLUDED.kind,
    industry                = EXCLUDED.industry,
    tags_json               = EXCLUDED.tags_json,
    page_config             = EXCLUDED.page_config,
    first_profile_timestamp = EXCLUDED.first_profile_timestamp,
    last_profile_block      = EXCLUDED.last_profile_block,
    last_profile_timestamp  = EXCLUDED.last_profile_timestamp;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_profile_faces_current()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  LOCK TABLE profile_faces_current IN EXCLUSIVE MODE;

  WITH active_profile_fields AS (
    SELECT account_id, field, value, block_height, block_timestamp
    FROM profiles_current
    WHERE operation = 'set'
      AND value IS NOT NULL
  ),
  profile_rows AS (
    SELECT
      account_id,
      MAX(value) FILTER (WHERE field = 'name')      AS name,
      MAX(value) FILTER (WHERE field = 'bio')       AS bio,
      MAX(value) FILTER (WHERE field = 'avatar')    AS avatar,
      MAX(value) FILTER (WHERE field = 'banner')    AS banner,
      MAX(value) FILTER (WHERE field = 'kind')      AS kind,
      MAX(value) FILTER (WHERE field = 'industry')  AS industry,
      MAX(value) FILTER (WHERE field = 'tags')      AS tags_json,
      MAX(block_height)                             AS last_profile_block,
      MAX(block_timestamp)                          AS last_profile_timestamp
    FROM active_profile_fields
    GROUP BY account_id
  ),
  profile_since AS (
    SELECT
      account_id,
      MIN(block_timestamp) AS first_profile_timestamp
    FROM data_updates
    WHERE data_type = 'profile'
      AND operation = 'set'
      AND value IS NOT NULL
      AND data_id IN ('name', 'bio', 'avatar', 'banner')
    GROUP BY account_id
  ),
  main_pages AS (
    SELECT account_id, value AS page_config
    FROM pages_current
    WHERE data_id = 'main'
      AND operation = 'set'
  ),
  live_faces AS (
    SELECT
      p.account_id,
      p.name,
      p.bio,
      p.avatar,
      p.banner,
      p.kind,
      p.industry,
      p.tags_json,
      mp.page_config,
      ps.first_profile_timestamp,
      p.last_profile_block,
      p.last_profile_timestamp
    FROM profile_rows p
    LEFT JOIN profile_since ps ON ps.account_id = p.account_id
    LEFT JOIN main_pages mp ON mp.account_id = p.account_id
    WHERE p.name IS NOT NULL
       OR p.bio IS NOT NULL
       OR p.avatar IS NOT NULL
       OR p.banner IS NOT NULL
  )
  INSERT INTO profile_faces_current (
    account_id,
    name,
    bio,
    avatar,
    banner,
    kind,
    industry,
    tags_json,
    page_config,
    first_profile_timestamp,
    last_profile_block,
    last_profile_timestamp
  )
  SELECT
    account_id,
    name,
    bio,
    avatar,
    banner,
    kind,
    industry,
    tags_json,
    page_config,
    first_profile_timestamp,
    last_profile_block,
    last_profile_timestamp
  FROM live_faces
  ON CONFLICT (account_id) DO UPDATE SET
    name                    = EXCLUDED.name,
    bio                     = EXCLUDED.bio,
    avatar                  = EXCLUDED.avatar,
    banner                  = EXCLUDED.banner,
    kind                    = EXCLUDED.kind,
    industry                = EXCLUDED.industry,
    tags_json               = EXCLUDED.tags_json,
    page_config             = EXCLUDED.page_config,
    first_profile_timestamp = EXCLUDED.first_profile_timestamp,
    last_profile_block      = EXCLUDED.last_profile_block,
    last_profile_timestamp  = EXCLUDED.last_profile_timestamp;

  DELETE FROM profile_faces_current AS state
  WHERE NOT EXISTS (
    SELECT 1
    FROM profiles_current pc
    WHERE pc.account_id = state.account_id
      AND pc.operation = 'set'
      AND pc.value IS NOT NULL
      AND pc.field IN ('name', 'bio', 'avatar', 'banner')
  );
END;
$$;

CREATE OR REPLACE FUNCTION apply_profile_face_delta()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.data_type = 'profile' OR (OLD.data_type = 'page' AND OLD.data_id = 'main') THEN
      PERFORM refresh_profile_face_row(OLD.account_id);
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
    AND (
      OLD.account_id IS DISTINCT FROM NEW.account_id
      OR OLD.data_type IS DISTINCT FROM NEW.data_type
      OR OLD.data_id IS DISTINCT FROM NEW.data_id
    )
    AND (
      OLD.data_type = 'profile'
      OR (OLD.data_type = 'page' AND OLD.data_id = 'main')
    ) THEN
    PERFORM refresh_profile_face_row(OLD.account_id);
  END IF;

  IF NEW.data_type = 'profile' OR (NEW.data_type = 'page' AND NEW.data_id = 'main') THEN
    PERFORM refresh_profile_face_row(NEW.account_id);
  END IF;
  RETURN NEW;
END;
$$;

-- Atomic swap: autocommit applies (CI / validate_sql) never leave a window
-- with neither the old trigger nor the filtered set. Create the filtered
-- triggers first, then drop the unfiltered name.
DO $$
BEGIN
  IF to_regclass('public.data_updates') IS NULL THEN
    RETURN;
  END IF;

  DROP TRIGGER IF EXISTS trg_profile_faces_current_insert ON data_updates;
  DROP TRIGGER IF EXISTS trg_profile_faces_current_update ON data_updates;
  DROP TRIGGER IF EXISTS trg_profile_faces_current_delete ON data_updates;

  CREATE TRIGGER trg_profile_faces_current_insert
    AFTER INSERT ON data_updates
    FOR EACH ROW
    WHEN (NEW.data_type IN ('profile', 'page'))
    EXECUTE FUNCTION apply_profile_face_delta();

  CREATE TRIGGER trg_profile_faces_current_update
    AFTER UPDATE ON data_updates
    FOR EACH ROW
    WHEN (
      OLD.data_type IN ('profile', 'page')
      OR NEW.data_type IN ('profile', 'page')
    )
    EXECUTE FUNCTION apply_profile_face_delta();

  CREATE TRIGGER trg_profile_faces_current_delete
    AFTER DELETE ON data_updates
    FOR EACH ROW
    WHEN (OLD.data_type IN ('profile', 'page'))
    EXECUTE FUNCTION apply_profile_face_delta();

  DROP TRIGGER IF EXISTS trg_profile_faces_current_sync ON data_updates;
END $$;

-- Backfill on schema apply (idempotent).
SELECT refresh_profile_faces_current();

-- ────────────────────────────────────────────────────────────────────────────
-- 6b. profile_search — one row per profile for discovery/search
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_search AS
WITH open_job_counts AS (
  SELECT
    account_id,
    COUNT(*) AS open_jobs_count
  FROM jobs_current
  WHERE operation = 'set'
    AND COALESCE(NULLIF(value_json ->> 'ends', '')::numeric, 0)
      >= (EXTRACT(EPOCH FROM NOW()) * 1000)
  GROUP BY account_id
),
offer_counts AS (
  SELECT
    account_id,
    COUNT(*) AS offer_count
  FROM offers_current
  WHERE operation = 'set'
    AND COALESCE(NULLIF(value_json ->> 'title', ''), '') <> ''
  GROUP BY account_id
),
mutual_standing_counts AS (
  SELECT
    s.account_id,
    COUNT(*) AS mutual_standing_count
  FROM standings_current s
  JOIN standings_current reverse_s
    ON reverse_s.account_id = s.target_account
   AND reverse_s.target_account = s.account_id
  GROUP BY s.account_id
),
endorsement_latest AS (
  SELECT DISTINCT ON (account_id, path)
    account_id      AS issuer,
    target_account  AS target,
    block_height,
    operation
  FROM data_updates
  WHERE data_type = 'endorsement'
    AND account_id IS NOT NULL
    AND account_id != ''
    AND target_account IS NOT NULL
    AND target_account != ''
    AND path IS NOT NULL
    AND path != ''
  ORDER BY account_id, path, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
),
endorsement_received_counts AS (
  SELECT
    target AS account_id,
    COUNT(*)          AS endorsements_received_count,
    MAX(block_height) AS last_endorsement_block
  FROM endorsement_latest
  WHERE operation = 'set'
  GROUP BY target
),
endorsement_given_counts AS (
  SELECT
    issuer AS account_id,
    COUNT(*)          AS endorsements_given_count,
    MAX(block_height) AS last_endorsement_block
  FROM endorsement_latest
  WHERE operation = 'set'
  GROUP BY issuer
)
SELECT
  p.account_id,
  p.name,
  p.bio,
  p.avatar,
  p.banner,
  COALESCE(sc.standing_with_count, 0)         AS standing_count,
  COALESCE(soc.standing_with_others_count, 0) AS standing_with_count,
  p.last_profile_block,
  p.last_profile_timestamp,
  GREATEST(
    COALESCE(p.last_profile_block, 0),
    COALESCE(sc.last_standing_block, 0),
    COALESCE(soc.last_standing_block, 0),
    COALESCE(erc.last_endorsement_block, 0),
    COALESCE(egc.last_endorsement_block, 0)
  ) AS last_activity_block,
  LOWER(CONCAT_WS(
    ' ',
    p.account_id,
    p.name,
    p.bio,
    p.industry,
    regexp_replace(COALESCE(p.tags_json, ''), '[][",]', ' ', 'g')
  )) AS search_text,
  COALESCE(msc.mutual_standing_count, 0)      AS mutual_standing_count,
  COALESCE(erc.endorsements_received_count, 0) AS endorsements_received_count,
  COALESCE(egc.endorsements_given_count, 0)   AS endorsements_given_count,
  p.first_profile_timestamp,
  p.kind,
  p.industry,
  COALESCE(ojc.open_jobs_count, 0)            AS open_jobs_count,
  COALESCE(oc.offer_count, 0)                 AS offer_count,
  p.page_config
FROM profile_faces_current p
LEFT JOIN standing_counts sc ON sc.account_id = p.account_id
LEFT JOIN standing_out_counts soc ON soc.account_id = p.account_id
LEFT JOIN mutual_standing_counts msc ON msc.account_id = p.account_id
LEFT JOIN endorsement_received_counts erc ON erc.account_id = p.account_id
LEFT JOIN endorsement_given_counts egc ON egc.account_id = p.account_id
LEFT JOIN open_job_counts ojc ON ojc.account_id = p.account_id
LEFT JOIN offer_counts oc ON oc.account_id = p.account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 6b2. jobs_search — open roles joined to the org face
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW jobs_search AS
WITH org_faces AS (
  SELECT
    account_id,
    MAX(value) FILTER (WHERE field = 'name')      AS name,
    MAX(value) FILTER (WHERE field = 'kind')      AS kind,
    MAX(value) FILTER (WHERE field = 'industry')  AS industry,
    MAX(value) FILTER (WHERE field = 'avatar')    AS avatar
  FROM profiles_current
  WHERE operation = 'set'
    AND value IS NOT NULL
    AND field IN ('name', 'kind', 'industry', 'avatar')
  GROUP BY account_id
)
SELECT
  j.account_id                                              AS org_account_id,
  j.job_id,
  j.path,
  COALESCE(j.value_json ->> 'title', '')                    AS title,
  NULLIF(j.value_json ->> 'description', '')                AS description,
  NULLIF(j.value_json ->> 'url', '')                        AS url,
  NULLIF(j.value_json ->> 'ends', '')::bigint               AS ends,
  NULLIF(j.value_json ->> 'since', '')::bigint              AS since,
  p.name                                                    AS org_name,
  p.kind                                                    AS org_kind,
  p.industry                                                AS org_industry,
  p.avatar                                                  AS org_avatar,
  LOWER(
    CONCAT_WS(
      ' ',
      j.account_id,
      p.name,
      j.value_json ->> 'title',
      j.value_json ->> 'description',
      p.industry
    )
  )                                                         AS search_text,
  j.block_height,
  j.block_timestamp
FROM jobs_current j
LEFT JOIN org_faces p ON p.account_id = j.account_id
WHERE j.operation = 'set'
  AND COALESCE(NULLIF(j.value_json ->> 'ends', '')::numeric, 0)
    >= (EXTRACT(EPOCH FROM NOW()) * 1000);

-- ────────────────────────────────────────────────────────────────────────────
-- 6b3. offers_search — standing services joined to the profile face
-- ────────────────────────────────────────────────────────────────────────────

DROP VIEW IF EXISTS offers_search;
CREATE VIEW offers_search AS
WITH profile_faces AS (
  SELECT
    account_id,
    MAX(value) FILTER (WHERE field = 'name')      AS name,
    MAX(value) FILTER (WHERE field = 'kind')      AS kind,
    MAX(value) FILTER (WHERE field = 'industry')  AS industry,
    MAX(value) FILTER (WHERE field = 'avatar')    AS avatar
  FROM profiles_current
  WHERE operation = 'set'
    AND value IS NOT NULL
    AND field IN ('name', 'kind', 'industry', 'avatar')
  GROUP BY account_id
)
SELECT
  o.account_id                                              AS account_id,
  o.offer_id,
  o.path,
  COALESCE(o.value_json ->> 'title', '')                    AS title,
  NULLIF(o.value_json ->> 'description', '')                AS description,
  NULLIF(o.value_json ->> 'url', '')                        AS url,
  NULLIF(o.value_json ->> 'since', '')::bigint              AS since,
  p.name                                                    AS profile_name,
  p.kind                                                    AS profile_kind,
  p.industry                                                AS profile_industry,
  p.avatar                                                  AS profile_avatar,
  LOWER(
    CONCAT_WS(
      ' ',
      o.account_id,
      p.name,
      o.value_json ->> 'title',
      o.value_json ->> 'description',
      p.industry
    )
  )                                                         AS search_text,
  o.block_height,
  o.block_timestamp
FROM offers_current o
LEFT JOIN profile_faces p ON p.account_id = o.account_id
WHERE o.operation = 'set'
  AND COALESCE(NULLIF(o.value_json ->> 'title', ''), '') <> '';

-- ────────────────────────────────────────────────────────────────────────────
-- 6b4. articles_search — longform essays by title, excerpt, and author.
--     The partial index scans essays, not every post body.
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_posts_current_longform_recent
  ON posts_current (block_height DESC, post_id DESC)
  WHERE kind = 'longform'
    AND is_group_content IS NOT TRUE
    AND COALESCE(parent_path, '') = '';

CREATE OR REPLACE VIEW articles_search AS
SELECT
  article.account_id,
  article.post_id,
  article.title,
  NULLIF(article.excerpt, '') AS excerpt,
  LOWER(
    CONCAT_WS(
      ' ',
      article.account_id,
      article.title,
      NULLIF(article.excerpt, '')
    )
  ) AS search_text,
  article.block_height,
  article.block_timestamp
FROM (
  SELECT
    p.account_id,
    p.post_id,
    p.block_height,
    p.block_timestamp,
    btrim(
      COALESCE(p.value::jsonb #>> '{x,onsocial,article,title}', '')
    ) AS title,
    btrim(
      COALESCE(p.value::jsonb #>> '{x,onsocial,article,excerpt}', '')
    ) AS excerpt
  FROM posts_current p
  WHERE p.kind = 'longform'
    AND p.is_group_content IS NOT TRUE
    AND COALESCE(p.parent_path, '') = ''
    AND p.value ~ '^[\{]'
) article
WHERE article.title <> '';

-- ────────────────────────────────────────────────────────────────────────────
-- 6c. post_amplify_heat — stub (0 heat). Real formula in
--     social_spend_schema_views.sql when social_spend_events is present.
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW post_amplify_heat AS
SELECT
  NULL::text AS post_path,
  0::double precision AS heat
WHERE false;

-- Lifetime amplify (`boost_post`) totals. Stub until social_spend views load.
CREATE OR REPLACE VIEW post_amplify_counts AS
SELECT
  NULL::text AS post_path,
  0::bigint AS amplify_count
WHERE false;

-- ────────────────────────────────────────────────────────────────────────────
-- 6d. posts_feed — posts + author shell + guild name + heat + public counts
-- and the quoted post (plus that post's own quote, for a repost of a quote).
-- Counts are this row's. A repost card reads them from quoted_post.
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION post_content_path(
  account_id text,
  post_id text,
  group_id text
) RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN group_id IS NOT NULL AND btrim(group_id) <> ''
      THEN account_id || '/groups/' || group_id || '/content/post/' || post_id
    ELSE account_id || '/post/' || post_id
  END
$$;

-- feed_recent / feed_hot keyset indexes live in
-- migrations/20261124_feed_keyset_indexes.sql (CREATE INDEX CONCURRENTLY).
-- Do not create them here: views deploy uses --single-transaction, and
-- CONCURRENTLY cannot run inside a transaction.

-- New overload first (amplify_count). Live DBs still have the old 26-arg
-- shell in use by posts_feed — dropping it first rolls the whole views
-- update back. Create here, retarget posts_feed below, then drop the old
-- signature after that view replaces.
CREATE OR REPLACE FUNCTION post_feed_shell(
  account_id text,
  post_id text,
  value text,
  block_height bigint,
  block_timestamp bigint,
  receipt_id text,
  parent_path text,
  parent_author text,
  parent_type text,
  ref_path text,
  ref_author text,
  ref_type text,
  channel text,
  kind text,
  audiences text,
  group_id text,
  is_group_content boolean,
  root_path text,
  root_author text,
  author_name text,
  author_avatar text,
  group_name text,
  reply_count bigint,
  quote_count bigint,
  repost_count bigint,
  reaction_count bigint,
  amplify_count bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN account_id IS NULL OR post_id IS NULL THEN NULL
    ELSE jsonb_build_object(
      'accountId', account_id,
      'postId', post_id,
      'value', value,
      'blockHeight', block_height::text,
      'blockTimestamp', block_timestamp::text,
      'receiptId', receipt_id,
      'parentPath', parent_path,
      'parentAuthor', parent_author,
      'parentType', parent_type,
      'refPath', ref_path,
      'refAuthor', ref_author,
      'refType', ref_type,
      'channel', channel,
      'kind', kind,
      'audiences', audiences,
      'groupId', group_id,
      'isGroupContent', is_group_content,
      'rootPath', root_path,
      'rootAuthor', root_author,
      'authorName', author_name,
      'authorAvatar', author_avatar,
      'groupName', group_name,
      'replyCount', reply_count::text,
      'quoteCount', quote_count::text,
      'repostCount', repost_count::text,
      'reactionCount', reaction_count::text,
      'amplifyCount', amplify_count::text
    )
  END
$$;

-- Light row for ranking. Pulse scans every Circle post before it cuts a
-- page; counts and quoted posts stay on posts_feed and apply to that page.
CREATE OR REPLACE VIEW posts_feed_rank AS
SELECT
  src.account_id,
  src.post_id,
  src.value,
  src.block_height,
  src.block_timestamp,
  src.receipt_id,
  src.parent_path,
  src.parent_author,
  src.parent_type,
  src.ref_path,
  src.ref_author,
  src.ref_type,
  src.channel,
  src.kind,
  src.audiences,
  src.group_id,
  src.is_group_content,
  ps.name AS author_name,
  ps.avatar AS author_avatar,
  g.group_name AS group_name,
  COALESCE(h.heat, 0)::double precision AS amplify_heat,
  src.root_path,
  src.root_author,
  src.content_path
FROM (
  SELECT
    p.*,
    post_content_path(p.account_id, p.post_id, p.group_id) AS content_path
  FROM posts_current p
) src
LEFT JOIN profile_search ps
  ON ps.account_id = src.account_id
LEFT JOIN groups_current g
  ON g.group_id = src.group_id
 AND src.group_id IS NOT NULL
 AND src.group_id <> ''
LEFT JOIN post_amplify_heat h
  ON h.post_path = src.content_path;

-- feed_pulse, feed_hot, and feed_recent return SETOF posts_feed. Drop them
-- before the column list grows; all three are recreated below.
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text);
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text, bigint, bigint, text);
DROP FUNCTION IF EXISTS feed_pulse(text[], integer, integer, text, bigint, double precision, text);
DROP FUNCTION IF EXISTS feed_hot(integer, integer, text, text, text, text[], boolean);
DROP FUNCTION IF EXISTS feed_hot(integer, integer, text, text, text, text[], boolean, double precision, bigint, text);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text, bigint);
DROP FUNCTION IF EXISTS feed_recent(integer, integer, text, text, text, text[], boolean, text, text, bigint, text);
DROP FUNCTION IF EXISTS thread_page(text, integer, integer, text, bigint, text, text, boolean);

CREATE OR REPLACE VIEW posts_feed AS
SELECT
  src.account_id,
  src.post_id,
  src.value,
  src.block_height,
  src.block_timestamp,
  src.receipt_id,
  src.parent_path,
  src.parent_author,
  src.parent_type,
  src.ref_path,
  src.ref_author,
  src.ref_type,
  src.channel,
  src.kind,
  src.audiences,
  src.group_id,
  src.is_group_content,
  src.author_name,
  src.author_avatar,
  src.group_name,
  src.amplify_heat,
  src.root_path,
  src.root_author,
  src.content_path,
  COALESCE(replies.reply_count, 0)::bigint AS reply_count,
  COALESCE(quote_rows.quote_count, 0)::bigint AS quote_count,
  COALESCE(repost_rows.repost_count, 0)::bigint AS repost_count,
  COALESCE(reactions.reaction_count, 0)::bigint AS reaction_count,
  post_feed_shell(
    q.account_id, q.post_id, q.value, q.block_height, q.block_timestamp,
    q.receipt_id, q.parent_path, q.parent_author, q.parent_type,
    q.ref_path, q.ref_author, q.ref_type, q.channel, q.kind, q.audiences,
    q.group_id, q.is_group_content, q.root_path, q.root_author,
    qps.name, qps.avatar, qg.group_name,
    COALESCE(q_replies.reply_count, 0),
    COALESCE(q_quotes.quote_count, 0),
    COALESCE(q_reposts.repost_count, 0),
    COALESCE(q_reactions.reaction_count, 0),
    COALESCE(q_amplifies.amplify_count, 0)
  ) AS quoted_post,
  post_feed_shell(
    q2.account_id, q2.post_id, q2.value, q2.block_height, q2.block_timestamp,
    q2.receipt_id, q2.parent_path, q2.parent_author, q2.parent_type,
    q2.ref_path, q2.ref_author, q2.ref_type, q2.channel, q2.kind, q2.audiences,
    q2.group_id, q2.is_group_content, q2.root_path, q2.root_author,
    q2ps.name, q2ps.avatar, q2g.group_name,
    NULL, NULL, NULL, NULL,
    COALESCE(q2_amplifies.amplify_count, 0)
  ) AS quoted_ref_post,
  -- Append-only: CREATE OR REPLACE VIEW may add columns at the end, not mid-list.
  COALESCE(amplifies.amplify_count, 0)::bigint AS amplify_count
FROM posts_feed_rank src
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS reply_count
  FROM posts_current r
  WHERE r.parent_path = src.content_path
    AND r.parent_author IS NOT NULL
    AND btrim(r.parent_author) <> ''
) replies ON true
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS quote_count
  FROM posts_current c
  WHERE c.ref_path = src.content_path
    AND c.ref_author IS NOT NULL
    AND btrim(c.ref_author) <> ''
    AND lower(coalesce(nullif(btrim(c.ref_type), ''), 'quote')) = 'quote'
) quote_rows ON true
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS repost_count
  FROM posts_current c
  WHERE c.ref_path = src.content_path
    AND c.ref_author IS NOT NULL
    AND btrim(c.ref_author) <> ''
    AND lower(btrim(c.ref_type)) = 'repost'
) repost_rows ON true
LEFT JOIN LATERAL (
  SELECT COALESCE(SUM(rc.reaction_count), 0)::bigint AS reaction_count
  FROM reaction_counts rc
  WHERE rc.post_owner = src.account_id
    AND rc.post_path = 'post/' || src.post_id
) reactions ON true
LEFT JOIN post_amplify_counts amplifies
  ON amplifies.post_path = src.content_path
LEFT JOIN posts_current q
  ON src.ref_path IS NOT NULL
 AND btrim(src.ref_path) <> ''
 AND q.account_id = split_part(src.ref_path, '/', 1)
 AND q.post_id = regexp_replace(src.ref_path, '^.*/post/', '')
LEFT JOIN profile_search qps
  ON qps.account_id = q.account_id
LEFT JOIN groups_current qg
  ON qg.group_id = q.group_id
 AND q.group_id IS NOT NULL
 AND q.group_id <> ''
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS reply_count
  FROM posts_current r
  WHERE q.account_id IS NOT NULL
    AND r.parent_path = post_content_path(q.account_id, q.post_id, q.group_id)
    AND r.parent_author IS NOT NULL
    AND btrim(r.parent_author) <> ''
) q_replies ON true
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS quote_count
  FROM posts_current c
  WHERE q.account_id IS NOT NULL
    AND c.ref_path = post_content_path(q.account_id, q.post_id, q.group_id)
    AND c.ref_author IS NOT NULL
    AND btrim(c.ref_author) <> ''
    AND lower(coalesce(nullif(btrim(c.ref_type), ''), 'quote')) = 'quote'
) q_quotes ON true
LEFT JOIN LATERAL (
  SELECT COUNT(*)::bigint AS repost_count
  FROM posts_current c
  WHERE q.account_id IS NOT NULL
    AND c.ref_path = post_content_path(q.account_id, q.post_id, q.group_id)
    AND c.ref_author IS NOT NULL
    AND btrim(c.ref_author) <> ''
    AND lower(btrim(c.ref_type)) = 'repost'
) q_reposts ON true
LEFT JOIN LATERAL (
  SELECT COALESCE(SUM(rc.reaction_count), 0)::bigint AS reaction_count
  FROM reaction_counts rc
  WHERE q.account_id IS NOT NULL
    AND rc.post_owner = q.account_id
    AND rc.post_path = 'post/' || q.post_id
) q_reactions ON true
LEFT JOIN post_amplify_counts q_amplifies
  ON q.account_id IS NOT NULL
 AND q_amplifies.post_path = post_content_path(q.account_id, q.post_id, q.group_id)
LEFT JOIN posts_current q2
  ON q.ref_path IS NOT NULL
 AND btrim(q.ref_path) <> ''
 AND q2.account_id = split_part(q.ref_path, '/', 1)
 AND q2.post_id = regexp_replace(q.ref_path, '^.*/post/', '')
LEFT JOIN profile_search q2ps
  ON q2ps.account_id = q2.account_id
LEFT JOIN groups_current q2g
  ON q2g.group_id = q2.group_id
 AND q2.group_id IS NOT NULL
 AND q2.group_id <> ''
LEFT JOIN post_amplify_counts q2_amplifies
  ON q2.account_id IS NOT NULL
 AND q2_amplifies.post_path = post_content_path(q2.account_id, q2.post_id, q2.group_id);

-- posts_feed now calls the amplify overload; drop the pre-amplify signature.
DROP FUNCTION IF EXISTS post_feed_shell(
  text, text, text, bigint, bigint, text, text, text, text, text, text, text,
  text, text, text, text, boolean, text, text, text, text, text, bigint,
  bigint, bigint, bigint
);

-- Hot home feed. Rank on the light row (same amplify_heat and block_height
-- as posts_feed, same rows, no count or quote work), cut the page, then
-- join posts_feed so the laterals run for that page only. `OFFSET 0` keeps
-- the join from being flattened back into a whole-view count.
-- Optional filters match the hot postsFeed where-clause:
--   author / kind equality, section posts|replies|reposts, account list,
--   and Circle native_only (root, or parent author in the list).
-- Keyset: pass the previous page's last (amplify_heat, block_height, content_path).
-- When `before_block_height` is set, `row_offset` is ignored.
CREATE OR REPLACE FUNCTION feed_hot(
  row_limit integer,
  row_offset integer,
  author text DEFAULT NULL,
  kind text DEFAULT NULL,
  section text DEFAULT NULL,
  accounts text[] DEFAULT NULL,
  native_only boolean DEFAULT false,
  before_amplify_heat double precision DEFAULT NULL,
  before_block_height bigint DEFAULT NULL,
  before_post_key text DEFAULT NULL
)
RETURNS SETOF posts_feed
LANGUAGE sql
STABLE
AS $$
  WITH page AS MATERIALIZED (
    SELECT
      p.account_id,
      p.post_id
    FROM posts_feed_rank p
    WHERE (
        feed_hot.author IS NULL
        OR btrim(feed_hot.author) = ''
        OR p.account_id = feed_hot.author
      )
      AND (
        feed_hot.kind IS NULL
        OR btrim(feed_hot.kind) = ''
        OR p.kind = feed_hot.kind
      )
      AND (
        feed_hot.section IS NULL
        OR btrim(feed_hot.section) = ''
        OR (
          feed_hot.section = 'posts'
          AND p.parent_path = ''
          AND p.ref_type <> 'repost'
        )
        OR (
          feed_hot.section = 'replies'
          AND p.parent_path <> ''
        )
        OR (
          feed_hot.section = 'reposts'
          AND p.ref_type = 'repost'
        )
      )
      AND (
        feed_hot.accounts IS NULL
        OR p.account_id = ANY (feed_hot.accounts)
      )
      AND (
        NOT COALESCE(feed_hot.native_only, false)
        OR p.parent_path = ''
        OR p.parent_author = ANY (COALESCE(feed_hot.accounts, ARRAY[]::text[]))
      )
      AND (
        feed_hot.before_block_height IS NULL
        OR (
          -- Incomplete keysets must not treat missing heat as +Infinity
          -- (that replays page 1). Callers pass all three legs together.
          feed_hot.before_amplify_heat IS NOT NULL
          AND feed_hot.before_post_key IS NOT NULL
          AND btrim(feed_hot.before_post_key) <> ''
          AND ROW(
            p.amplify_heat,
            p.block_height,
            p.content_path
          ) < ROW(
            feed_hot.before_amplify_heat,
            feed_hot.before_block_height,
            feed_hot.before_post_key
          )
        )
      )
    ORDER BY p.amplify_heat DESC, p.block_height DESC, p.content_path DESC
    LIMIT GREATEST(COALESCE(feed_hot.row_limit, 0), 0)
    OFFSET CASE
      WHEN feed_hot.before_block_height IS NOT NULL THEN 0
      ELSE GREATEST(COALESCE(feed_hot.row_offset, 0), 0)
    END
  )
  SELECT f.*
  FROM page pg
  JOIN LATERAL (
    SELECT *
    FROM posts_feed f
    WHERE f.account_id = pg.account_id
      AND f.post_id = pg.post_id
    OFFSET 0
  ) f ON true
  ORDER BY f.amplify_heat DESC, f.block_height DESC, f.content_path DESC;
$$;

-- Chronological page for profile, Circle, and filtered account lists.
-- Same cut as feed_hot, ordered by block_height then content_path. An author
-- filter on the posts_feed view itself sorts after the count laterals.
-- Keyset: previous page's last (block_height, content_path). When
-- `before_block_height` is set, `row_offset` is ignored so live inserts do
-- not skip rows. Incomplete keysets (height without a trimmed path) do not
-- match — same guard as feed_hot.
CREATE OR REPLACE FUNCTION feed_recent(
  row_limit integer,
  row_offset integer,
  author text DEFAULT NULL,
  kind text DEFAULT NULL,
  section text DEFAULT NULL,
  accounts text[] DEFAULT NULL,
  native_only boolean DEFAULT false,
  channel text DEFAULT NULL,
  audience_like text DEFAULT NULL,
  before_block_height bigint DEFAULT NULL,
  before_post_key text DEFAULT NULL
)
RETURNS SETOF posts_feed
LANGUAGE sql
STABLE
AS $$
  WITH page AS MATERIALIZED (
    SELECT
      p.account_id,
      p.post_id
    FROM posts_feed_rank p
    WHERE (
        feed_recent.author IS NULL
        OR btrim(feed_recent.author) = ''
        OR p.account_id = feed_recent.author
      )
      AND (
        feed_recent.kind IS NULL
        OR btrim(feed_recent.kind) = ''
        OR p.kind = feed_recent.kind
      )
      AND (
        feed_recent.section IS NULL
        OR btrim(feed_recent.section) = ''
        OR (
          feed_recent.section = 'posts'
          AND p.parent_path = ''
          AND p.ref_type <> 'repost'
        )
        OR (
          feed_recent.section = 'replies'
          AND p.parent_path <> ''
        )
        OR (
          feed_recent.section = 'reposts'
          AND p.ref_type = 'repost'
        )
      )
      AND (
        feed_recent.accounts IS NULL
        OR p.account_id = ANY (feed_recent.accounts)
      )
      AND (
        NOT COALESCE(feed_recent.native_only, false)
        OR p.parent_path = ''
        OR p.parent_author = ANY (COALESCE(feed_recent.accounts, ARRAY[]::text[]))
      )
      AND (
        feed_recent.channel IS NULL
        OR btrim(feed_recent.channel) = ''
        OR p.channel = feed_recent.channel
      )
      AND (
        feed_recent.audience_like IS NULL
        OR btrim(feed_recent.audience_like) = ''
        OR p.audiences LIKE feed_recent.audience_like
      )
      AND (
        feed_recent.before_block_height IS NULL
        OR (
          feed_recent.before_post_key IS NOT NULL
          AND btrim(feed_recent.before_post_key) <> ''
          AND ROW(
            p.block_height,
            p.content_path
          ) < ROW(
            feed_recent.before_block_height,
            feed_recent.before_post_key
          )
        )
      )
    ORDER BY p.block_height DESC, p.content_path DESC
    LIMIT GREATEST(COALESCE(feed_recent.row_limit, 0), 0)
    OFFSET CASE
      WHEN feed_recent.before_block_height IS NOT NULL THEN 0
      ELSE GREATEST(COALESCE(feed_recent.row_offset, 0), 0)
    END
  )
  SELECT f.*
  FROM page pg
  JOIN LATERAL (
    SELECT *
    FROM posts_feed f
    WHERE f.account_id = pg.account_id
      AND f.post_id = pg.post_id
    OFFSET 0
  ) f ON true
  ORDER BY f.block_height DESC, f.content_path DESC;
$$;

-- Pulse — one page of Home cards: Circle roots (plus newest self-reply)
-- and stranger roots a circle member replied into. Rank uses posts_feed_rank
-- (author, time, boost). The page is materialized, then counts and quoted
-- posts come from posts_feed for that page only. A zero offset keeps each
-- join from being flattened back into a whole-view count.
-- `card_limit` / `card_offset` page events, not raw rows.
-- Keyset: pass the previous page's last (event_height, event_heat, event_key).
-- When `before_event_height` is set, `card_offset` is ignored.
CREATE OR REPLACE FUNCTION feed_pulse(
  accounts text[],
  card_limit integer,
  card_offset integer,
  sort text DEFAULT 'recent',
  before_event_height bigint DEFAULT NULL,
  before_event_heat double precision DEFAULT NULL,
  before_event_key text DEFAULT NULL
)
RETURNS SETOF posts_feed
LANGUAGE sql
STABLE
AS $$
  WITH circle AS (
    SELECT DISTINCT btrim(a) AS account_id
    FROM unnest(COALESCE(accounts, ARRAY[]::text[])) AS a
    WHERE a IS NOT NULL AND btrim(a) <> ''
  ),
  native_roots AS (
    SELECT p.*
    FROM posts_feed_rank p
    JOIN circle c ON c.account_id = p.account_id
    WHERE p.parent_path IS NULL
      OR btrim(p.parent_path) = ''
  ),
  native_circle_replies AS (
    SELECT
      r.*,
      parsed.account_id AS card_account_id,
      parsed.post_id AS card_post_id
    FROM (
      SELECT
        p.*,
        COALESCE(
          NULLIF(btrim(p.root_path), ''),
          NULLIF(btrim(p.parent_path), '')
        ) AS card_path,
        COALESCE(p.amplify_heat, 0) AS reply_heat,
        COALESCE(p.block_height, 0) AS reply_height
      FROM posts_feed_rank p
      JOIN circle c ON c.account_id = p.account_id
      WHERE p.parent_path IS NOT NULL
        AND btrim(p.parent_path) <> ''
        AND EXISTS (
          SELECT 1 FROM circle parent WHERE parent.account_id = p.parent_author
        )
    ) r
    JOIN LATERAL parse_post_content_path(r.card_path) parsed
      ON parsed.account_id IS NOT NULL
     AND parsed.post_id IS NOT NULL
  ),
  best_self AS (
    SELECT DISTINCT ON (card_account_id, card_post_id)
      card_account_id,
      card_post_id,
      account_id,
      post_id,
      reply_heat,
      reply_height
    FROM native_circle_replies
    ORDER BY
      card_account_id,
      card_post_id,
      CASE WHEN sort = 'hot' THEN reply_heat ELSE 0 END DESC,
      reply_height DESC
  ),
  native AS (
    SELECT
      p.*,
      posts_current_own_path(p.account_id, p.post_id, p.group_id) AS event_key,
      -- Hot: a cold reply must not hide a boost on the post.
      GREATEST(COALESCE(p.amplify_heat, 0), COALESCE(s.reply_heat, 0)) AS event_heat,
      GREATEST(COALESCE(p.block_height, 0), COALESCE(s.reply_height, 0)) AS event_height,
      0 AS event_kind,
      s.account_id AS peek_account_id,
      s.post_id AS peek_post_id
    FROM native_roots p
    LEFT JOIN best_self s
      ON s.card_account_id = p.account_id
     AND s.card_post_id = p.post_id
    UNION ALL
    SELECT
      p.*,
      r.card_path AS event_key,
      r.reply_heat AS event_heat,
      r.reply_height AS event_height,
      0 AS event_kind,
      NULL::text AS peek_account_id,
      NULL::text AS peek_post_id
    FROM native_circle_replies r
    JOIN posts_feed_rank p
      ON p.account_id = r.account_id
     AND p.post_id = r.post_id
    WHERE NOT EXISTS (
      SELECT 1
      FROM native_roots roots
      WHERE roots.account_id = r.card_account_id
        AND roots.post_id = r.card_post_id
    )
  ),
  bridge_replies AS (
    SELECT
      r.*,
      parsed.account_id AS card_account_id,
      parsed.post_id AS card_post_id
    FROM (
      SELECT
        p.*,
        COALESCE(
          NULLIF(btrim(p.root_path), ''),
          NULLIF(btrim(p.parent_path), '')
        ) AS card_path,
        COALESCE(p.amplify_heat, 0) AS reply_heat,
        COALESCE(p.block_height, 0) AS reply_height
      FROM posts_feed_rank p
      JOIN circle c ON c.account_id = p.account_id
      WHERE p.parent_path IS NOT NULL
        AND btrim(p.parent_path) <> ''
        AND p.parent_author IS NOT NULL
        AND btrim(p.parent_author) <> ''
        AND NOT EXISTS (
          SELECT 1 FROM circle parent WHERE parent.account_id = p.parent_author
        )
    ) r
    JOIN LATERAL parse_post_content_path(r.card_path) parsed
      ON parsed.account_id IS NOT NULL
     AND parsed.post_id IS NOT NULL
  ),
  best_bridge AS (
    SELECT DISTINCT ON (card_account_id, card_post_id)
      card_account_id,
      card_post_id,
      account_id,
      post_id,
      reply_heat,
      reply_height
    FROM bridge_replies
    ORDER BY
      card_account_id,
      card_post_id,
      CASE WHEN sort = 'hot' THEN reply_heat ELSE 0 END DESC,
      reply_height DESC
  ),
  bridge_events AS (
    SELECT
      root.*,
      posts_current_own_path(root.account_id, root.post_id, root.group_id)
        AS event_key,
      b.reply_heat AS event_heat,
      b.reply_height AS event_height,
      1 AS event_kind,
      b.account_id AS peek_account_id,
      b.post_id AS peek_post_id
    FROM best_bridge b
    JOIN posts_feed_rank root
      ON root.account_id = b.card_account_id
     AND root.post_id = b.card_post_id
    WHERE NOT EXISTS (
      SELECT 1 FROM native n
      WHERE n.account_id = root.account_id
        AND n.post_id = root.post_id
    )
  ),
  events AS (
    SELECT
      event_key,
      event_heat,
      event_height,
      event_kind,
      account_id,
      post_id,
      group_id,
      peek_account_id,
      peek_post_id
    FROM native
    UNION ALL
    SELECT
      event_key,
      event_heat,
      event_height,
      event_kind,
      account_id,
      post_id,
      group_id,
      peek_account_id,
      peek_post_id
    FROM bridge_events
  ),
  ranked AS (
    SELECT
      e.*,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE WHEN sort = 'hot' THEN e.event_heat ELSE 0 END DESC,
          e.event_height DESC,
          e.event_key DESC
      ) AS rn
    FROM events e
    WHERE before_event_height IS NULL
      OR (
        CASE
          WHEN sort = 'hot' THEN
            before_event_heat IS NOT NULL
            AND before_event_key IS NOT NULL
            AND btrim(before_event_key) <> ''
            AND ROW(
              e.event_heat,
              e.event_height,
              e.event_key
            ) < ROW(
              before_event_heat,
              before_event_height,
              before_event_key
            )
          ELSE
            before_event_key IS NOT NULL
            AND btrim(before_event_key) <> ''
            AND ROW(e.event_height, e.event_key) < ROW(
              before_event_height,
              before_event_key
            )
        END
      )
  ),
  page AS MATERIALIZED (
    SELECT *
    FROM ranked
    WHERE rn > CASE
        WHEN before_event_height IS NOT NULL THEN 0
        ELSE GREATEST(COALESCE(card_offset, 0), 0)
      END
      AND rn <= CASE
        WHEN before_event_height IS NOT NULL THEN 0
        ELSE GREATEST(COALESCE(card_offset, 0), 0)
      END
        + GREATEST(COALESCE(card_limit, 0), 0)
  ),
  out_rows AS (
    SELECT
      pg.rn,
      1 AS role,
      p.*
    FROM page pg
    JOIN LATERAL (
      SELECT *
      FROM posts_feed f
      WHERE f.account_id = pg.account_id
        AND f.post_id = pg.post_id
      OFFSET 0
    ) p ON true
    WHERE pg.event_kind = 0
    UNION ALL
    SELECT
      pg.rn,
      1 AS role,
      p.*
    FROM page pg
    JOIN LATERAL (
      SELECT *
      FROM posts_feed f
      WHERE f.account_id = pg.account_id
        AND f.post_id = pg.post_id
      OFFSET 0
    ) p ON true
    WHERE pg.event_kind = 1
    UNION ALL
    SELECT
      pg.rn,
      2 AS role,
      p.*
    FROM page pg
    JOIN LATERAL (
      SELECT *
      FROM posts_feed f
      WHERE f.account_id = pg.peek_account_id
        AND f.post_id = pg.peek_post_id
      OFFSET 0
    ) p ON true
    WHERE pg.peek_account_id IS NOT NULL
  )
  SELECT
    account_id,
    post_id,
    value,
    block_height,
    block_timestamp,
    receipt_id,
    parent_path,
    parent_author,
    parent_type,
    ref_path,
    ref_author,
    ref_type,
    channel,
    kind,
    audiences,
    group_id,
    is_group_content,
    author_name,
    author_avatar,
    group_name,
    amplify_heat,
    root_path,
    root_author,
    content_path,
    reply_count,
    quote_count,
    repost_count,
    reaction_count,
    quoted_post,
    quoted_ref_post,
    amplify_count
  FROM out_rows
  ORDER BY rn, role;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- 7. thread_replies — posts that are replies
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW thread_replies AS
SELECT
  account_id     AS reply_author,
  post_id        AS reply_id,
  parent_author,
  parent_path,
  parent_type,
  value,
  block_height,
  block_timestamp,
  group_id,
  root_path,
  root_author
FROM posts_current
WHERE parent_author IS NOT NULL
  AND parent_author != '';

-- One visible reply under each direct reply on the open thread.
-- The thread page shows the root author's reply when one exists, then the
-- branch author's own continuation, then the oldest reply from anyone.
-- `paths` is the direct-reply page (at most 12), so this stays one index lookup.
CREATE OR REPLACE FUNCTION thread_visible_replies(paths text[])
RETURNS SETOF thread_replies
LANGUAGE sql
STABLE
AS $$
  SELECT DISTINCT ON (p.parent_path)
    p.account_id AS reply_author,
    p.post_id AS reply_id,
    p.parent_author,
    p.parent_path,
    p.parent_type,
    p.value,
    p.block_height,
    p.block_timestamp,
    p.group_id,
    p.root_path,
    p.root_author
  FROM posts_current p
  WHERE p.parent_path IN (
    SELECT btrim(path)
    FROM unnest(COALESCE(paths, ARRAY[]::text[])) AS path
    WHERE path IS NOT NULL AND btrim(path) <> ''
    LIMIT 12
  )
    AND p.parent_author IS NOT NULL
    AND btrim(p.parent_author) <> ''
  ORDER BY
    p.parent_path,
    CASE
      WHEN p.root_author IS NOT NULL
        AND btrim(p.root_author) <> ''
        AND p.account_id = p.root_author THEN 0
      WHEN p.account_id = p.parent_author THEN 1
      ELSE 2
    END,
    p.block_height ASC NULLS LAST,
    p.post_id ASC;
$$;

-- One read for a thread page: the sorted direct replies, the posts above the
-- opened one, the opened post, and the nested lines under each reply.
-- sort: conversation (opened author's replies first, then oldest),
--       top (most liked), newest.
-- Keyset for conversation and newest is the previous page's last
-- (block_height, content_path). top pages by row_offset.
-- Output stays within 100 rows. Direct replies, the opened post, and
-- ancestors stay; nested lines take whatever seats remain. Fold counts
-- are each row's reply_count.
CREATE OR REPLACE FUNCTION thread_page(
  anchor_path text,
  row_limit integer,
  row_offset integer DEFAULT 0,
  sort text DEFAULT 'conversation',
  after_block_height bigint DEFAULT NULL,
  after_post_key text DEFAULT NULL,
  viewer text DEFAULT NULL,
  with_ancestors boolean DEFAULT true
)
RETURNS SETOF posts_feed
LANGUAGE sql
STABLE
AS $$
  WITH RECURSIVE args AS (
    SELECT
      btrim(COALESCE(thread_page.anchor_path, '')) AS anchor,
      split_part(btrim(COALESCE(thread_page.anchor_path, '')), '/', 1) AS owner,
      LEAST(GREATEST(COALESCE(thread_page.row_limit, 0), 0), 40) AS lim,
      GREATEST(COALESCE(thread_page.row_offset, 0), 0) AS off,
      CASE
        WHEN thread_page.sort IN ('top', 'newest') THEN thread_page.sort
        ELSE 'conversation'
      END AS mode,
      NULLIF(btrim(COALESCE(thread_page.viewer, '')), '') AS me,
      CASE
        WHEN thread_page.after_block_height IS NOT NULL
          AND btrim(COALESCE(thread_page.after_post_key, '')) <> ''
        THEN thread_page.after_block_height
      END AS after_height,
      btrim(COALESCE(thread_page.after_post_key, '')) COLLATE "C" AS after_key
  ),
  anchor AS MATERIALIZED (
    SELECT
      p.account_id,
      p.post_id,
      COALESCE(p.parent_path, '') AS parent_path
    FROM posts_current p, args a
    WHERE p.account_id = a.owner
      AND p.post_id = regexp_replace(a.anchor, '^.*/post/', '')
      AND post_content_path(p.account_id, p.post_id, p.group_id) = a.anchor
  ),
  ancestors AS (
    SELECT
      p.account_id,
      p.post_id,
      COALESCE(p.parent_path, '') AS parent_path,
      1 AS hop
    FROM anchor an
    JOIN posts_current p
      ON p.account_id = split_part(an.parent_path, '/', 1)
     AND p.post_id = regexp_replace(an.parent_path, '^.*/post/', '')
    WHERE COALESCE(thread_page.with_ancestors, true)
      AND an.parent_path <> ''
    UNION ALL
    SELECT
      p.account_id,
      p.post_id,
      COALESCE(p.parent_path, ''),
      up.hop + 1
    FROM ancestors up
    JOIN posts_current p
      ON p.account_id = split_part(up.parent_path, '/', 1)
     AND p.post_id = regexp_replace(up.parent_path, '^.*/post/', '')
    WHERE up.parent_path <> ''
      AND up.hop < 12
  ),
  direct AS (
    SELECT
      p.account_id,
      p.post_id,
      COALESCE(p.block_height, 0) AS height,
      -- Byte order, matching the SDK's compareThreadPageRows.
      post_content_path(p.account_id, p.post_id, p.group_id) COLLATE "C" AS path,
      CASE WHEN p.account_id = a.owner THEN 0 ELSE 1 END AS bucket,
      CASE
        WHEN a.mode = 'top' THEN COALESCE((
          SELECT SUM(rc.reaction_count)::bigint
          FROM reaction_counts rc
          WHERE rc.post_owner = p.account_id
            AND rc.post_path = 'post/' || p.post_id
        ), 0)
        ELSE 0
      END AS likes
    FROM posts_current p, args a
    WHERE p.parent_path = a.anchor
      AND p.parent_path <> ''
      AND p.parent_author IS NOT NULL
      AND btrim(p.parent_author) <> ''
  ),
  page AS MATERIALIZED (
    SELECT
      d.account_id,
      d.post_id,
      d.path,
      row_number() OVER (
        ORDER BY
          CASE WHEN a.mode = 'conversation' THEN d.bucket ELSE 0 END,
          CASE WHEN a.mode = 'conversation' THEN d.height ELSE 0 END,
          CASE WHEN a.mode = 'conversation' THEN d.path ELSE '' END,
          CASE WHEN a.mode = 'top' THEN d.likes ELSE 0 END DESC,
          CASE WHEN a.mode <> 'conversation' THEN d.height ELSE 0 END DESC,
          CASE WHEN a.mode <> 'conversation' THEN d.path ELSE '' END DESC
      ) AS ord
    FROM direct d, args a
    WHERE a.after_height IS NULL
      OR a.mode = 'top'
      OR (
        a.mode = 'conversation'
        AND ROW(d.bucket, d.height, d.path) > ROW(
          CASE WHEN split_part(a.after_key, '/', 1) = a.owner THEN 0 ELSE 1 END,
          a.after_height,
          a.after_key
        )
      )
      OR (
        a.mode = 'newest'
        AND ROW(d.height, d.path) < ROW(a.after_height, a.after_key)
      )
    ORDER BY ord
    LIMIT (SELECT lim FROM args)
    OFFSET (
      SELECT CASE WHEN after_height IS NOT NULL AND mode <> 'top' THEN 0 ELSE off END
      FROM args
    )
  ),
  -- One line per branch: the owner's own run, then two replies from anyone.
  lines AS (
    SELECT
      pg.account_id,
      pg.post_id,
      pg.path COLLATE "default" AS path,
      pg.account_id AS branch,
      1 AS depth,
      0 AS steps,
      pg.account_id = a.owner AS owner_run,
      true AS on_line
    FROM page pg, args a
    WHERE a.mode = 'conversation'
    UNION ALL
    SELECT
      c.account_id,
      c.post_id,
      post_content_path(c.account_id, c.post_id, c.group_id),
      l.branch,
      l.depth + 1,
      CASE
        WHEN l.owner_run AND c.account_id = a.owner THEN l.steps
        ELSE l.steps + 1
      END,
      l.owner_run AND c.account_id = a.owner,
      l.on_line AND c.rank = 1
    FROM lines l
    CROSS JOIN args a
    JOIN LATERAL (
      SELECT
        k.account_id,
        k.post_id,
        k.group_id,
        row_number() OVER (
          ORDER BY
            CASE
              WHEN l.owner_run AND k.account_id = a.owner THEN 0
              WHEN k.account_id = a.me AND a.me <> a.owner THEN 1
              WHEN k.account_id = a.owner THEN 2
              WHEN k.account_id = l.branch THEN 3
              ELSE 4
            END,
            k.block_height ASC NULLS LAST,
            k.post_id ASC
        ) AS rank
      FROM posts_current k
      WHERE k.parent_path = l.path
        AND k.parent_path <> ''
        AND k.parent_author IS NOT NULL
        AND btrim(k.parent_author) <> ''
        AND (
          (l.on_line AND (l.steps < 2 OR (l.owner_run AND k.account_id = a.owner)))
          OR (k.account_id = a.me AND a.me <> a.owner)
        )
    ) c ON c.rank = 1
    WHERE l.depth < 8
  ),
  picked AS MATERIALIZED (
    SELECT account_id, post_id, 0 AS part, ord::bigint AS seq FROM page
    UNION ALL
    SELECT account_id, post_id, 1, 0 FROM anchor
    WHERE COALESCE(thread_page.with_ancestors, true)
    UNION ALL
    SELECT account_id, post_id, 2, hop FROM ancestors
    UNION ALL
    SELECT account_id, post_id, 3, depth FROM lines WHERE depth > 1
  ),
  kept AS MATERIALIZED (
    SELECT DISTINCT ON (account_id, post_id) account_id, post_id, part, seq
    FROM picked
    ORDER BY account_id, post_id, part, seq
  ),
  bounded AS MATERIALIZED (
    SELECT account_id, post_id, part, seq
    FROM kept
    WHERE part < 3
    UNION ALL
    SELECT account_id, post_id, part, seq
    FROM (
      SELECT account_id, post_id, part, seq
      FROM kept
      WHERE part = 3
      ORDER BY seq
      LIMIT GREATEST(
        0,
        100 - (SELECT COUNT(*)::int FROM kept WHERE part < 3)
      )
    ) nested
  )
  SELECT f.*
  FROM bounded b
  JOIN LATERAL (
    SELECT *
    FROM posts_feed f
    WHERE f.account_id = b.account_id
      AND f.post_id = b.post_id
    OFFSET 0
  ) f ON true
  ORDER BY b.part, b.seq;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- 8. quotes — posts that quote another post (commentary share)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW quotes AS
SELECT
  account_id     AS quote_author,
  post_id        AS quote_id,
  ref_author,
  ref_path,
  ref_type,
  value,
  block_height,
  block_timestamp,
  group_id
FROM posts_current
WHERE ref_author IS NOT NULL
  AND ref_author != ''
  AND lower(coalesce(nullif(trim(ref_type), ''), 'quote')) = 'quote';

-- ────────────────────────────────────────────────────────────────────────────
-- 8r. reposts — posts that repost another post (share without commentary)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW reposts AS
SELECT
  account_id     AS repost_author,
  post_id        AS repost_id,
  ref_author,
  ref_path,
  ref_type,
  value,
  block_height,
  block_timestamp,
  group_id
FROM posts_current
WHERE ref_author IS NOT NULL
  AND ref_author != ''
  AND lower(trim(ref_type)) = 'repost';

-- ────────────────────────────────────────────────────────────────────────────
-- 8a. thread_reply_counts — aggregate reply counts per parent post
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW thread_reply_counts AS
SELECT
  parent_author,
  parent_path,
  COUNT(*)          AS reply_count,
  MAX(block_height) AS last_reply_block
FROM thread_replies
GROUP BY parent_author, parent_path;

-- ────────────────────────────────────────────────────────────────────────────
-- 8b. quote_counts — aggregate quote counts per referenced post
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW quote_counts AS
SELECT
  ref_author,
  ref_path,
  COUNT(*)          AS quote_count,
  MAX(block_height) AS last_quote_block
FROM quotes
GROUP BY ref_author, ref_path;

-- ────────────────────────────────────────────────────────────────────────────
-- 8c. repost_counts — aggregate repost counts per referenced post
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW repost_counts AS
SELECT
  ref_author,
  ref_path,
  COUNT(*)          AS repost_count,
  MAX(block_height) AS last_repost_block
FROM reposts
GROUP BY ref_author, ref_path;

-- ────────────────────────────────────────────────────────────────────────────
-- 9. edges_current - latest unified social graph relationships
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW edges_current AS
WITH graph_updates AS (
  SELECT
    path                                                               AS edge_id,
    account_id                                                         AS source_account,
    CASE
      WHEN data_type = 'claims' THEN NULLIF(split_part(path, '/', 3), '')
      ELSE COALESCE(NULLIF(target_account, ''), NULLIF(split_part(path, '/', 3), ''))
    END                                                                AS target_account,
    CASE
      WHEN data_type = 'reaction' THEN 'content'
      ELSE 'account'
    END                                                                AS target_type,
    CASE
      WHEN data_type = 'reaction'
        THEN regexp_replace(path, '^[^/]+/reaction/[^/]+/[^/]+/', '')
      ELSE ''
    END                                                                AS target_path,
    data_type                                                          AS edge_type,
    COALESCE(
      CASE
        WHEN data_type = 'reaction' THEN NULLIF(reaction_kind, '')
        WHEN data_type = 'endorsement' THEN NULLIF(split_part(path, '/', 4), '')
        WHEN data_type = 'claims' THEN NULLIF(split_part(path, '/', 4), '')
        ELSE NULL
      END,
      ''
    )                                                                  AS edge_kind,
    value,
    block_height,
    block_timestamp,
    operation,
    group_id,
    receipt_id,
    id
  FROM data_updates
  WHERE data_type IN ('standing', 'reaction', 'endorsement', 'claims')
    AND account_id IS NOT NULL
    AND account_id != ''
    AND path IS NOT NULL
    AND path != ''
), latest AS (
  SELECT DISTINCT ON (edge_id)
    edge_id,
    source_account,
    target_account,
    target_type,
    target_path,
    edge_type,
    edge_kind,
    value,
    block_height,
    block_timestamp,
    operation,
    group_id,
    receipt_id,
    id
  FROM graph_updates
  WHERE target_account IS NOT NULL
    AND target_account != ''
  ORDER BY edge_id, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
)
SELECT
  edge_id,
  source_account,
  target_account,
  target_type,
  target_path,
  edge_type,
  edge_kind,
  source_account                                                     AS source,
  target_account                                                     AS target,
  value,
  block_height,
  block_timestamp,
  operation,
  group_id
FROM latest
WHERE operation = 'set';

-- ────────────────────────────────────────────────────────────────────────────
-- 10. edge_counts — inbound graph counts per account/type/kind
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW edge_counts AS
SELECT
  target_account               AS account_id,
  target_type,
  edge_type,
  edge_kind,
  COUNT(*)                     AS inbound_count,
  MAX(block_height)            AS last_block
FROM edges_current
GROUP BY target_account, target_type, edge_type, edge_kind;

-- ────────────────────────────────────────────────────────────────────────────
-- 11. claims_current — latest attestation per (issuer, subject, type, claimId)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW claims_current AS
SELECT DISTINCT ON (account_id, path)
  account_id                                                    AS issuer,
  (regexp_match(path, '/claims/([^/]+)/([^/]+)/(.+)$'))[1]      AS subject,
  (regexp_match(path, '/claims/([^/]+)/([^/]+)/(.+)$'))[2]      AS claim_type,
  (regexp_match(path, '/claims/([^/]+)/([^/]+)/(.+)$'))[3]      AS claim_id,
  path,
  value,
  block_height,
  block_timestamp,
  operation
FROM data_updates
WHERE data_type = 'claims'
ORDER BY account_id, path, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 12. post_hashtags — hashtag-to-post junction
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW post_hashtags AS
SELECT
  p.account_id,
  p.post_id,
  lower(trim(ht.tag)) AS hashtag,
  p.block_height,
  p.block_timestamp,
  p.group_id,
  COALESCE(h.heat, 0)::double precision AS heat,
  -- Append-only: CREATE OR REPLACE cannot rename/reorder existing view columns.
  post_content_path(p.account_id, p.post_id, p.group_id) AS content_path
FROM posts_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  (
    CASE
      WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
      ELSE NULL
    END
  ) -> 'hashtags'
) AS ht(tag)
LEFT JOIN post_amplify_heat h
  ON h.post_path = post_content_path(p.account_id, p.post_id, p.group_id)
WHERE p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^[\[\{]'
  AND jsonb_typeof(
    (
      CASE
        WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
        ELSE NULL
      END
    ) -> 'hashtags'
  ) = 'array'
  AND length(trim(ht.tag)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13. hashtag_counts — aggregate post count per hashtag
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW hashtag_counts AS
SELECT
  hashtag,
  count(*)          AS post_count,
  max(block_height) AS last_block
FROM post_hashtags
GROUP BY hashtag;

-- ────────────────────────────────────────────────────────────────────────────
-- 13b. post_tickers — ticker/cashtag-to-post junction
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW post_tickers AS
SELECT
  p.account_id,
  p.post_id,
  lower(trim(tk.sym)) AS ticker,
  p.block_height,
  p.block_timestamp,
  p.group_id,
  COALESCE(h.heat, 0)::double precision AS heat,
  -- Append-only: CREATE OR REPLACE cannot rename/reorder existing view columns.
  post_content_path(p.account_id, p.post_id, p.group_id) AS content_path
FROM posts_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  (
    CASE
      WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
      ELSE NULL
    END
  ) -> 'tickers'
) AS tk(sym)
LEFT JOIN post_amplify_heat h
  ON h.post_path = post_content_path(p.account_id, p.post_id, p.group_id)
WHERE p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^[\[\{]'
  AND jsonb_typeof(
    (
      CASE
        WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
        ELSE NULL
      END
    ) -> 'tickers'
  ) = 'array'
  AND length(trim(tk.sym)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13c. ticker_counts — aggregate post count per ticker
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW ticker_counts AS
SELECT
  ticker,
  count(*)          AS post_count,
  max(block_height) AS last_block
FROM post_tickers
GROUP BY ticker;

-- ────────────────────────────────────────────────────────────────────────────
-- 13c2. post_places — place-to-post junction (intentional place tags)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW post_places AS
SELECT
  p.account_id,
  p.post_id,
  lower(trim(pl.place)) AS place,
  p.block_height,
  p.block_timestamp,
  p.group_id,
  COALESCE(h.heat, 0)::double precision AS heat,
  -- Append-only: CREATE OR REPLACE cannot rename/reorder existing view columns.
  post_content_path(p.account_id, p.post_id, p.group_id) AS content_path
FROM posts_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  (
    CASE
      WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
      ELSE NULL
    END
  ) -> 'places'
) AS pl(place)
LEFT JOIN post_amplify_heat h
  ON h.post_path = post_content_path(p.account_id, p.post_id, p.group_id)
WHERE p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^[\[\{]'
  AND jsonb_typeof(
    (
      CASE
        WHEN p.value ~ '^[\[\{]' THEN p.value::jsonb
        ELSE NULL
      END
    ) -> 'places'
  ) = 'array'
  AND length(trim(pl.place)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13c3. place_counts — aggregate post count per place (Discover trending)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW place_counts AS
SELECT
  place,
  count(*)          AS post_count,
  max(block_height) AS last_block
FROM post_places
GROUP BY place;

-- ────────────────────────────────────────────────────────────────────────────
-- 13d. profile_hashtags — hashtag-to-profile junction (bio-derived arrays)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_hashtags AS
SELECT
  p.account_id,
  lower(trim(ht.tag)) AS hashtag,
  p.block_height,
  p.block_timestamp
FROM profiles_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
    ELSE NULL
  END
) AS ht(tag)
WHERE p.field = 'hashtags'
  AND p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^\[.*\]$'
  AND jsonb_typeof(
    CASE
      WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
      ELSE NULL
    END
  ) = 'array'
  AND length(trim(ht.tag)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13d2. profile_tags — curated About crafts (`profile/tags`)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_tags AS
SELECT
  p.account_id,
  lower(trim(tg.tag)) AS tag,
  p.block_height,
  p.block_timestamp
FROM profiles_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
    ELSE NULL
  END
) AS tg(tag)
WHERE p.field = 'tags'
  AND p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^\[.*\]$'
  AND jsonb_typeof(
    CASE
      WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
      ELSE NULL
    END
  ) = 'array'
  AND length(trim(tg.tag)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13d3. profile_tag_counts — people per About craft
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_tag_counts AS
SELECT
  tag,
  count(*)::int AS profile_count,
  max(block_height) AS last_block
FROM profile_tags
GROUP BY tag;

-- ────────────────────────────────────────────────────────────────────────────
-- 13e. profile_tickers — ticker-to-profile junction (bio-derived arrays)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_tickers AS
SELECT
  p.account_id,
  lower(trim(tk.sym)) AS ticker,
  p.block_height,
  p.block_timestamp
FROM profiles_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
    ELSE NULL
  END
) AS tk(sym)
WHERE p.field = 'tickers'
  AND p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^\[.*\]$'
  AND jsonb_typeof(
    CASE
      WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
      ELSE NULL
    END
  ) = 'array'
  AND length(trim(tk.sym)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 13f. profile_mentions — mention-to-profile junction (bio-derived arrays)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_mentions AS
SELECT
  p.account_id,
  lower(trim(m.account)) AS mentioned_account_id,
  p.block_height,
  p.block_timestamp
FROM profiles_current p
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
    ELSE NULL
  END
) AS m(account)
WHERE p.field = 'mentions'
  AND p.value IS NOT NULL
  AND p.value != ''
  AND p.value ~ '^\[.*\]$'
  AND jsonb_typeof(
    CASE
      WHEN p.value ~ '^\[.*\]$' THEN p.value::jsonb
      ELSE NULL
    END
  ) = 'array'
  AND length(trim(m.account)) > 0;

-- ────────────────────────────────────────────────────────────────────────────
-- 14. saves_current — sink-maintained TABLE (see core_schema.sql / combined_schema.sql)
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_data_updates_saved_dedup
  ON data_updates(account_id, path, block_height DESC) WHERE data_type = 'saved';

-- ────────────────────────────────────────────────────────────────────────────
-- 15. endorsements_current — latest endorsement per (issuer, target[, topic])
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_data_updates_endorsement_dedup
  ON data_updates(account_id, path, block_height DESC) WHERE data_type = 'endorsement';

CREATE OR REPLACE VIEW endorsements_current AS
SELECT DISTINCT ON (account_id, path)
  account_id                   AS issuer,
  target_account               AS target,
  data_id                      AS topic_or_target,
  path,
  value,
  block_height,
  block_timestamp,
  operation
FROM data_updates
WHERE data_type = 'endorsement'
ORDER BY account_id, path, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC;

-- ────────────────────────────────────────────────────────────────────────────
-- 16. blocks_current — hard account blocks (data_type = 'block')
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_data_updates_block_dedup
  ON data_updates(account_id, target_account, block_height DESC) WHERE data_type = 'block';

CREATE OR REPLACE VIEW blocks_current AS
SELECT
  account_id,
  target_account,
  value,
  block_height,
  block_timestamp
FROM (
  SELECT DISTINCT ON (account_id, target_account)
    account_id,
    target_account,
    value,
    block_height,
    block_timestamp,
    operation,
    receipt_id,
    id
  FROM data_updates
  WHERE data_type = 'block'
    AND target_account IS NOT NULL
    AND target_account != ''
  ORDER BY account_id, target_account, block_height DESC, block_timestamp DESC, receipt_id DESC, id DESC
) latest
WHERE operation = 'set';
