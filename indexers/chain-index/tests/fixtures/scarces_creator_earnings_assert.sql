SELECT creator_id || '|' || total_yocto || '|' || sales_yocto || '|' || royalties_yocto
FROM scarces_creator_earnings
WHERE creator_id IN ('busy.near', 'edge.near', 'royalty.near', 'small.near')
ORDER BY creator_id;
