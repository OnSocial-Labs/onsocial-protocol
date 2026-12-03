-- Receipt lookups for settlement transfers. scarces_events is owned by the
-- indexer; skip when this database has not applied that schema yet.
DO $$
BEGIN
  IF to_regclass('public.scarces_events') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_scarces_events_receipt
      ON scarces_events (receipt_id);
  END IF;
END $$;
