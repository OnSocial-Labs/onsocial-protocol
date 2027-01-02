-- Filtered profile face triggers: unrelated writes skip plpgsql, relevant
-- writes still refresh, and identity moves keep both accounts honest.

DELETE FROM data_updates WHERE id LIKE 'face-filter-fixture-%';
DELETE FROM profile_faces_current
WHERE account_id IN (
  'face-filter-a.near',
  'face-filter-b.near'
);

INSERT INTO data_updates (
  id, account_id, data_type, data_id, path, value, operation,
  author, block_height, block_timestamp, receipt_id
) VALUES
  (
    'face-filter-fixture-a-name',
    'face-filter-a.near',
    'profile',
    'name',
    'face-filter-a.near/profile/name',
    'Filter A',
    'set',
    'face-filter-a.near',
    30,
    30,
    'r-filter-a-name'
  ),
  (
    'face-filter-fixture-a-bio',
    'face-filter-a.near',
    'profile',
    'bio',
    'face-filter-a.near/profile/bio',
    'Keeps a field',
    'set',
    'face-filter-a.near',
    31,
    31,
    'r-filter-a-bio'
  ),
  (
    'face-filter-fixture-a-page',
    'face-filter-a.near',
    'page',
    'main',
    'face-filter-a.near/page/main',
    '{"mood":{"id":"broadsheet"}}',
    'set',
    'face-filter-a.near',
    32,
    32,
    'r-filter-a-page'
  ),
  (
    'face-filter-fixture-b-name',
    'face-filter-b.near',
    'profile',
    'name',
    'face-filter-b.near/profile/name',
    'Filter B',
    'set',
    'face-filter-b.near',
    33,
    33,
    'r-filter-b-name'
  ),
  (
    'face-filter-fixture-a-post',
    'face-filter-a.near',
    'post',
    'hello',
    'face-filter-a.near/post/hello',
    '{"text":"hello"}',
    'set',
    'face-filter-a.near',
    34,
    34,
    'r-filter-a-post'
  );

BEGIN;
SET LOCAL track_functions = 'pl';

DO $$
DECLARE
  baseline integer;
  after_posts integer;
  face_name text;
BEGIN
  SELECT COALESCE(calls, 0)
    INTO baseline
  FROM pg_stat_xact_user_functions
  WHERE funcid = 'public.apply_profile_face_delta()'::regprocedure;

  INSERT INTO data_updates (
    id, account_id, data_type, data_id, path, value, operation,
    author, block_height, block_timestamp, receipt_id
  ) VALUES (
    'face-filter-fixture-a-post-2',
    'face-filter-a.near',
    'post',
    'second',
    'face-filter-a.near/post/second',
    '{"text":"second"}',
    'set',
    'face-filter-a.near',
    35,
    35,
    'r-filter-a-post-2'
  );

  UPDATE data_updates
    SET value = '{"text":"edited"}', block_height = 36
  WHERE id = 'face-filter-fixture-a-post';

  DELETE FROM data_updates WHERE id = 'face-filter-fixture-a-post-2';

  SELECT COALESCE(calls, 0)
    INTO after_posts
  FROM pg_stat_xact_user_functions
  WHERE funcid = 'public.apply_profile_face_delta()'::regprocedure;

  IF after_posts IS DISTINCT FROM baseline THEN
    RAISE EXCEPTION
      'unrelated post writes called apply_profile_face_delta (% -> %)',
      baseline,
      after_posts;
  END IF;

  SELECT name INTO face_name
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_name IS DISTINCT FROM 'Filter A' THEN
    RAISE EXCEPTION 'unrelated post writes changed face name %', face_name;
  END IF;
END $$;

COMMIT;

UPDATE data_updates
  SET value = 'Filter A refreshed', block_height = 40, block_timestamp = 40
WHERE id = 'face-filter-fixture-a-name';

DO $$
DECLARE
  face_name text;
BEGIN
  SELECT name INTO face_name
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_name IS DISTINCT FROM 'Filter A refreshed' THEN
    RAISE EXCEPTION 'profile update did not refresh face name %', face_name;
  END IF;
END $$;

UPDATE data_updates
  SET value = '{"mood":{"id":"noir"}}', block_height = 41, block_timestamp = 41
WHERE id = 'face-filter-fixture-a-page';

DO $$
DECLARE
  face_config text;
BEGIN
  SELECT page_config INTO face_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_config IS DISTINCT FROM '{"mood":{"id":"noir"}}' THEN
    RAISE EXCEPTION 'page/main update did not refresh page_config %', face_config;
  END IF;
END $$;

UPDATE data_updates
  SET data_id = 'sidebar', path = 'face-filter-a.near/page/sidebar'
WHERE id = 'face-filter-fixture-a-page';

DO $$
DECLARE
  face_config text;
BEGIN
  SELECT page_config INTO face_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_config IS NOT NULL THEN
    RAISE EXCEPTION 'page/main to sidebar left page_config %', face_config;
  END IF;
END $$;

UPDATE data_updates
  SET data_id = 'main', path = 'face-filter-a.near/page/main'
WHERE id = 'face-filter-fixture-a-page';

