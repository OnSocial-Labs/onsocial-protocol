-- Paying rows only, newest block first, then id. Zero payments are absent,
-- so the first page is not consumed by them.
SELECT id
FROM scarces_creator_earning_events
WHERE creator_id = 'page.near'
ORDER BY block_height DESC, id DESC;

SELECT id
FROM scarces_creator_earning_events
WHERE creator_id = 'busy.near'
ORDER BY block_height DESC, id DESC
LIMIT 3;
