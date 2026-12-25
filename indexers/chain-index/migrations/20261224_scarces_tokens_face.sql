-- Quick-mint title and art, so vault browse can skip nft_tokens_for_owner.

ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS media TEXT;
ALTER TABLE scarces_tokens_current
  ADD COLUMN IF NOT EXISTS metadata TEXT;

-- Existing quick_mint rows already sit in scarces_tokens_current. Copy the
-- face out of the mint event so vault browse does not wait for a replay.
UPDATE scarces_tokens_current AS token
SET
  metadata = COALESCE(token.metadata, face.metadata),
  title = COALESCE(token.title, NULLIF(btrim(face.title), '')),
  media = COALESCE(token.media, NULLIF(btrim(face.media), ''))
FROM (
  SELECT DISTINCT ON (event.token_id)
    event.token_id,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN event.extra_data::jsonb ->> 'metadata'
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'object'
        THEN (event.extra_data::jsonb -> 'metadata')::text
      ELSE NULL
    END AS metadata,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN (event.extra_data::jsonb ->> 'metadata')::jsonb ->> 'title'
      ELSE event.extra_data::jsonb -> 'metadata' ->> 'title'
    END AS title,
    CASE
      WHEN jsonb_typeof(event.extra_data::jsonb -> 'metadata') = 'string'
        THEN (event.extra_data::jsonb ->> 'metadata')::jsonb ->> 'media'
      ELSE event.extra_data::jsonb -> 'metadata' ->> 'media'
    END AS media
  FROM scarces_events AS event
  WHERE event.event_type = 'SCARCE_UPDATE'
    AND event.operation = 'quick_mint'
    AND event.token_id IS NOT NULL
    AND btrim(event.token_id) <> ''
    AND event.extra_data IS NOT NULL
    AND left(btrim(event.extra_data), 1) = '{'
  ORDER BY event.token_id, event.block_height DESC, event.id DESC
) AS face
WHERE token.token_id = face.token_id
  AND face.metadata IS NOT NULL;
