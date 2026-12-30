DELETE FROM scarces_events WHERE id LIKE 'earn-fixture-%';

-- small.near: 3 events, under the 40-row page. Payment rule cases.
INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, price, creator_payment
) VALUES
  (
    'earn-fixture-small-pay', 10, 1000, 'r-small-pay',
    'LAZY_LISTING_UPDATE', 'purchased', 'buyer.near',
    'small.near', 'buyer.near', '100', '  3  '
  ),
  (
    'earn-fixture-small-zero', 11, 1100, 'r-small-zero',
    'COLLECTION_UPDATE', 'purchase', 'buyer.near',
    'small.near', 'buyer.near', '999', '0'
  ),
  (
    'earn-fixture-small-fallback', 12, 1200, 'r-small-fallback',
    'SCARCE_UPDATE', 'purchase', 'buyer.near',
    'small.near', 'buyer.near', '3', NULL
  ),
  (
    'earn-fixture-small-invalid', 13, 1300, 'r-small-invalid',
    'LAZY_LISTING_UPDATE', 'purchased', 'buyer.near',
    'small.near', 'buyer.near', '  0  ', '1.5'
  ),
  (
    'earn-fixture-small-other-op', 14, 1400, 'r-small-other-op',
    'SCARCE_UPDATE', 'list', 'small.near',
    'small.near', 'buyer.near', '50', '50'
  );

-- page.near: zero-payment rows sit in front of older paid sales. A raw
-- event page would stop before those paid rows.
INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, price, creator_payment
)
SELECT
  'earn-fixture-page-zero-' || g,
  500 + g,
  5000 + g,
  'r-page-zero-' || g,
  'LAZY_LISTING_UPDATE',
  'purchased',
  'buyer.near',
  'page.near',
  'buyer.near',
  '9',
  '0'
FROM generate_series(1, 40) AS g;

INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, price, creator_payment
) VALUES
  (
    'earn-fixture-page-paid-a', 40, 400, 'r-page-paid-a',
    'LAZY_LISTING_UPDATE', 'purchased', 'buyer.near',
    'page.near', 'buyer.near', '4', '4'
  ),
  (
    'earn-fixture-page-paid-b', 40, 400, 'r-page-paid-b',
    'COLLECTION_UPDATE', 'purchase', 'buyer.near',
    'page.near', 'buyer.near', '5', '5'
  ),
  (
    'earn-fixture-page-paid-c', 39, 390, 'r-page-paid-c',
    'SCARCE_UPDATE', 'royalty_paid', 'buyer.near',
    'page.near', 'buyer.near', '8', '2'
  );

-- busy.near: 41 paid sales. A 40-row page would sum to 40.
INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, price, creator_payment
)
SELECT
  'earn-fixture-busy-' || g,
  100 + g,
  2000 + g,
  'r-busy-' || g,
  'LAZY_LISTING_UPDATE',
  'purchased',
  'buyer.near',
  'busy.near',
  'buyer.near',
  '1',
  '1'
FROM generate_series(1, 41) AS g;

-- royalty.near: primary sale plus royalty_paid. Other creator ignored.
INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, seller_id, price, creator_payment
) VALUES
  (
    'earn-fixture-royalty-sale', 20, 3000, 'r-royalty-sale',
    'COLLECTION_UPDATE', 'purchase', 'buyer.near',
    'royalty.near', 'buyer.near', NULL, '5', '5'
  ),
  (
    'earn-fixture-royalty-paid', 21, 3100, 'r-royalty-paid',
    'SCARCE_UPDATE', 'royalty_paid', 'buyer.near',
    'royalty.near', 'buyer.near', 'seller.near', '10', '2'
  ),
  (
    'earn-fixture-other-creator', 22, 3200, 'r-other-creator',
    'LAZY_LISTING_UPDATE', 'purchased', 'buyer.near',
    'other.near', 'buyer.near', NULL, '8', '8'
  );

-- edge.near: missing payment falls back to price; padded zero counts nothing;
-- yocto above BIGINT stays exact.
INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  creator_id, buyer_id, price, creator_payment
) VALUES
  (
    'earn-fixture-edge-missing', 30, 4000, 'r-edge-missing',
    'LAZY_LISTING_UPDATE', 'purchased', 'buyer.near',
    'edge.near', 'buyer.near', '1000000000000000000000000', ''
  ),
  (
    'earn-fixture-edge-royalty', 31, 4100, 'r-edge-royalty',
    'SCARCE_UPDATE', 'royalty_paid', 'buyer.near',
    'edge.near', 'buyer.near', '9', '2'
  ),
  (
    'earn-fixture-edge-padded-zero', 32, 4200, 'r-edge-padded-zero',
    'COLLECTION_UPDATE', 'purchase', 'buyer.near',
    'edge.near', 'buyer.near', '77', '  0  '
  ),
  (
    'earn-fixture-edge-bigint', 33, 4300, 'r-edge-bigint',
    'SCARCE_UPDATE', 'purchase', 'buyer.near',
    'edge.near', 'buyer.near', '1', '1000000000000000000000000'
  );
