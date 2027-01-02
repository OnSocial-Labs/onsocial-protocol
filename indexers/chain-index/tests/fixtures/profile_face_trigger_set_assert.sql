SELECT tgname
FROM pg_trigger
WHERE tgrelid = 'public.data_updates'::regclass
  AND NOT tgisinternal
  AND tgname LIKE 'trg_profile_faces_current_%'
ORDER BY tgname;
