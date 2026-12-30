-- One-creator lookup must push creator_id = … into scarces_events and use
-- idx_scarces_events_creator. enable_seqscan stays off so a small table
-- still proves the predicate can use that index.
SET enable_seqscan = off;
EXPLAIN (FORMAT TEXT)
SELECT total_yocto
FROM scarces_creator_earnings
WHERE creator_id = 'busy.near';
