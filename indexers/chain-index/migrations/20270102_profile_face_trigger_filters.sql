-- Narrow profile_faces_current maintenance to profile and page writes.
-- Fresh databases skip this file: data_updates or apply_profile_face_delta()
-- may not exist yet. core_schema_views.sql installs the same trigger set.
-- Not a CONCURRENTLY index build; keep this out of that loop.

DO $$
BEGIN
  IF to_regclass('public.data_updates') IS NULL THEN
    RAISE NOTICE 'skip profile face trigger filters (data_updates not ready yet)';
    RETURN;
  END IF;

  IF to_regprocedure('public.apply_profile_face_delta()') IS NULL THEN
    RAISE NOTICE 'skip profile face trigger filters (apply_profile_face_delta not ready yet)';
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
