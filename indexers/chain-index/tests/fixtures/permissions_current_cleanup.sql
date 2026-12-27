DELETE FROM permissions_current
WHERE owner LIKE 'pcfix-%'
   OR grantee LIKE 'pcfix-%';
DELETE FROM permission_updates
WHERE id LIKE 'pcfix-%'
   OR author LIKE 'pcfix-%'
   OR target_id LIKE 'pcfix-%';
