use crate::tests::test_utils::*;
use crate::*;
use near_sdk::borsh::{BorshDeserialize, BorshSerialize};
use near_sdk::json_types::U128;
use near_sdk::testing_env;

fn mint_owned(contract: &mut Contract, token_owner: &AccountId) -> String {
    testing_env!(context(token_owner.clone()).build());
    let metadata = TokenMetadata {
        title: Some("Audit".into()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: None,
        reference: None,
        reference_hash: None,
    };
    contract
        .execute(make_request(Action::QuickMint {
            metadata,
            options: ScarceOptions {
                royalty: None,
                app_id: None,
                transferable: true,
                burnable: true,
            },
        }))
        .unwrap()
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn purchase_gas_override_below_floor_is_refused() {
    let mut contract = new_contract();
    contract.add_sale(Sale {
        owner_id: owner(),
        sale_conditions: U128(1_000),
        sale_type: SaleType::External {
            scarce_contract_id: "ext.near".parse().unwrap(),
            token_id: "tok".into(),
            approval_id: 1,
        },
        expires_at: None,
        auction: None,
    });
    testing_env!(context_with_deposit(buyer(), 1_000).build());
    let err = contract
        .offer(
            "ext.near".parse().unwrap(),
            "tok".into(),
            None,
            Some(1),
            Some(MIN_RESOLVE_PURCHASE_GAS),
        )
        .err()
        .expect("below-floor transfer gas must fail");
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));

    let err = contract
        .offer(
            "ext.near".parse().unwrap(),
            "tok".into(),
            None,
            Some(MIN_SCARCE_TRANSFER_GAS),
            Some(1),
        )
        .err()
        .expect("below-floor resolve gas must fail");
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn fee_split_u128_extremes_error() {
    let contract = new_contract();
    let err = contract.calculate_fee_split(u128::MAX, None).unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
    let err = contract
        .calculate_app_commission(u128::MAX, None, Some(500))
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn approval_churn_does_not_touch_platform_storage() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    let before = contract.platform_storage_balance;

    for _ in 0..3 {
        testing_env!(context_with_deposit(owner(), 5_000_000_000_000_000_000_000_000).build());
        contract.nft_approve(tid.clone(), buyer(), None).unwrap();
        testing_env!(context_with_deposit(owner(), 1).build());
        contract.nft_revoke(tid.clone(), buyer()).unwrap();
    }

    assert_eq!(contract.platform_storage_balance, before);
}

#[test]
fn burn_blocked_when_auction_has_bids() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    testing_env!(context(owner()).build());
    contract
        .execute(make_request(Action::ListNativeScarceAuction {
            token_id: tid.clone(),
            params: AuctionListing {
                reserve_price: U128(1_000),
                min_bid_increment: U128(100),
                expires_at: None,
                auction_duration_ns: Some(60_000_000_000),
                anti_snipe_extension_ns: 0,
                buy_now_price: None,
            },
        }))
        .unwrap();
    testing_env!(context_with_deposit(buyer(), 1_000).build());
    contract
        .execute(make_request(Action::PlaceBid {
            token_id: tid.clone(),
            amount: U128(1_000),
        }))
        .unwrap();

    testing_env!(context_with_deposit(owner(), 1).build());
    let err = contract
        .execute(make_request(Action::BurnScarce {
            token_id: tid.clone(),
            collection_id: None,
        }))
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    assert!(contract.scarces_by_id.get(&tid).is_some());
}

#[test]
fn nft_transfer_blocked_when_auction_has_bids() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    testing_env!(context(owner()).build());
    contract
        .execute(make_request(Action::ListNativeScarceAuction {
            token_id: tid.clone(),
            params: AuctionListing {
                reserve_price: U128(1_000),
                min_bid_increment: U128(100),
                expires_at: None,
                auction_duration_ns: Some(60_000_000_000),
                anti_snipe_extension_ns: 0,
                buy_now_price: None,
            },
        }))
        .unwrap();
    testing_env!(context_with_deposit(buyer(), 1_000).build());
    contract
        .execute(make_request(Action::PlaceBid {
            token_id: tid.clone(),
            amount: U128(1_000),
        }))
        .unwrap();

    testing_env!(context_with_deposit(owner(), 1).build());
    let err = contract
        .nft_transfer(creator(), tid.clone(), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    assert_eq!(contract.scarces_by_id.get(&tid).unwrap().owner_id, owner());
}

