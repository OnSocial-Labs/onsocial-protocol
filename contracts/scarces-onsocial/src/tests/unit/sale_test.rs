use crate::tests::test_utils::*;
use crate::*;
use near_sdk::json_types::U128;
use near_sdk::store::LookupMap;
use near_sdk::{NearToken, testing_env};

fn make_standalone_token(contract: &mut Contract, owner_account: &AccountId) -> String {
    testing_env!(context(owner_account.clone()).build());
    let metadata = scarce::types::TokenMetadata {
        title: Some("Standalone".into()),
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
    let options = scarce::types::ScarceOptions {
        royalty: None,
        app_id: None,
        transferable: true,
        burnable: true,
    };
    contract
        .quick_mint(owner_account, metadata, options)
        .unwrap()
}

#[test]
fn list_native_scarce_happy() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    let sale_id = Contract::make_sale_id(&env::current_account_id(), &tid);
    assert!(contract.sales.contains_key(&sale_id));
}

#[test]
fn list_native_scarce_records_created_at() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    let listed_at = 1_700_000_001_000_000_000;
    testing_env!(context(buyer()).block_timestamp(listed_at).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    let sales = contract.get_sales(None, None);
    assert_eq!(sales[0].created_at, Some(listed_at));
}

#[test]
fn migrate_preserves_legacy_sales_without_created_at() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let sale_id = Contract::make_sale_id(&env::current_account_id(), &tid);
    let mut timestamps: LookupMap<String, u64> = LookupMap::new(StorageKey::SaleCreatedAt);
    timestamps.remove(&sale_id);
    drop(timestamps);
    contract.storage_usage_flushed();

    near_sdk::env::state_write(&contract);

    let migrated = Contract::migrate();
    assert_eq!(migrated.get_sales(None, None)[0].created_at, None);
}

