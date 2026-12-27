SELECT 'post|' || account_id || '|' || COALESCE(actor_id, '')
FROM posts_current
WHERE account_id = 'actor-id-fixture.near' AND post_id = 'post1'
UNION ALL
SELECT 'profile|' || account_id || '|' || COALESCE(actor_id, '')
FROM profiles_current
WHERE account_id = 'actor-id-fixture.near' AND field = 'name'
UNION ALL
SELECT 'page|' || account_id || '|' || COALESCE(actor_id, '')
FROM pages_current
WHERE account_id = 'actor-id-fixture.near' AND data_id = 'main'
ORDER BY 1;
