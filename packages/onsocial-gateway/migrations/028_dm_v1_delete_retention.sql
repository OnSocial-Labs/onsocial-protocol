-- Unsend records stay so a device that was away can still drop the message
-- and the same envelope cannot be posted again. This index keeps the
-- newest-first list cheap.

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_deleted_at
  ON dm_v1.dm_message_deletes (deleted_at);
