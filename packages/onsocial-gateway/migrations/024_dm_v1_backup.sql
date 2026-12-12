-- DM v1 encrypted history backup.
-- The passkey blob never goes on chain. history_grant rows are ciphertext
-- addressed to a device id, including the literal backup device.

CREATE TABLE IF NOT EXISTS dm_v1.dm_backup_blobs (
  account_id      TEXT        PRIMARY KEY,
  credential_id   TEXT        NOT NULL,
  seq             INTEGER     NOT NULL,
  nonce           TEXT        NOT NULL,
  ciphertext      TEXT        NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT dm_v1_backup_seq_chk CHECK (seq >= 1),
  CONSTRAINT dm_v1_backup_payload_chk CHECK (
    octet_length(nonce) > 0
    AND octet_length(ciphertext) > 0
  )
);

COMMENT ON TABLE dm_v1.dm_backup_blobs IS
  'Account-scoped Passkey-PRF wrap of the backup root. Never published on chain.';

CREATE TABLE IF NOT EXISTS dm_v1.dm_history_grants (
  id                  TEXT        PRIMARY KEY,
  account_id          TEXT        NOT NULL,
  sender_device_id    TEXT        NOT NULL,
  target_device_id    TEXT        NOT NULL,
  token               TEXT,
  expires_at          TIMESTAMPTZ NOT NULL,
  message_id          TEXT        NOT NULL,
  kem_ciphertext      TEXT        NOT NULL,
  wrapped_key         TEXT        NOT NULL,
  wrap_nonce          TEXT        NOT NULL,
  signature           TEXT        NOT NULL,
  signature_domain    TEXT        NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acked_at            TIMESTAMPTZ,
  ciphertext          TEXT,
  message_nonce       TEXT,
  recipient_account_id TEXT,
  conversation_id     TEXT,
  message_created_at  TEXT,
  message_sender_account_id TEXT,
  message_sender_device_id TEXT,
  message_signature   TEXT,
  message_wrap_hashes TEXT,
  total_grants        INTEGER,
  CONSTRAINT dm_v1_grants_domain_chk
    CHECK (signature_domain = 'onsocial-dm-v1:history-grant'),
  CONSTRAINT dm_v1_grants_payload_chk CHECK (
    octet_length(kem_ciphertext) > 0
    AND octet_length(wrapped_key) > 0
    AND octet_length(wrap_nonce) > 0
    AND octet_length(signature) > 0
    AND octet_length(target_device_id) > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_grants_target
  ON dm_v1.dm_history_grants (account_id, target_device_id, expires_at);

COMMENT ON TABLE dm_v1.dm_history_grants IS
  'Signed re-wrap of a message key for a target device or the backup device.';
COMMENT ON COLUMN dm_v1.dm_history_grants.token IS
  'Optional QR link token. Empty for a backup re-wrap.';
