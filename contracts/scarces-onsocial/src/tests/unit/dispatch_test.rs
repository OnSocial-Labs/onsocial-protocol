use crate::tests::test_utils::*;
use crate::*;
use near_sdk::json_types::U128;
use near_sdk::testing_env;

fn setup_contract() -> Contract {
    new_contract()
}

#[test]
fn dispatch_quick_mint_returns_token_id() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Dispatch Token".into()),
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
    let action = Action::QuickMint { metadata, options };
    let result = contract.dispatch_action(action, &buyer()).unwrap();
    assert!(result.is_string());
    assert!(result.as_str().unwrap().starts_with("s:"));
}

#[test]
fn dispatch_create_collection() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = CollectionConfig {
        collection_id: "dcol".to_string(),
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
    let action = Action::CreateCollection { params };
    let result = contract.dispatch_action(action, &creator()).unwrap();
    assert!(result.is_null());
    assert!(contract.collections.contains_key("dcol"));
}

#[test]
fn dispatch_list_native_scarce() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Listable".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();

    let action = Action::ListNativeScarce {
        token_id: tid.clone(),
        price: U128(5_000),
        expires_at: None,
        usd_e6: None,
        min_near: None,
    };
    let result = contract.dispatch_action(action, &buyer()).unwrap();
    assert!(result.is_null());

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(contract.sales.contains_key(&sale_id));
}

#[test]
fn dispatch_delist_native_scarce() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Delist".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();
    contract
        .list_native_scarce(&buyer(), &tid, U128(5_000), None, None)
        .unwrap();

    let action = Action::DelistNativeScarce {
        token_id: tid.clone(),
    };
    contract.dispatch_action(action, &buyer()).unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn dispatch_transfer_scarce() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Transfer".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();

    let action = Action::TransferScarce {
        receiver_id: creator(),
        token_id: tid.clone(),
        memo: None,
    };
    contract.dispatch_action(action, &buyer()).unwrap();

    let token = contract.scarces_by_id.get(&tid).unwrap();
    assert_eq!(token.owner_id, creator());
}

#[test]
fn dispatch_burn_scarce() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = CollectionConfig {
        collection_id: "bcol".to_string(),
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
    contract.create_collection(&creator(), params).unwrap();
    contract
        .mint_from_collection(&creator(), "bcol", 1, Some(&buyer()))
        .unwrap();

    testing_env!(context(buyer()).build());
    let action = Action::BurnScarce {
        token_id: "bcol:1".to_string(),
        collection_id: Some("bcol".to_string()),
    };
    contract.dispatch_action(action, &buyer()).unwrap();

    assert!(!contract.scarces_by_id.contains_key("bcol:1"));
}

#[test]
fn dispatch_create_lazy_listing_returns_id() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = LazyListing {
        metadata: scarce::types::TokenMetadata {
            title: Some("Lazy".into()),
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
        },
        price: U128(1_000),
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
        expires_at: None,
        max_per_purchase: 1,
    };
    let action = Action::CreateLazyListing {
        params,
        usd_e6: None,
        min_near: None,
    };
    let result = contract.dispatch_action(action, &creator()).unwrap();
    assert!(result.is_string());
    assert!(result.as_str().unwrap().starts_with("ll:"));
}

#[test]
fn dispatch_pause_and_resume_collection() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = CollectionConfig {
        collection_id: "pcol".to_string(),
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
    contract.create_collection(&creator(), params).unwrap();

    let pause = Action::PauseCollection {
        collection_id: "pcol".to_string(),
    };
    contract.dispatch_action(pause, &creator()).unwrap();
    assert!(contract.collections.get("pcol").unwrap().paused);

    let resume = Action::ResumeCollection {
        collection_id: "pcol".to_string(),
    };
    contract.dispatch_action(resume, &creator()).unwrap();
    assert!(!contract.collections.get("pcol").unwrap().paused);
}

#[test]
fn standalone_set_fee_recipient_without_yocto_fails() {
    let mut contract = setup_contract();
    testing_env!(context(owner()).build());

    let err = contract.set_fee_recipient(buyer()).unwrap_err();
    assert!(matches!(err, MarketplaceError::InsufficientDeposit(_)));
}

