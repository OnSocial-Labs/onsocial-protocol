DELETE FROM permissions_current
WHERE owner LIKE 'pcfix-%'
   OR grantee LIKE 'pcfix-%';
DELETE FROM permission_updates
WHERE id LIKE 'pcfix-%'
   OR id LIKE 'zzz-grant-%'
   OR id LIKE 'aaa-revoke-%'
   OR id LIKE 'hist-%'
   OR id LIKE 'live-c-%'
   OR id LIKE 'RcptTwinParse-%'
   OR author LIKE 'pcfix-%'
   OR target_id LIKE 'pcfix-%';
