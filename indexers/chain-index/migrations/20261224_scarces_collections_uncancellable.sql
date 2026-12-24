-- Creator cancel lock. Existing drops stay cancellable.

ALTER TABLE scarces_collections_current
  ADD COLUMN IF NOT EXISTS uncancellable BOOLEAN NOT NULL DEFAULT false;
