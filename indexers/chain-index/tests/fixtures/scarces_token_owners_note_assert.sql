SELECT token_id || '|' || COALESCE(note_memo, '') || '|' || COALESCE(note_sender_id, '') || '|' || COALESCE(note_sent_at::text, '')
FROM scarces_token_owners
WHERE token_id LIKE 'note-drop:%'
ORDER BY token_id;
