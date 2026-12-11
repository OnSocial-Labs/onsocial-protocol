-- DM v1 text mailbox. Ciphertext envelopes only.
-- One message, one wrap per recipient device, one ack per device.
-- 011–013 and 022 stay as history. These tables live in schema dm_v1.

CREATE SCHEMA IF NOT EXISTS dm_v1;

CREATE TABLE IF NOT EXISTS dm_v1.dm_messages (
  id                    TEXT        PRIMARY KEY,
  conversation_id       TEXT        NOT NULL,
  sender_account_id     TEXT        NOT NULL,
  recipient_account_id  TEXT        NOT NULL,
  sender_device_id      TEXT        NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ciphertext            TEXT        NOT NULL,
  nonce                 TEXT        NOT NULL,
  signature             TEXT        NOT NULL,
  signature_domain      TEXT        NOT NULL,
  wrap_hashes           TEXT        NOT NULL,
  CONSTRAINT dm_v1_messages_domain_chk
    CHECK (signature_domain = 'onsocial-dm-v1:message'),
  CONSTRAINT dm_v1_messages_parties_chk
    CHECK (sender_account_id <> recipient_account_id),
  CONSTRAINT dm_v1_messages_payload_chk
    CHECK (
      octet_length(ciphertext) > 0
      AND octet_length(nonce) > 0
      AND octet_length(signature) > 0
      AND octet_length(sender_device_id) > 0
      AND octet_length(wrap_hashes) > 2
    )
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_messages_recipient_created
  ON dm_v1.dm_messages (recipient_account_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_dm_v1_messages_sender_created
  ON dm_v1.dm_messages (sender_account_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_dm_v1_messages_conversation_created
  ON dm_v1.dm_messages (conversation_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS dm_v1.dm_wraps (
  message_id            TEXT        NOT NULL REFERENCES dm_v1.dm_messages (id) ON DELETE CASCADE,
  recipient_account_id  TEXT        NOT NULL,
  recipient_device_id   TEXT        NOT NULL,
  kem_ciphertext        TEXT        NOT NULL,
  wrapped_key           TEXT        NOT NULL,
  wrap_nonce            TEXT        NOT NULL,
  PRIMARY KEY (message_id, recipient_account_id, recipient_device_id),
  CONSTRAINT dm_v1_wraps_payload_chk
    CHECK (
      octet_length(kem_ciphertext) > 0
      AND octet_length(wrapped_key) > 0
      AND octet_length(wrap_nonce) > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_wraps_device
  ON dm_v1.dm_wraps (recipient_account_id, recipient_device_id, message_id);

CREATE TABLE IF NOT EXISTS dm_v1.dm_device_acks (
  message_id        TEXT        NOT NULL REFERENCES dm_v1.dm_messages (id) ON DELETE CASCADE,
  account_id        TEXT        NOT NULL,
  device_id         TEXT        NOT NULL,
  acked_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  signature         TEXT        NOT NULL,
  signature_domain  TEXT        NOT NULL,
  PRIMARY KEY (message_id, account_id, device_id),
  CONSTRAINT dm_v1_acks_domain_chk
    CHECK (signature_domain = 'onsocial-dm-v1:ack'),
  CONSTRAINT dm_v1_acks_signature_chk
    CHECK (octet_length(signature) > 0)
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_acks_device
  ON dm_v1.dm_device_acks (account_id, device_id, acked_at DESC);

COMMENT ON TABLE dm_v1.dm_messages IS 'DM v1 ciphertext envelopes. Plaintext is never stored.';
COMMENT ON COLUMN dm_v1.dm_messages.ciphertext IS 'XSalsa20-Poly1305 secretbox body (base64).';
COMMENT ON COLUMN dm_v1.dm_messages.signature_domain IS 'Must be onsocial-dm-v1:message.';
COMMENT ON COLUMN dm_v1.dm_messages.wrap_hashes IS 'Sorted SHA-256 commitments of every device wrap.';
COMMENT ON TABLE dm_v1.dm_wraps IS 'Per-device ML-KEM-1024 wraps of the message key.';
COMMENT ON TABLE dm_v1.dm_device_acks IS 'Per-device Ed25519 acks over onsocial-dm-v1:ack.';

CREATE TABLE IF NOT EXISTS dm_v1.dm_media (
  id                  TEXT        PRIMARY KEY,
  owner_account_id    TEXT        NOT NULL,
  owner_device_id     TEXT        NOT NULL,
  content_type        TEXT        NOT NULL,
  byte_length         INTEGER     NOT NULL,
  ciphertext_sha256   TEXT        NOT NULL,
  nonce               TEXT        NOT NULL,
  object_key          TEXT        NOT NULL UNIQUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT dm_v1_media_type_chk
    CHECK (content_type IN (
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'video/quicktime'
    )),
  CONSTRAINT dm_v1_media_size_chk
    CHECK (byte_length > 0 AND byte_length <= 33554432),
  CONSTRAINT dm_v1_media_payload_chk
    CHECK (
      octet_length(ciphertext_sha256) > 0
      AND octet_length(nonce) > 0
      AND octet_length(object_key) > 0
    )
);

CREATE INDEX IF NOT EXISTS idx_dm_v1_media_owner_created
  ON dm_v1.dm_media (owner_account_id, created_at DESC);

COMMENT ON TABLE dm_v1.dm_media IS 'DM v1 encrypted media metadata. Object bytes live in object storage.';
COMMENT ON COLUMN dm_v1.dm_media.nonce IS 'XSalsa20-Poly1305 nonce (base64). The media key is not stored.';
