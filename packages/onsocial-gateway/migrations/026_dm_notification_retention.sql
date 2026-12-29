-- DM alerts are excluded from Activity and can arrive in bursts. Keep a
-- lookup index for the per-recipient window, and drop unread totals when an
-- expired dm row is deleted.

CREATE INDEX IF NOT EXISTS idx_notifications_dm_recipient_created
  ON notifications (recipient, created_at DESC)
  WHERE notification_type = 'dm';

CREATE INDEX IF NOT EXISTS idx_notifications_dm_created
  ON notifications (created_at)
  WHERE notification_type = 'dm';

CREATE OR REPLACE FUNCTION update_notification_count() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO notification_counts (owner_account_id, app_id, account_id, unread_count)
    VALUES (NEW.owner_account_id, NEW.app_id, NEW.recipient, 1)
    ON CONFLICT (owner_account_id, app_id, account_id) DO UPDATE
      SET unread_count = notification_counts.unread_count + 1;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' AND OLD.read = false AND NEW.read = true THEN
    UPDATE notification_counts
    SET unread_count = GREATEST(unread_count - 1, 0)
    WHERE owner_account_id = NEW.owner_account_id
      AND app_id = NEW.app_id
      AND account_id = NEW.recipient;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.read = false THEN
      UPDATE notification_counts
      SET unread_count = GREATEST(unread_count - 1, 0)
      WHERE owner_account_id = OLD.owner_account_id
        AND app_id = OLD.app_id
        AND account_id = OLD.recipient;
    END IF;
    RETURN OLD;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_notification_count ON notifications;
CREATE TRIGGER trg_notification_count
  AFTER INSERT OR UPDATE OF read OR DELETE ON notifications
  FOR EACH ROW EXECUTE FUNCTION update_notification_count();
