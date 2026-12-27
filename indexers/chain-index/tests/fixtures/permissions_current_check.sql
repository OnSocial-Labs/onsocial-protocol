-- Behavior fixtures for permissions_current backfill and guards.
-- No host paths. Safe to run on the SQL validation container.

DELETE FROM permissions_current
WHERE owner LIKE 'pcfix-%'
   OR grantee LIKE 'pcfix-%';
DELETE FROM permission_updates
WHERE id LIKE 'pcfix-%'
   OR author LIKE 'pcfix-%'
   OR target_id LIKE 'pcfix-%';

-- Same-block grant then revoke: receipt_index/log_index/data_index order
-- must leave the later revoke as current state.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  receipt_index, log_index, data_index
) VALUES
  (
    'pcfix-sameblock-0-0-permission', 50, 1, 'r-same', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/post/', 'pcfix-bob.near', '', 2, 0, false, 1,
    0, 0, 0
  ),
  (
    'pcfix-sameblock-0-1-permission', 50, 1, 'r-same', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/post/', 'pcfix-bob.near', '', 0, 0, true, 1,
    0, 1, 0
  );

-- Twin paths: grant raw `.../profile/` then revoke the unsashed twin.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  receipt_index, log_index, data_index
) VALUES
  (
    'pcfix-twin-grant-permission', 51, 1, 'r-twin', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/profile/', 'pcfix-carol.near', '', 1, 0, false, 1,
    1, 0, 0
  ),
  (
    'pcfix-twin-revoke-permission', 52, 1, 'r-twin-rev', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/profile', 'pcfix-carol.near', '', 0, 0, true, 1,
    0, 0, 0
  );

-- Active grant whose PK must keep the raw trailing slash.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  receipt_index, log_index, data_index
) VALUES
  (
    'pcfix-raw-grant-permission', 53, 1, 'r-raw', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/post/', 'pcfix-dave.near', '', 4, 0, false, 1,
    2, 0, 0
  );

-- Filter exclusions: key grant, groups path, empty target.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  receipt_index, log_index, data_index
) VALUES
  (
    'pcfix-key-grant-permission', 54, 1, 'r-key', 'grant_key', 'pcfix-alice.near',
    'pcfix-alice.near/post/', '', 'ed25519:abc', 1, 0, false, 1,
    3, 0, 0
  ),
  (
    'pcfix-group-grant-permission', 55, 1, 'r-group', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/groups/dao/content/', 'pcfix-erin.near', '', 1, 0, false, 1,
    4, 0, 0
  ),
  (
    'pcfix-groups-root-permission', 56, 1, 'r-groot', 'grant', 'pcfix-alice.near',
    'groups/dao/content/', 'pcfix-erin.near', '', 1, 0, false, 1,
    5, 0, 0
  );

-- Historical row without stored ordinal columns: parse log/data from id.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce
) VALUES
  (
    'RcptTwinParse-3-1-permission', 57, 1, 'RcptTwinParse', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/widget', 'pcfix-frank.near', '', 1, 0, false, 1
  );

SELECT backfill_permissions_current();
-- Idempotent replay of the same backfill must not change current state.
SELECT backfill_permissions_current();

-- Older-cursor replay: a lower ordinal must not overwrite newer state.
SELECT permissions_current_upsert_row(
  'pcfix-alice.near',
  'pcfix-dave.near',
  'pcfix-alice.near/post/',
  1,
  0,
  false,
  10,
  1,
  'r-old',
  0,
  0,
  0,
  permissions_exec_ordinal(10, 0, 0, 0),
  1
);

-- Direct NUMERIC write of u64::MAX must succeed (a ::bigint cast would abort).
INSERT INTO permissions_current (
  owner, grantee, path, level, expires_at, deleted,
  block_height, block_timestamp, receipt_id,
  receipt_index, log_index, data_index, exec_ordinal, permission_nonce
) VALUES (
  'pcfix-alice.near',
  'pcfix-gina.near',
  'pcfix-alice.near/expires',
  1,
  18446744073709551615,
  false,
  58,
  1,
  'r-exp',
  0,
  0,
  0,
  permissions_exec_ordinal(58, 0, 0, 0),
  1
);