#[test]
fn list_native_scarce_not_owner_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(creator()).build());

    let err = contract
        .list_native_scarce(&creator(), &tid, U128(1_000), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn list_native_scarce_zero_price_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let err = contract
        .list_native_scarce(&buyer(), &tid, U128(0), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn list_native_scarce_nonexistent_token_fails() {
    let mut contract = new_contract();
    testing_env!(context(buyer()).build());

    let err = contract
        .list_native_scarce(&buyer(), "nope", U128(1_000), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

#[test]
fn list_native_scarce_duplicate_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let err = contract
        .list_native_scarce(&buyer(), &tid, U128(2_000), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn list_native_scarce_past_expiry_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let past = 1_000_000_000_000_000_000u64;
    let err = contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), Some(past), None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn delist_native_scarce_happy() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    contract.delist_native_scarce(&buyer(), &tid).unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn delist_native_scarce_wrong_owner_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let err = contract.delist_native_scarce(&creator(), &tid).unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn delist_nonexistent_sale_fails() {
    let mut contract = new_contract();
    testing_env!(context(buyer()).build());

    let err = contract
        .delist_native_scarce(&buyer(), "no-sale")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

#[test]
fn update_price_happy() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let mkt: AccountId = "marketplace.near".parse().unwrap();
    contract
        .update_price(&buyer(), &mkt, &tid, U128(2_000), None)
        .unwrap();

    let sale_id = Contract::make_sale_id(&mkt, &tid);
    assert_eq!(
        contract.sales.get(&sale_id).unwrap().sale_conditions.0,
        2_000
    );
}

#[test]
fn update_price_zero_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let mkt: AccountId = "marketplace.near".parse().unwrap();
    let err = contract
        .update_price(&buyer(), &mkt, &tid, U128(0), None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_price_wrong_owner_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();
    let mkt: AccountId = "marketplace.near".parse().unwrap();
    let err = contract
        .update_price(&creator(), &mkt, &tid, U128(5_000), None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn auction_list_happy() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    let sale = contract.sales.get(&sale_id).unwrap();
    assert!(sale.auction.is_some());
}

#[test]
fn auction_list_zero_increment_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(0),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    let err = contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn auction_list_no_expiry_no_duration_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: None,
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    let err = contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn auction_list_buy_now_below_reserve_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: Some(U128(500)),
    };
    let err = contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn cancel_auction_no_bids_happy() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap();
    contract.cancel_auction(&buyer(), &tid).unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn cancel_auction_wrong_owner_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap();
    let err = contract.cancel_auction(&creator(), &tid).unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn cancel_auction_with_bids_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    let params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    contract
        .list_native_scarce_auction(&buyer(), &tid, params)
        .unwrap();

    testing_env!(
        context(creator())
            .attached_deposit(NearToken::from_yoctonear(1_000))
            .build()
    );
    contract.pending_attached_balance = 1_000;
    contract.place_bid(&creator(), tid.clone(), 1_000).unwrap();

    testing_env!(context(buyer()).build());
    let err = contract.cancel_auction(&buyer(), &tid).unwrap_err();
    match err {
        MarketplaceError::InvalidState(msg) => {
            assert!(msg.contains("active bids"), "{msg}");
        }
        other => panic!("expected InvalidState, got {other:?}"),
    }
}

#[test]
fn make_sale_id_format() {
    let contract_id: AccountId = "nft.near".parse().unwrap();
    let sale_id = Contract::make_sale_id(&contract_id, "token-1");
    assert!(sale_id.contains("nft.near"));
    assert!(sale_id.contains("token-1"));
}

#[test]
fn add_then_remove_sale_cleans_indexes() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());

    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    let owner_set = contract.by_owner_id.get(&buyer());
    assert!(owner_set.is_some());

    contract.delist_native_scarce(&buyer(), &tid).unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn list_soulbound_token_fails() {
    let mut contract = new_contract();

    let config = CollectionConfig {
        collection_id: "soul".to_string(),
        total_supply: 10,
        metadata_template: r#"{"title":"T"}"#.to_string(),
        price_near: U128(0),
        start_time: None,
        end_time: None,
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: false,
            burnable: true,
        },
        renewable: false,
        revocation_mode: RevocationMode::None,
        max_redeems: None,
        mint_mode: MintMode::Open,
        metadata: None,
        max_per_wallet: None,
        start_price: None,
        allowlist_price: None,
        max_per_purchase: None,
        random_assignment: false,
        uncancellable: false,
    };
    contract.create_collection(&creator(), config).unwrap();
    testing_env!(context(creator()).build());
    contract
        .mint_from_collection(&creator(), "soul", 1, Some(&buyer()))
        .unwrap();

    testing_env!(context(buyer()).build());
    let err = contract
        .list_native_scarce(&buyer(), "soul:1", U128(1_000), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn list_revoked_token_fails() {
    let mut contract = new_contract();

    let config = CollectionConfig {
        collection_id: "rev".to_string(),
        total_supply: 10,
        metadata_template: r#"{"title":"T"}"#.to_string(),
        price_near: U128(0),
        start_time: None,
        end_time: None,
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
        renewable: false,
        revocation_mode: RevocationMode::Invalidate,
        max_redeems: None,
        mint_mode: MintMode::Open,
        metadata: None,
        max_per_wallet: None,
        start_price: None,
        allowlist_price: None,
        max_per_purchase: None,
        random_assignment: false,
        uncancellable: false,
    };
    contract.create_collection(&creator(), config).unwrap();
    testing_env!(context(creator()).build());
    contract
        .mint_from_collection(&creator(), "rev", 1, Some(&buyer()))
        .unwrap();

    contract
        .revoke_token(&creator(), "rev:1", "rev", None)
        .unwrap();

    testing_env!(context(buyer()).build());
    let err = contract
        .list_native_scarce(&buyer(), "rev:1", U128(1_000), None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn purchase_native_missing_sale_restores_deposit() {
    let mut contract = new_contract();
    testing_env!(context(buyer()).build());
    contract.pending_attached_balance = 0;

    let deposit = 5_000u128;
    let err = contract
        .purchase_native_scarce(&buyer(), "s:missing".into(), deposit)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
    assert_eq!(contract.pending_attached_balance, deposit);
}

#[test]
fn purchase_native_stale_ownership_keeps_sale_and_restores_deposit() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    // Simulate ownership drift without auto-delist (stale listing).
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.owner_id = creator();
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    let deposit = 2_000u128;
    let err = contract
        .purchase_native_scarce(&creator(), tid.clone(), deposit)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    assert_eq!(contract.pending_attached_balance, deposit);

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(
        contract.sales.contains_key(&sale_id),
        "stale-sale validation must leave the listing intact"
    );
}

#[test]
fn purchase_native_with_future_expiry_succeeds() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    // NEP-177 expires_at is ms — a future expiry must not block resale
    // (regression: the check previously compared block time in ns).
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.metadata.expires_at = Some(1_800_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    contract
        .purchase_native_scarce(&creator(), tid.clone(), 1_000)
        .unwrap();
    assert_eq!(
        contract.scarces_by_id.get(&tid).unwrap().owner_id,
        creator()
    );
}

#[test]
fn purchase_native_expired_token_fails_and_restores_deposit() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());

    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    // Expire after listing (ms in the past relative to block time).
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    let deposit = 1_500u128;
    let err = contract
        .purchase_native_scarce(&creator(), tid.clone(), deposit)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    assert_eq!(contract.pending_attached_balance, deposit);
}

#[test]
fn purchase_native_expired_held_token_succeeds() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.creator_id = creator();
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    contract
        .purchase_native_scarce(&creator(), tid.clone(), 1_000)
        .unwrap();
    assert_eq!(
        contract.scarces_by_id.get(&tid).unwrap().owner_id,
        creator()
    );
}

#[test]
fn purchase_native_expired_paid_holding_succeeds() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.paid_price = U128(1);
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(buyer()).build());
    contract
        .list_native_scarce(&buyer(), &tid, U128(1_000), None, None)
        .unwrap();

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    contract
        .purchase_native_scarce(&creator(), tid.clone(), 1_000)
        .unwrap();
    assert_eq!(
        contract.scarces_by_id.get(&tid).unwrap().owner_id,
        creator()
    );
}