#[test]
fn standalone_set_fee_recipient_with_yocto_happy() {
    let mut contract = setup_contract();
    testing_env!(context_with_deposit(owner(), 1).build());

    contract.set_fee_recipient(buyer()).unwrap();
    assert_eq!(contract.fee_recipient, buyer());
}

#[test]
fn standalone_update_fee_config_without_yocto_fails() {
    let mut contract = setup_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .update_fee_config(FeeConfigUpdate {
            total_fee_bps: Some(300),
            ..Default::default()
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InsufficientDeposit(_)));
}

#[test]
fn dispatch_list_nonexistent_token_forwards_error() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let action = Action::ListNativeScarce {
        token_id: "nonexistent".to_string(),
        price: U128(1_000),
        expires_at: None,
        usd_e6: None,
        min_near: None,
    };
    let err = contract.dispatch_action(action, &buyer()).unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

#[test]
fn dispatch_burn_standalone_token() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Standalone burn".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();
    assert!(tid.starts_with("s:"));

    let action = Action::BurnScarce {
        token_id: tid.clone(),
        collection_id: None,
    };
    contract.dispatch_action(action, &buyer()).unwrap();

    assert!(!contract.scarces_by_id.contains_key(&tid));
}

#[test]
fn dispatch_update_price() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Price".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();
    contract
        .list_native_scarce(&buyer(), &tid, U128(5_000), None, None)
        .unwrap();

    let mkt: AccountId = "marketplace.near".parse().unwrap();
    let action = Action::UpdatePrice {
        scarce_contract_id: mkt.clone(),
        token_id: tid.clone(),
        price: U128(8_000),
        usd_e6: None,
        min_near: None,
    };
    contract.dispatch_action(action, &buyer()).unwrap();

    let sale_id = Contract::make_sale_id(&mkt, &tid);
    assert_eq!(
        contract.sales.get(&sale_id).unwrap().sale_conditions.0,
        8_000
    );
}

#[test]
fn execute_purchase_native_scarce_happy() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Buy me".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();
    contract
        .list_native_scarce(&buyer(), &tid, U128(5_000), None, None)
        .unwrap();

    testing_env!(context_with_deposit(creator(), 10_000).build());
    contract
        .execute(make_request(Action::PurchaseNativeScarce {
            token_id: tid.clone(),
        }))
        .unwrap();

    let token = contract.scarces_by_id.get(&tid).unwrap();
    assert_eq!(token.owner_id, creator());
    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    assert!(!contract.sales.contains_key(&sale_id));
}

#[test]
fn execute_purchase_lazy_listing_happy() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = LazyListing {
        metadata: scarce::types::TokenMetadata {
            title: Some("Lazy buy".into()),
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
        },
        price: U128(3_000),
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
        expires_at: None,
        max_per_purchase: 1,
    };
    let listing_id = contract
        .create_lazy_listing(&creator(), params, None)
        .unwrap();

    testing_env!(context_with_deposit(buyer(), 10_000).build());
    let result = contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 1,
        }))
        .unwrap();

    assert!(result.is_string());
    let token_id = result.as_str().unwrap();
    let token = contract.scarces_by_id.get(token_id).unwrap();
    assert_eq!(token.owner_id, buyer());
    assert!(!contract.lazy_listings.contains_key(&listing_id));
}

#[test]
fn execute_purchase_lazy_listing_multi_copy() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = LazyListing {
        metadata: scarce::types::TokenMetadata {
            title: Some("Edition".into()),
            description: None,
            media: None,
            media_hash: None,
            copies: Some(3),
            issued_at: None,
            expires_at: None,
            starts_at: None,
            updated_at: None,
            extra: None,
            reference: None,
            reference_hash: None,
        },
        price: U128(1_000),
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
        expires_at: None,
        max_per_purchase: 1,
    };
    let listing_id = contract
        .create_lazy_listing(&creator(), params, None)
        .unwrap();
    let created = contract.lazy_listings.get(&listing_id).unwrap();
    assert_eq!(created.minted_count, 0);
    assert_eq!(crate::lazy_listing::remaining_editions(created), 3);

    testing_env!(context_with_deposit(buyer(), 5_000).build());
    contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 1,
        }))
        .unwrap();
    assert!(contract.lazy_listings.contains_key(&listing_id));
    let after_one = contract.lazy_listings.get(&listing_id).unwrap();
    assert_eq!(after_one.minted_count, 1);
    assert_eq!(crate::lazy_listing::remaining_editions(after_one), 2);

    testing_env!(context_with_deposit(buyer(), 5_000).build());
    contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 1,
        }))
        .unwrap();
    let after_two = contract.lazy_listings.get(&listing_id).unwrap();
    assert_eq!(after_two.minted_count, 2);
    assert_eq!(crate::lazy_listing::remaining_editions(after_two), 1);

    testing_env!(context_with_deposit(buyer(), 5_000).build());
    contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 1,
        }))
        .unwrap();
    assert!(!contract.lazy_listings.contains_key(&listing_id));
}

