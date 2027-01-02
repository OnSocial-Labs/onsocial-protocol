-- A deleted profile or page/main row must refresh profile_faces_current.
DELETE FROM data_updates WHERE id LIKE 'face-delete-fixture-%';
DELETE FROM profile_faces_current WHERE account_id = 'face-delete-fixture.near';

INSERT INTO data_updates (
  id, account_id, data_type, data_id, path, value, operation,
  author, block_height, block_timestamp, receipt_id
) VALUES
  (
    'face-delete-fixture-name',
    'face-delete-fixture.near',
    'profile',
    'name',
    'face-delete-fixture.near/profile/name',
    'Before Delete',
    'set',
    'face-delete-fixture.near',
    20,
    20,
    'r-face-name'
  ),
  (
    'face-delete-fixture-page',
    'face-delete-fixture.near',
    'page',
    'main',
    'face-delete-fixture.near/page/main',
    '{"mood":{"id":"broadsheet"}}',
    'set',
    'face-delete-fixture.near',
    21,
    21,
    'r-face-page'
  );

DO $$
DECLARE
  face_name text;
  face_config text;
BEGIN
  SELECT name, page_config
    INTO face_name, face_config
  FROM profile_faces_current
  WHERE account_id = 'face-delete-fixture.near';

  IF face_name IS DISTINCT FROM 'Before Delete' THEN
    RAISE EXCEPTION 'expected face name before delete, got %', face_name;
  END IF;
  IF face_config IS DISTINCT FROM '{"mood":{"id":"broadsheet"}}' THEN
    RAISE EXCEPTION 'expected page config before delete, got %', face_config;
  END IF;
END $$;

DELETE FROM data_updates WHERE id = 'face-delete-fixture-page';

DO $$
DECLARE
  face_config text;
BEGIN
  SELECT page_config
    INTO face_config
  FROM profile_faces_current
  WHERE account_id = 'face-delete-fixture.near';

  IF face_config IS NOT NULL THEN
    RAISE EXCEPTION 'page delete left stale page_config %', face_config;
  END IF;
END $$;

DELETE FROM data_updates WHERE id = 'face-delete-fixture-name';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM profile_faces_current
    WHERE account_id = 'face-delete-fixture.near'
  ) THEN
    RAISE EXCEPTION 'profile delete left a stale profile_faces_current row';
  END IF;
END $$;
