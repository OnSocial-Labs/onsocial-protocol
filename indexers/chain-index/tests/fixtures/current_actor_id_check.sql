-- Delegated profile, page, and post writes keep the target account as owner
-- and expose the on-chain actor_id on the current-state feeds.
DELETE FROM posts_current WHERE account_id = 'actor-id-fixture.near';
DELETE FROM data_updates WHERE id LIKE 'actor-id-fixture-%';

INSERT INTO data_updates (
  id, account_id, data_type, data_id, path, value, operation,
  author, actor_id, block_height, block_timestamp, receipt_id
) VALUES
  (
    'actor-id-fixture-profile',
    'actor-id-fixture.near',
    'profile',
    'name',
    'actor-id-fixture.near/profile/name',
    'Fixture',
    'set',
    'relayer.near',
    'delegate.near',
    10,
    10,
    'r-profile'
  ),
  (
    'actor-id-fixture-page',
    'actor-id-fixture.near',
    'page',
    'main',
    'actor-id-fixture.near/page/main',
    '{"blocks":[]}',
    'set',
    'relayer.near',
    'delegate.near',
    11,
    11,
    'r-page'
  ),
  (
    'actor-id-fixture-post',
    'actor-id-fixture.near',
    'post',
    'post1',
    'actor-id-fixture.near/post/post1',
    '{"text":"delegated"}',
    'set',
    'relayer.near',
    'delegate.near',
    12,
    12,
    'r-post'
  );

INSERT INTO posts_current (
  account_id, post_id, value, actor_id, block_height, block_timestamp, receipt_id
) VALUES (
  'actor-id-fixture.near',
  'post1',
  '{"text":"delegated"}',
  'delegate.near',
  12,
  12,
  'r-post'
);