#[test]
fn execute_purchase_lazy_listing_batch() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = LazyListing {
        metadata: scarce::types::TokenMetadata {
            title: Some("Pack".into()),
            description: None,
            media: None,
            media_hash: None,
            copies: Some(10),
            issued_at: None,
            expires_at: None,
            starts_at: None,
            updated_at: None,
            extra: None,
            reference: None,
            reference_hash: None,
        },
        price: U128(1_000),
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
        expires_at: None,
        max_per_purchase: 3,
    };
    let listing_id = contract
        .create_lazy_listing(&creator(), params, None)
        .unwrap();

    testing_env!(context_with_deposit(buyer(), 10_000).build());
    let result = contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 3,
        }))
        .unwrap();
    assert!(result.is_array());
    assert_eq!(result.as_array().unwrap().len(), 3);
    let after = contract.lazy_listings.get(&listing_id).unwrap();
    assert_eq!(after.minted_count, 3);
    assert_eq!(crate::lazy_listing::remaining_editions(after), 7);

    // Exceeds max_per_purchase while supply remains.
    testing_env!(context_with_deposit(buyer(), 10_000).build());
    let err = contract
        .execute(make_request(Action::PurchaseLazyListing {
            listing_id: listing_id.clone(),
            quantity: 4,
        }))
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn execute_place_bid_happy() {
    let mut contract = setup_contract();
    testing_env!(context(buyer()).build());

    let metadata = scarce::types::TokenMetadata {
        title: Some("Auction me".into()),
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
    let tid = contract.quick_mint(&buyer(), metadata, options).unwrap();
    let auction_params = AuctionListing {
        reserve_price: U128(1_000),
        min_bid_increment: U128(100),
        expires_at: Some(2_000_000_000_000_000_000),
        auction_duration_ns: None,
        anti_snipe_extension_ns: 0,
        buy_now_price: None,
    };
    contract
        .list_native_scarce_auction(&buyer(), &tid, auction_params)
        .unwrap();

    testing_env!(context_with_deposit(creator(), 5_000).build());
    contract
        .execute(make_request(Action::PlaceBid {
            token_id: tid.clone(),
            amount: U128(2_000),
        }))
        .unwrap();

    let sale_id = Contract::make_sale_id(&"marketplace.near".parse().unwrap(), &tid);
    let sale = contract.sales.get(&sale_id).unwrap();
    let auction = sale.auction.as_ref().unwrap();
    assert_eq!(auction.highest_bid, U128(2_000));
}

#[test]
fn execute_make_collection_offer_happy() {
    let mut contract = setup_contract();
    testing_env!(context(creator()).build());

    let params = CollectionConfig {
        collection_id: "ocol".to_string(),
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
    contract.create_collection(&creator(), params).unwrap();

    testing_env!(context_with_deposit(buyer(), 1_000_000_000_000_000_000_000_000).build());
    contract
        .execute(make_request(Action::MakeCollectionOffer {
            collection_id: "ocol".to_string(),
            amount: U128(1_000_000_000_000_000_000_000_000),
            expires_at: None,
        }))
        .unwrap();

    let offer = contract
        .get_collection_offer("ocol".to_string(), buyer())
        .expect("Collection offer should exist");
    assert_eq!(offer.buyer_id, buyer());
    assert_eq!(offer.amount, U128(1_000_000_000_000_000_000_000_000));
}
