-- One browser endpoint belongs to one account. The latest subscribe takes it,
-- so a device that switches accounts stops alerting the previous one.

DELETE FROM push_subscriptions older
USING push_subscriptions newer
WHERE older.endpoint = newer.endpoint
  AND (older.updated_at, older.id) < (newer.updated_at, newer.id);

ALTER TABLE push_subscriptions
  DROP CONSTRAINT IF EXISTS push_subscriptions_owner_account_id_endpoint_key;

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_key
  ON push_subscriptions(endpoint);
