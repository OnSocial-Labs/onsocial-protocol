DELETE FROM scarces_events WHERE id LIKE 'note-fixture-%';

INSERT INTO scarces_events (
  id, block_height, block_timestamp, receipt_id, event_type, operation, author,
  token_id, receiver_id, owner_id, old_owner, sender_id, memo
) VALUES
  (
    'note-fixture-mint-personal', 10, 1000, 'r-mint-personal',
    'SCARCE_UPDATE', 'quick_mint', 'maya.near',
    'note-drop:1', NULL, 'maya.near', NULL, NULL, NULL
  ),
  (
    'note-fixture-transfer-personal', 20, 2000, 'r-transfer-personal',
    'SCARCE_UPDATE', 'transfer', 'maya.near',
    'note-drop:1', 'ada.near', NULL, 'maya.near', 'maya.near',
    'Wish you were here'
  ),
  (
    'note-fixture-mint-market', 11, 1100, 'r-mint-market',
    'SCARCE_UPDATE', 'quick_mint', 'maya.near',
    'note-drop:2', NULL, 'maya.near', NULL, NULL, NULL
  ),
  (
    'note-fixture-transfer-old', 21, 2100, 'r-transfer-old',
    'SCARCE_UPDATE', 'transfer', 'maya.near',
    'note-drop:2', 'ada.near', NULL, 'maya.near', 'maya.near',
    'Older personal note'
  ),
  (
    'note-fixture-transfer-market', 31, 3100, 'r-transfer-market',
    'SCARCE_UPDATE', 'transfer', 'shop.near',
    'note-drop:2', 'bea.near', NULL, 'ada.near', 'shop.near',
    'Purchased on OnSocial Marketplace'
  ),
  (
    'note-fixture-mint-gift', 12, 1200, 'r-mint-gift',
    'SCARCE_UPDATE', 'quick_mint', 'maya.near',
    'note-drop:3', NULL, 'maya.near', NULL, NULL, NULL
  ),
  (
    'note-fixture-transfer-gift', 22, 2200, 'r-transfer-gift',
    'SCARCE_UPDATE', 'transfer', 'maya.near',
    'note-drop:3', 'ada.near', NULL, 'maya.near', 'maya.near',
    'gift'
  ),
  (
    'note-fixture-mint-plain', 13, 1300, 'r-mint-plain',
    'SCARCE_UPDATE', 'quick_mint', 'maya.near',
    'note-drop:4', NULL, 'ada.near', NULL, NULL, NULL
  );