#[test]
fn transfer_unsold_expired_token_fails() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(buyer()).build());
    let err = contract
        .transfer(&buyer(), &creator(), &tid, None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    assert_eq!(contract.scarces_by_id.get(&tid).unwrap().owner_id, buyer());
}

#[test]
fn transfer_expired_held_token_succeeds() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    let mut token = contract.scarces_by_id.get(&tid).unwrap().clone();
    token.creator_id = creator();
    token.metadata.expires_at = Some(1_600_000_000_000);
    contract.scarces_by_id.insert(tid.clone(), token);

    testing_env!(context(buyer()).build());
    contract
        .transfer(&buyer(), &owner(), &tid, None, None)
        .unwrap();
    assert_eq!(contract.scarces_by_id.get(&tid).unwrap().owner_id, owner());
}

#[test]
fn purchase_native_happy_credits_overpay_only() {
    let mut contract = new_contract();
    let tid = make_standalone_token(&mut contract, &buyer());
    testing_env!(context(buyer()).build());
    let price = 1_000u128;
    contract
        .list_native_scarce(&buyer(), &tid, U128(price), None, None)
        .unwrap();

    testing_env!(context(creator()).build());
    contract.pending_attached_balance = 0;
    let deposit = 2_500u128;
    contract
        .purchase_native_scarce(&creator(), tid.clone(), deposit)
        .unwrap();

    assert_eq!(contract.pending_attached_balance, deposit - price);
    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
    assert_eq!(
        contract.scarces_by_id.get(&tid).unwrap().owner_id,
        creator()
    );
}
