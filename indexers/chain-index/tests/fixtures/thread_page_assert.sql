-- Reuses the thread_visible_replies fixture rows.
SELECT 'page:' || string_agg(post_id, ',' ORDER BY post_id)
FROM thread_page('bob.near/post/vis_root', 2, 0, 'conversation', NULL, NULL, 'carol.near', true)
UNION ALL
SELECT 'next:' || string_agg(post_id, ',' ORDER BY post_id)
FROM thread_page('bob.near/post/vis_root', 2, 0, 'conversation', 3, 'eve.near/post/vis_eve', NULL, false)
UNION ALL
SELECT 'newest:' || string_agg(post_id, ',' ORDER BY post_id)
FROM thread_page('bob.near/post/vis_root', 1, 0, 'newest', NULL, NULL, NULL, false)
UNION ALL
SELECT 'top:' || string_agg(post_id, ',' ORDER BY post_id)
FROM thread_page('bob.near/post/vis_root', 1, 1, 'top', NULL, NULL, NULL, false)
UNION ALL
SELECT 'up:' || string_agg(post_id, ',' ORDER BY post_id)
FROM thread_page('dave.near/post/vis_dave', 1, 0, 'conversation', NULL, NULL, NULL, true);
