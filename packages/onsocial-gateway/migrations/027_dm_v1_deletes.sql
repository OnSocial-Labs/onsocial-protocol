-- Sender unsend. The envelope leaves both mailboxes. The tombstone lets a
-- device that already loaded the message drop it on the next list.

CREATE TABLE IF NOT EXISTS dm_v1.dm_message_deletes (
  message_id            TEXT        PRIMARY KEY,
  conversation_id       TEXT        NOT NULL,
  sender_account_id     TEXT        NOT NULL,
  recipient_account_id  TEXT        NOT NULL,
  deleted_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_sender
  ON dm_v1.dm_message_deletes (sender_account_id, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_dm_v1_deletes_recipient
  ON dm_v1.dm_message_deletes (recipient_account_id, deleted_at DESC);

COMMENT ON TABLE dm_v1.dm_message_deletes IS 'DM v1 unsend tombstones. Ciphertext is removed from dm_messages.';
