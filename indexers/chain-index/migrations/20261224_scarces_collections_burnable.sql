-- Holder burn flag. Null until the create event or a catalog backfill writes it.

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS burnable BOOLEAN;