DO $$
DECLARE
  face_config text;
BEGIN
  SELECT page_config INTO face_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_config IS DISTINCT FROM '{"mood":{"id":"noir"}}' THEN
    RAISE EXCEPTION 'sidebar to page/main did not restore page_config %', face_config;
  END IF;
END $$;

UPDATE data_updates
  SET
    data_type = 'profile',
    data_id = 'name',
    path = 'face-filter-a.near/profile/name',
    value = 'Moved Face Name',
    block_height = 45,
    block_timestamp = 45
WHERE id = 'face-filter-fixture-a-post';

DO $$
DECLARE
  face_name text;
BEGIN
  SELECT name INTO face_name
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_name IS DISTINCT FROM 'Moved Face Name' THEN
    RAISE EXCEPTION 'post to profile/name move did not refresh face name %', face_name;
  END IF;
END $$;

UPDATE data_updates
  SET
    data_type = 'post',
    data_id = 'hello',
    path = 'face-filter-a.near/post/hello',
    value = '{"text":"hello"}',
    block_height = 34,
    block_timestamp = 34
WHERE id = 'face-filter-fixture-a-post';

DO $$
DECLARE
  face_name text;
BEGIN
  SELECT name INTO face_name
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_name IS DISTINCT FROM 'Filter A refreshed' THEN
    RAISE EXCEPTION 'profile/name to post left stale moved name %', face_name;
  END IF;
END $$;

UPDATE data_updates
  SET
    data_type = 'page',
    data_id = 'main',
    path = 'face-filter-a.near/page/main-from-post',
    value = '{"mood":{"id":"lead"}}',
    block_height = 50,
    block_timestamp = 50
WHERE id = 'face-filter-fixture-a-post';

DO $$
DECLARE
  face_config text;
BEGIN
  SELECT page_config INTO face_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_config IS DISTINCT FROM '{"mood":{"id":"lead"}}' THEN
    RAISE EXCEPTION 'post to page/main move did not refresh page_config %', face_config;
  END IF;
END $$;

UPDATE data_updates
  SET
    data_type = 'post',
    data_id = 'hello',
    path = 'face-filter-a.near/post/hello',
    value = '{"text":"hello"}'
WHERE id = 'face-filter-fixture-a-post';

UPDATE data_updates
  SET value = '{"mood":{"id":"noir"}}'
WHERE id = 'face-filter-fixture-a-page';

UPDATE data_updates
  SET data_type = 'post', data_id = 'moved-name', path = 'face-filter-a.near/post/moved-name'
WHERE id = 'face-filter-fixture-a-name';

DO $$
DECLARE
  face_name text;
  face_bio text;
BEGIN
  SELECT name, bio INTO face_name, face_bio
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF face_name IS NOT NULL THEN
    RAISE EXCEPTION 'profile to post left stale name %', face_name;
  END IF;
  IF face_bio IS DISTINCT FROM 'Keeps a field' THEN
    RAISE EXCEPTION 'profile to post dropped remaining bio %', face_bio;
  END IF;
END $$;

UPDATE data_updates
  SET
    data_type = 'profile',
    data_id = 'name',
    path = 'face-filter-a.near/profile/name',
    value = 'Filter A refreshed'
WHERE id = 'face-filter-fixture-a-name';

UPDATE data_updates
  SET account_id = 'face-filter-b.near',
      path = 'face-filter-b.near/profile/name'
WHERE id = 'face-filter-fixture-a-name';

DO $$
DECLARE
  a_name text;
  a_bio text;
  b_name text;
BEGIN
  SELECT name, bio INTO a_name, a_bio
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF a_name IS NOT NULL THEN
    RAISE EXCEPTION 'account move left name on A %', a_name;
  END IF;
  IF a_bio IS DISTINCT FROM 'Keeps a field' THEN
    RAISE EXCEPTION 'account move dropped A remaining bio %', a_bio;
  END IF;

  SELECT name INTO b_name
  FROM profile_faces_current
  WHERE account_id = 'face-filter-b.near';
  IF b_name IS DISTINCT FROM 'Filter A refreshed' THEN
    RAISE EXCEPTION 'account move did not give B the moved name %', b_name;
  END IF;
END $$;

UPDATE data_updates
  SET account_id = 'face-filter-b.near',
      path = 'face-filter-b.near/page/main'
WHERE id = 'face-filter-fixture-a-page';

DO $$
DECLARE
  a_config text;
  b_config text;
BEGIN
  SELECT page_config INTO a_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-a.near';
  IF a_config IS NOT NULL THEN
    RAISE EXCEPTION 'page/main move left page_config on A %', a_config;
  END IF;

  SELECT page_config INTO b_config
  FROM profile_faces_current
  WHERE account_id = 'face-filter-b.near';
  IF b_config IS DISTINCT FROM '{"mood":{"id":"noir"}}' THEN
    RAISE EXCEPTION 'page/main move did not give B page_config %', b_config;
  END IF;
END $$;

DELETE FROM data_updates WHERE id LIKE 'face-filter-fixture-%';
DELETE FROM profile_faces_current
WHERE account_id IN (
  'face-filter-a.near',
  'face-filter-b.near'
);
