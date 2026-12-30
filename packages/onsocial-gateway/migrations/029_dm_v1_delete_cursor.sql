-- Keyset pages of unsend ids stay cheap as the permanent tombstone
-- table grows. Replay protection still keeps every row.

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_sender_cursor
  ON dm_v1.dm_message_deletes (sender_account_id, deleted_at DESC, message_id DESC);

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_recipient_cursor
  ON dm_v1.dm_message_deletes (recipient_account_id, deleted_at DESC, message_id DESC);
