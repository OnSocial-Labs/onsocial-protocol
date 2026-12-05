-- v2 DM shutdown is deployed. Drop the ciphertext tables.
-- Indexes on these tables drop with them.
-- 011–013 stay recorded and are absent from TABLES_BY_MIGRATION,
-- so a later reconcile cannot recreate the tables.

DROP TABLE IF EXISTS dm_thread_reads;
DROP TABLE IF EXISTS dm_messages;