#[test]
fn expired_auction_with_bids_refunds_on_settle() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    testing_env!(context(owner()).build());
    contract
        .execute(make_request(Action::ListNativeScarceAuction {
            token_id: tid.clone(),
            params: AuctionListing {
                reserve_price: U128(1_000),
                min_bid_increment: U128(100),
                expires_at: None,
                auction_duration_ns: Some(60_000_000_000),
                anti_snipe_extension_ns: 0,
                buy_now_price: None,
            },
        }))
        .unwrap();
    testing_env!(context_with_deposit(buyer(), 1_000).build());
    contract
        .execute(make_request(Action::PlaceBid {
            token_id: tid.clone(),
            amount: U128(1_000),
        }))
        .unwrap();

    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(
        context_with_deposit(owner(), 1)
            .block_timestamp(1_700_000_000_000_000_000 + 120_000_000_000)
            .build()
    );
    contract
        .execute(make_request(Action::SettleAuction {
            token_id: tid.clone(),
        }))
        .unwrap();
    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn legacy_sale_bytes_deserialize() {
    let sale = Sale {
        owner_id: owner(),
        sale_conditions: U128(42),
        sale_type: SaleType::NativeScarce {
            token_id: "t1".into(),
        },
        expires_at: None,
        auction: None,
    };
    let legacy = borsh_to_vec(&sale);
    assert!(!legacy.starts_with(crate::stored_codec::MAGIC_SALE));
    let decoded = Sale::try_from_slice(&legacy).unwrap();
    assert_eq!(decoded.sale_conditions, U128(42));
    let mut enveloped = crate::stored_codec::MAGIC_SALE.to_vec();
    enveloped.extend_from_slice(&legacy);
    let roundtrip = crate::stored_codec::Stored::<Sale>::try_from_slice(&enveloped).unwrap();
    assert_eq!(roundtrip.owner_id, owner());
    let legacy_wrapped = crate::stored_codec::Stored::<Sale>::try_from_slice(&legacy).unwrap();
    assert_eq!(legacy_wrapped.sale_conditions, U128(42));
}

#[test]
fn legacy_user_storage_balance_starting_with_magic_reads_unchanged() {
    let mut balance_bytes = [0u8; 16];
    balance_bytes[..8].copy_from_slice(crate::stored_codec::MAGIC_USER_STORAGE);
    balance_bytes[8..].copy_from_slice(&7u64.to_le_bytes());
    let balance = u128::from_le_bytes(balance_bytes);
    let user = UserStorageBalance {
        balance: U128(balance),
        used_bytes: 11,
        tier2_used_bytes: 5,
        spending_cap: Some(U128(99)),
    };
    let legacy = borsh_to_vec(&user);
    assert!(legacy.starts_with(crate::stored_codec::MAGIC_USER_STORAGE));

    let decoded =
        crate::stored_codec::Stored::<UserStorageBalance>::try_from_slice(&legacy).unwrap();
    assert_eq!(decoded.balance, U128(balance));
    assert_eq!(decoded.used_bytes, 11);
    assert_eq!(decoded.tier2_used_bytes, 5);
    assert_eq!(decoded.spending_cap, Some(U128(99)));

    let wrapped = borsh_to_vec(&crate::stored_codec::Stored(user.clone()));
    assert!(wrapped.starts_with(crate::stored_codec::MAGIC_USER_STORAGE));
    assert!(
        wrapped[crate::stored_codec::MAGIC_USER_STORAGE.len()..]
            .starts_with(crate::stored_codec::MAGIC_USER_STORAGE)
    );
    let decoded_wrapped =
        crate::stored_codec::Stored::<UserStorageBalance>::try_from_slice(&wrapped).unwrap();
    assert_eq!(decoded_wrapped.balance, U128(balance));
    assert_eq!(decoded_wrapped.used_bytes, 11);
    assert_eq!(decoded_wrapped.spending_cap, Some(U128(99)));
}

#[test]
fn make_offer_charges_offer_index_bytes() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    let before = contract.storage_usage_flushed();
    testing_env!(context_with_deposit(buyer(), 1_000_000_000_000_000_000_000_000).build());
    contract
        .execute(make_request(Action::MakeOffer {
            token_id: tid.clone(),
            amount: U128(1_000_000_000_000_000_000_000_000),
            expires_at: None,
        }))
        .unwrap();
    let bytes_used = contract.storage_usage_flushed().saturating_sub(before);
    let full_cost = (bytes_used as u128) * crate::storage::storage_byte_cost();
    assert!(
        contract
            .get_offers_for_token(tid.clone(), None, None)
            .iter()
            .any(|offer| offer.buyer_id == buyer())
    );

    let tid2 = mint_owned(&mut contract, &owner());
    testing_env!(context_with_deposit(buyer(), full_cost).build());
    let err = contract
        .execute(make_request(Action::MakeOffer {
            token_id: tid2.clone(),
            amount: U128(full_cost),
            expires_at: None,
        }))
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InsufficientDeposit(_)));
    assert!(contract.get_offer(tid2, buyer()).is_none());
}

#[test]
fn migrate_on_indexed_state_does_not_rescan_offers() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    for i in 0..8 {
        let who: AccountId = format!("bidder{i}.near").parse().unwrap();
        contract.offers.insert(
            format!("{tid}\0{who}"),
            Offer {
                buyer_id: who,
                amount: U128(1_000),
                expires_at: None,
                created_at: 1,
            }
            .into(),
        );
    }
    assert!(contract.offer_index_ready);
    contract.storage_usage_flushed();
    near_sdk::env::state_write(&contract);
    let migrated = Contract::migrate();
    assert!(migrated.offer_index_ready);
    assert_eq!(migrated.state_version, crate::stored_codec::STATE_VERSION);
    assert!(
        migrated.get_offers_for_token(tid, None, None).is_empty(),
        "migrate must not rebuild the index on an already indexed contract"
    );
}

