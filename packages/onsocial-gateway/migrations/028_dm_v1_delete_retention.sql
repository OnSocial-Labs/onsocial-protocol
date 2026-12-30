-- Unsend records are listed in full, then cleared after the retention window.

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_deleted_at
  ON dm_v1.dm_message_deletes (deleted_at);
