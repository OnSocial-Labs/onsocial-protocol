SELECT concat_ws(
  '|',
  owner,
  grantee,
  path,
  level::text,
  deleted::text,
  expires_at::text,
  exec_ordinal
)
FROM permissions_current
WHERE owner LIKE 'pcfix-%'
ORDER BY grantee, path;

SELECT concat_ws(
  '|',
  'active-dave',
  COUNT(*)::text
)
FROM permissions_current
WHERE grantee = 'pcfix-dave.near'
  AND deleted = false
  AND level > 0
  AND path = 'pcfix-alice.near/post/';

SELECT concat_ws(
  '|',
  'twin-carol-active',
  COUNT(*)::text
)
FROM permissions_current
WHERE grantee = 'pcfix-carol.near'
  AND deleted = false
  AND level > 0;

SELECT concat_ws(
  '|',
  'excluded',
  COUNT(*)::text
)
FROM permissions_current
WHERE grantee IN ('pcfix-erin.near')
   OR path LIKE '%/groups/%'
   OR path LIKE 'groups/%'
   OR grantee = '';

SELECT concat_ws(
  '|',
  'bigint-cast-u64-max',
  CASE
    WHEN (18446744073709551615::numeric)::text = '18446744073709551615'
     AND EXISTS (
       SELECT 1 FROM permissions_current
       WHERE grantee = 'pcfix-gina.near'
         AND expires_at = 18446744073709551615
     )
    THEN 'ok'
    ELSE 'fail'
  END
);

SELECT concat_ws('|', 'hist-a-active', COUNT(*)::text)
FROM permissions_current
WHERE grantee = 'pcfix-hank.near' AND deleted = false AND level > 0;

SELECT concat_ws('|', 'hist-b-active', COUNT(*)::text)
FROM permissions_current
WHERE grantee = 'pcfix-ivy.near' AND deleted = false AND level > 0;

SELECT concat_ws(
  '|',
  'live-c',
  level::text,
  deleted::text,
  exec_ordinal
)
FROM permissions_current
WHERE grantee = 'pcfix-jane.near' AND path = 'pcfix-alice.near/hist-c/';

SELECT concat_ws(
  '|',
  'hist-d',
  level::text,
  deleted::text,
  expires_at::text
)
FROM permissions_current
WHERE grantee = 'pcfix-kate.near' AND path = 'pcfix-alice.near/hist-d/';

SELECT concat_ws(
  '|',
  'hist-e',
  level::text,
  deleted::text
)
FROM permissions_current
WHERE grantee = 'pcfix-liam.near' AND path = 'pcfix-alice.near/hist-e/';
