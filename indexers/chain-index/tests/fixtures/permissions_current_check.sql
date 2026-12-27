-- Behavior fixtures for permissions_current backfill and guards.
-- No host paths. Safe to run on the SQL validation container.

DELETE FROM permissions_current
WHERE owner LIKE 'pcfix-%'
   OR grantee LIKE 'pcfix-%';
DELETE FROM permission_updates
WHERE id LIKE 'pcfix-%'
   OR id LIKE 'zzz-grant-%'
   OR id LIKE 'aaa-revoke-%'
   OR id LIKE 'hist-%'
   OR id LIKE 'live-c-%'
   OR id LIKE 'RcptTwinParse-%'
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

-- Historical row without stored ordinal columns: grant uses exec_ordinal -2.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce
) VALUES
  (
    'RcptTwinParse-3-1-permission', 57, 1, 'RcptTwinParse', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/widget', 'pcfix-frank.near', '', 1, 0, false, 1
  );

-- (a) Historical same-block rows, matching log/data, grant id sorts after revoke.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce
) VALUES
  (
    'zzz-grant-0-0-permission', 60, 1, 'zzz-grant', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-a/', 'pcfix-hank.near', '', 1, 0, false, 1
  ),
  (
    'aaa-revoke-0-0-permission', 60, 1, 'aaa-revoke', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/hist-a/', 'pcfix-hank.near', '', 0, 0, true, 1
  );

-- (b) Historical grant at log_index 5 and revoke in another receipt at log_index 1.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  log_index, data_index
) VALUES
  (
    'hist-b-grant-5-0-permission', 61, 1, 'hist-b-grant', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-b/', 'pcfix-ivy.near', '', 1, 0, false, 1,
    5, 0
  ),
  (
    'hist-b-revoke-1-0-permission', 61, 1, 'hist-b-revoke', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/hist-b/', 'pcfix-ivy.near', '', 0, 0, true, 1,
    1, 0
  );

-- Same-receipt historical grant update: later level/expiry must win.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  log_index, data_index
) VALUES
  (
    'hist-d-grant-0-0-permission', 63, 1, 'hist-d-receipt', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-d/', 'pcfix-kate.near', '', 1, 0, false, 1,
    0, 0
  ),
  (
    'hist-d-grant-1-0-permission', 63, 1, 'hist-d-receipt', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-d/', 'pcfix-kate.near', '', 4, 1700000000000000000, false, 1,
    1, 0
  );

-- Same-receipt historical revoke then re-grant must leave the re-grant active.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  log_index, data_index
) VALUES
  (
    'hist-e-revoke-0-0-permission', 64, 1, 'hist-e-receipt', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/hist-e/', 'pcfix-liam.near', '', 0, 0, true, 1,
    0, 0
  ),
  (
    'hist-e-grant-1-0-permission', 64, 1, 'hist-e-receipt', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-e/', 'pcfix-liam.near', '', 2, 0, false, 1,
    1, 0
  );

-- Historical grant that a later live replay will supersede in receipt order.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce
) VALUES
  (
    'hist-c-revoke-0-0-permission', 62, 1, 'hist-c-revoke', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/hist-c/', 'pcfix-jane.near', '', 0, 0, true, 1
  );

SELECT backfill_permissions_current();
-- Idempotent replay of the same backfill must not change current state.
SELECT backfill_permissions_current();

-- (c) Replay the same block with real receipt_index: later grant supersedes
-- the historical revoke.
INSERT INTO permission_updates (
  id, block_height, block_timestamp, receipt_id, operation, author,
  path, target_id, public_key, level, expires_at, deleted, permission_nonce,
  receipt_index, log_index, data_index
) VALUES
  (
    'live-c-revoke-0-0-permission', 62, 1, 'live-c-revoke', 'revoke', 'pcfix-alice.near',
    'pcfix-alice.near/hist-c/', 'pcfix-jane.near', '', 0, 0, true, 1,
    0, 0, 0
  ),
  (
    'live-c-grant-1-0-permission', 62, 1, 'live-c-grant', 'grant', 'pcfix-alice.near',
    'pcfix-alice.near/hist-c/', 'pcfix-jane.near', '', 3, 0, false, 1,
    1, 0, 0
  );
SELECT backfill_permissions_current();

-- Older-cursor replay: a lower block must not overwrite newer state.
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
  permissions_exec_ordinal(0, 0, 0),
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
  permissions_exec_ordinal(0, 0, 0),
  1
);
