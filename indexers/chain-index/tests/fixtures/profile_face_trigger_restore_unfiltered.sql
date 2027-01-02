-- Disposable-db only: put back the unfiltered trigger so the dated
-- migration can be applied twice against the previous set.
DROP TRIGGER IF EXISTS trg_profile_faces_current_insert ON data_updates;
DROP TRIGGER IF EXISTS trg_profile_faces_current_update ON data_updates;
DROP TRIGGER IF EXISTS trg_profile_faces_current_delete ON data_updates;
DROP TRIGGER IF EXISTS trg_profile_faces_current_sync ON data_updates;
CREATE TRIGGER trg_profile_faces_current_sync
  AFTER INSERT OR UPDATE OR DELETE ON data_updates
  FOR EACH ROW
  EXECUTE FUNCTION apply_profile_face_delta();