#[test]
fn migrate_twice_is_idempotent() {
    let contract = new_contract();
    near_sdk::env::state_write(&contract);
    let once = Contract::migrate();
    assert!(once.offer_index_ready);
    near_sdk::env::state_write(&once);
    let twice = Contract::migrate();
    assert!(twice.offer_index_ready);
    assert_eq!(twice.state_version, once.state_version);
    assert_eq!(twice.owner_id, once.owner_id);
}

#[test]
fn offer_index_backfill_covers_several_pages() {
    let mut contract = new_contract();
    let tid = mint_owned(&mut contract, &owner());
    let mut expected = Vec::new();
    for i in 0..5 {
        let who: AccountId = format!("page{i}.near").parse().unwrap();
        expected.push(who.clone());
        contract.offers.insert(
            format!("{tid}\0{who}"),
            Offer {
                buyer_id: who,
                amount: U128(1_000),
                expires_at: None,
                created_at: 1,
            }
            .into(),
        );
    }
    contract.state_version = 0;
    contract.offer_index_ready = true;
    contract.storage_usage_flushed();
    near_sdk::env::state_write(&contract);
    let mut migrated = Contract::migrate();
    assert!(!migrated.offer_index_ready);
    assert_eq!(
        migrated.get_offers_for_token(tid.clone(), None, None).len(),
        5,
        "fallback scan stays in place until the backfill finishes"
    );

    testing_env!(context_with_deposit(owner(), 1).build());
    migrated.backfill_offer_index(0, 2).unwrap();
    assert!(!migrated.offer_index_ready);
    migrated.backfill_offer_index(2, 2).unwrap();
    assert!(!migrated.offer_index_ready);
    migrated.backfill_offer_index(4, 2).unwrap();
    assert!(migrated.offer_index_ready);
    let mut got: Vec<_> = migrated
        .get_offers_for_token(tid, None, None)
        .into_iter()
        .map(|offer| offer.buyer_id)
        .collect();
    got.sort();
    expected.sort();
    assert_eq!(got, expected);

    testing_env!(context_with_deposit(owner(), 1).build());
    migrated.backfill_offer_index(0, 2).unwrap();
    assert!(migrated.offer_index_ready);
}

#[test]
fn offer_index_backfill_restarts_after_swap_remove() {
    let mut contract = new_contract();
    let first = mint_owned(&mut contract, &owner());
    let second = mint_owned(&mut contract, &owner());
    let tail = mint_owned(&mut contract, &owner());
    let buyers = [
        (first.clone(), "early.near"),
        (second.clone(), "mid.near"),
        (tail.clone(), "tail.near"),
    ];
    for (token_id, who) in buyers {
        let buyer_id: AccountId = who.parse().unwrap();
        contract.offers.insert(
            format!("{token_id}\0{buyer_id}"),
            Offer {
                buyer_id,
                amount: U128(1_000),
                expires_at: None,
                created_at: 1,
            }
            .into(),
        );
    }
    contract.state_version = 0;
    contract.offer_index_ready = true;
    contract.storage_usage_flushed();
    near_sdk::env::state_write(&contract);
    let mut migrated = Contract::migrate();
    assert!(!migrated.offer_index_ready);

    testing_env!(context_with_deposit(owner(), 1).build());
    migrated.backfill_offer_index(0, 1).unwrap();
    assert_eq!(migrated.offer_index_cursor(), 1);

    let early: AccountId = "early.near".parse().unwrap();
    testing_env!(context_with_deposit(early, 1).build());
    migrated
        .cancel_offer(&"early.near".parse().unwrap(), &first)
        .unwrap();

    testing_env!(context_with_deposit(owner(), 1).build());
    let mut guard = 0;
    while !migrated.offer_index_ready {
        let cursor = migrated.offer_index_cursor();
        migrated.backfill_offer_index(cursor, 1).unwrap();
        guard += 1;
        assert!(guard < 10, "backfill did not finish");
    }

    let mid: AccountId = "mid.near".parse().unwrap();
    let tail_buyer: AccountId = "tail.near".parse().unwrap();
    assert!(migrated.get_offer(second.clone(), mid).is_some());
    assert!(
        migrated
            .get_offer(tail.clone(), tail_buyer.clone())
            .is_some()
    );
    assert_eq!(
        migrated
            .get_offers_for_token(second, None, None)
            .into_iter()
            .map(|offer| offer.buyer_id)
            .collect::<Vec<_>>(),
        vec!["mid.near".parse::<AccountId>().unwrap()]
    );
    assert_eq!(
        migrated
            .get_offers_for_token(tail, None, None)
            .into_iter()
            .map(|offer| offer.buyer_id)
            .collect::<Vec<_>>(),
        vec![tail_buyer]
    );
}

fn borsh_to_vec<T: BorshSerialize>(value: &T) -> Vec<u8> {
    let mut buf = Vec::new();
    value.serialize(&mut buf).unwrap();
    buf
}
